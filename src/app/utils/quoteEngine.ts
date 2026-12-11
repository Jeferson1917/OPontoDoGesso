// src/app/utils/quoteEngine.ts
import { RoomInput, RoomCalculationResult, MaterialRequirement, ProjectQuote } from '../data/calculatorTypes';
import { defaultPricingConfig, type PricingConfig } from '../data/pricingConfig';

const KG_POR_SACO_GESSO = 20;
export const DEFAULT_WALL_HEIGHT_METERS = 2.8;
export const MAX_WALL_HEIGHT_METERS = 10;

const clampMetric = (value: number | undefined, max: number, fallback = 0) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, 0), max);
};

// Consumo de um serviço antes do arredondamento para sacos, quilos ou peças inteiras
interface MaterialNeed extends Pick<MaterialRequirement, 'name' | 'unit' | 'unitCost' | 'stockItemKey'> {
  exactQuantity: number;
  stockUnitsPerUnit?: number; // Ex.: 1 saco = 20 kg no estoque
}

interface RoomMeasure {
  name: string;
  area: number;
  perimeter: number;
  laborCost: number;
  needs: MaterialNeed[];
}

const cents = (value: number) => Number(value.toFixed(2));

// Folga para erro de ponto flutuante: 3,0000000004 é 3, não 4
const ceilUnits = (value: number) => Math.ceil(value - 1e-9);

function measureRoom(room: RoomInput, config: PricingConfig): RoomMeasure {
  const safeLength = clampMetric(room.lengthMeters, 100, 0);
  const safeWidth = clampMetric(room.widthMeters, 100, 0);
  const area = safeLength * safeWidth;
  const perimeter = 2 * (safeLength + safeWidth);

  const needs: MaterialNeed[] = [];
  let laborCost = 0;

  const needGessoPo = (name: string, sacos: number) =>
    needs.push({
      name,
      unit: 'saco',
      exactQuantity: sacos,
      unitCost: config.materialCosts.gessoPo20kg,
      stockItemKey: 'gessoPoKg',
      stockUnitsPerUnit: KG_POR_SACO_GESSO,
    });

  const needGessoCola = (name: string, kg: number) =>
    needs.push({ name, unit: 'kg', exactQuantity: kg, unitCost: config.materialCosts.gessoColaKg, stockItemKey: 'gessoColaKg' });

  room.services.forEach((service) => {
    switch (service.type) {
      case 'FORRO_PLAQUINHA_60X60': {
        laborCost += area * config.laborRates.FORRO_PLAQUINHA_60X60;

        // Placas 60x60cm (0.36 m² por placa) com quebra
        needs.push({
          name: 'Placa de Gesso 60x60cm',
          unit: 'un',
          exactQuantity: (area / 0.36) * config.wasteFactor,
          unitCost: config.materialCosts.placaGesso60x60,
          stockItemKey: 'placaGesso60x60',
        });
        // Gesso em pó para chumbamento e rejunte (1 saco 20kg a cada 7m²)
        needGessoPo('Gesso em Pó (Saco 20kg)', area / 7);
        // Arame Galvanizado nº 18 (~0.12 kg por m²)
        needs.push({
          name: 'Arame Galvanizado nº 18',
          unit: 'kg',
          exactQuantity: area * 0.12,
          unitCost: config.materialCosts.arameGalvanizado18Kg,
          stockItemKey: 'arameGalvanizadoKg',
        });
        // Sisal / Estopa para chumbamento (~0.10 kg por m²)
        needs.push({
          name: 'Sisal / Juta para Fixação',
          unit: 'kg',
          exactQuantity: area * 0.10,
          unitCost: config.materialCosts.sisalJutaKg,
          stockItemKey: 'sisalKg',
        });
        // Gesso Cola para emendas/acabamento (~0.3 kg por m²)
        needGessoCola('Gesso Cola', area * 0.3);
        break;
      }

      case 'REVESTIMENTO_GESSO_LISO': {
        const wallHeight = clampMetric(room.wallHeightMeters || DEFAULT_WALL_HEIGHT_METERS, MAX_WALL_HEIGHT_METERS, DEFAULT_WALL_HEIGHT_METERS);
        const wallArea = perimeter * wallHeight;
        laborCost += wallArea * config.laborRates.REVESTIMENTO_GESSO_LISO;

        // Consumo de gesso lento/liso: aprox. 1 saco de 20kg para cada 2.5 m² (espessura média 1.5cm)
        needGessoPo('Gesso Liso para Revestimento (Saco 20kg)', wallArea / 2.5);
        break;
      }

      case 'SANCA_ABERTA_GESSO':
      case 'SANCA_FECHADA_GESSO': {
        const linearM = clampMetric(service.customLinearMeters ?? perimeter, 500, perimeter);
        laborCost += linearM * config.laborRates[service.type];

        // Placas e gesso consumidos no fechamento da sanca
        needGessoPo(`Gesso & Insumos para ${service.type === 'SANCA_ABERTA_GESSO' ? 'Sanca Aberta' : 'Sanca Fechada'}`, linearM / 4);
        break;
      }

      case 'MOLDURA_RODATOPO':
      case 'CORTINEIRO_GESSO': {
        const linearM = clampMetric(service.customLinearMeters ?? perimeter, 500, perimeter);
        laborCost += linearM * config.laborRates[service.type];

        needs.push({
          name: `Peças e Cola para ${service.type === 'MOLDURA_RODATOPO' ? 'Moldura' : 'Cortineiro'}`,
          unit: 'm',
          exactQuantity: linearM,
          unitCost: config.materialCosts.metroMolduraFabricada,
        });
        needGessoCola('Gesso Cola para Instalação', linearM * 0.2);
        break;
      }
    }
  });

  return { name: room.name, area, perimeter, laborCost, needs };
}

// Arredonda os materiais pelo total da obra, não por cômodo: a sobra de um saco aberto num
// ambiente é usada no seguinte. Cada linha recebe o que falta para o acumulado do item chegar
// ao próximo inteiro, então a soma das linhas é exatamente o total arredondado da obra.
function roundMaterials(measures: RoomMeasure[]): RoomCalculationResult[] {
  const exactTotals = new Map<string, number>();

  return measures.map((measure) => {
    const materials: MaterialRequirement[] = [];

    for (const { exactQuantity, stockUnitsPerUnit = 1, ...item } of measure.needs) {
      const key = item.stockItemKey ?? item.name;
      const before = exactTotals.get(key) ?? 0;
      const after = before + exactQuantity;
      exactTotals.set(key, after);

      const quantity = Math.max(ceilUnits(after), 0) - Math.max(ceilUnits(before), 0);
      if (quantity <= 0) continue; // coberto pela sobra dos ambientes anteriores
      materials.push({
        ...item,
        quantity,
        totalCost: quantity * item.unitCost,
        ...(item.stockItemKey ? { stockQuantity: quantity * stockUnitsPerUnit } : {}),
      });
    }

    const materialCost = materials.reduce((acc, item) => acc + item.totalCost, 0);
    return {
      roomName: measure.name,
      areaM2: cents(measure.area),
      perimeterMeters: cents(measure.perimeter),
      materials,
      laborCost: cents(measure.laborCost),
      materialCost: cents(materialCost),
      totalRoomPrice: cents(measure.laborCost + materialCost),
    };
  });
}

export function calculateRoomQuote(room: RoomInput, config = defaultPricingConfig): RoomCalculationResult {
  return roundMaterials([measureRoom(room, config)])[0];
}

export function generateProjectQuote(rooms: RoomInput[], config = defaultPricingConfig): ProjectQuote {
  const roomResults = roundMaterials(rooms.map((room) => measureRoom(room, config)));

  const totalAreaM2 = roomResults.reduce((acc, r) => acc + r.areaM2, 0);
  const totalMaterialCost = roomResults.reduce((acc, r) => acc + r.materialCost, 0);
  const totalLaborCost = roomResults.reduce((acc, r) => acc + r.laborCost, 0);

  const rawTotal = (totalMaterialCost + totalLaborCost) * config.profitMarginMultiplier;
  const suggestedFinalPrice = Math.max(rawTotal, config.minimumProjectPrice);

  return {
    rooms: roomResults,
    totalAreaM2: Number(totalAreaM2.toFixed(2)),
    totalMaterialCost: Number(totalMaterialCost.toFixed(2)),
    totalLaborCost: Number(totalLaborCost.toFixed(2)),
    suggestedFinalPrice: Number(suggestedFinalPrice.toFixed(2)),
  };
}
