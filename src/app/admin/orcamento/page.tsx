"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RoomInput, RoomServiceItem } from "../../data/calculatorTypes";
import { defaultPricingConfig } from "../../data/pricingConfig";
import { generateProjectQuote } from "../../utils/quoteEngine";
import { logoutAdmin } from "../../actions/authActions";
import { generateQuotePDF } from "../../utils/pdfGenerator";
import { saveQuoteAction } from "../../actions/quoteActions";
import { loadPricingConfig } from "../../utils/pricingClient";
import { hasValidPrice, isOutdated, type Negotiation } from "../../utils/negotiation";
import { toast } from "sonner";
import { LogOut, Settings, Package, Plus, Calculator, AlertTriangle } from "lucide-react";
import { RoomCard } from "./_components/RoomCard";
import { QuoteSummary } from "./_components/QuoteSummary";
import { MAX_DIMENSION_METERS, MAX_LINEAR_METERS, MAX_WALL_HEIGHT_METERS } from "./_components/limits";

const formatPhoneValue = (value: string) => {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};

const clampMetricValue = (value: number, max: number, fallback = 0) => {
  if (!Number.isFinite(value)) return fallback;
  const normalized = Math.min(Math.max(value, 0), max);
  return Number(normalized.toFixed(2));
};

export default function AdminBudgetPage() {
  const [rooms, setRooms] = useState<RoomInput[]>([
    {
      id: "1",
      name: "Sala de Estar",
      lengthMeters: 5,
      widthMeters: 4,
      services: [{ type: "FORRO_PLAQUINHA_60X60" }],
    },
  ]);

  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [pricingConfig, setPricingConfig] = useState(defaultPricingConfig);
  // Sem a tabela real o cálculo usa preços de exemplo: não dá para salvar nem gerar PDF
  const [pricesStatus, setPricesStatus] = useState<"carregando" | "ok" | "erro">("carregando");
  const [negotiation, setNegotiation] = useState<Negotiation | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false); // bloqueia o segundo clique antes do React redesenhar o botão
  const [savedContent, setSavedContent] = useState<string | null>(null);

  const fetchPrices = useCallback(
    () =>
      loadPricingConfig().then((res) => {
        if (res.ok) setPricingConfig(res.config);
        setPricesStatus(res.ok ? "ok" : "erro");
      }),
    [],
  );

  useEffect(() => {
    fetchPrices();
  }, [fetchPrices]);

  const handleAddRoom = () => {
    const newRoom: RoomInput = {
      id: Date.now().toString(),
      name: `Cômodo ${rooms.length + 1}`,
      lengthMeters: 3,
      widthMeters: 3,
      services: [{ type: "FORRO_PLAQUINHA_60X60" }],
    };
    setRooms([...rooms, newRoom]);
  };

  const handleRemoveRoom = (id: string) => {
    setRooms(rooms.filter((r) => r.id !== id));
  };

  const handleRoomChange = (
    id: string,
    field: keyof RoomInput,
    value: string | number | undefined,
  ) => {
    setRooms(
      rooms.map((room) => {
        if (room.id !== id) return room;
        if (field === "lengthMeters" || field === "widthMeters") {
          return {
            ...room,
            [field]: clampMetricValue(Number(value ?? 0), MAX_DIMENSION_METERS, 0),
          };
        }
        if (field === "wallHeightMeters") {
          // Vazio ou zero: volta para a altura padrão
          return {
            ...room,
            wallHeightMeters: clampMetricValue(Number(value ?? 0), MAX_WALL_HEIGHT_METERS, 0) || undefined,
          };
        }
        return { ...room, [field]: value };
      }),
    );
  };

  const handleAddService = (roomId: string) => {
    setRooms(
      rooms.map((room) => {
        if (room.id === roomId) {
          const newService: RoomServiceItem = {
            type: "MOLDURA_RODATOPO",
            customLinearMeters: 10,
          };
          return {
            ...room,
            services: [...room.services, newService],
          };
        }
        return room;
      }),
    );
  };

  const handleRemoveService = (roomId: string, serviceIndex: number) => {
    setRooms(
      rooms.map((room) => {
        if (room.id === roomId) {
          const updatedServices = room.services.filter(
            (_, idx) => idx !== serviceIndex,
          );
          return { ...room, services: updatedServices };
        }
        return room;
      }),
    );
  };

  const handleServiceChange = (
    roomId: string,
    serviceIndex: number,
    field: keyof RoomServiceItem,
    value: RoomServiceItem[keyof RoomServiceItem],
  ) => {
    setRooms(
      rooms.map((room) => {
        if (room.id === roomId) {
          const updatedServices = room.services.map((srv, idx) => {
            if (idx !== serviceIndex) return srv;
            const nextValue =
              field === "customLinearMeters"
                ? // Vazio ou zero: usa o perímetro, nunca cobra zero metro
                  clampMetricValue(Number(value ?? 0), MAX_LINEAR_METERS, 0) || undefined
                : value;
            return { ...srv, [field]: nextValue };
          });
          return { ...room, services: updatedServices };
        }
        return room;
      }),
    );
  };

  const quoteResult = generateProjectQuote(rooms, pricingConfig);

  const { suggestedFinalPrice } = quoteResult;

  const effectivePrice =
    negotiation && hasValidPrice(negotiation) ? negotiation.price : suggestedFinalPrice;

  const discountValue = suggestedFinalPrice - effectivePrice;

  const handleToggleCustomPrice = (active: boolean) => {
    // Ao ligar o ajuste, parte do preço sugerido atual
    setNegotiation(active ? { price: suggestedFinalPrice, basedOn: suggestedFinalPrice } : null);
  };

  // Todo valor informado ou confirmado passa a valer sobre a sugestão que está na tela
  const handleCustomPriceChange = (price: number | undefined) =>
    setNegotiation({ price: price ?? null, basedOn: suggestedFinalPrice });

  // Motivo que impede fechar a proposta (salvar ou gerar PDF), ou null se está tudo certo
  const blockReason = (): string | null => {
    if (pricesStatus !== "ok") return "A tabela de preços ainda não foi carregada.";
    if (negotiation && !hasValidPrice(negotiation)) return "Informe o valor negociado ou desmarque o ajuste.";
    if (negotiation && isOutdated(negotiation, suggestedFinalPrice))
      return "O orçamento mudou depois da negociação. Confirme o valor final antes de continuar.";
    return null;
  };

  const handleDownloadPdf = () => {
    const reason = blockReason();
    if (reason) {
      toast.error(reason);
      return;
    }
    generateQuotePDF({
      clientName,
      clientPhone,
      rooms,
      quote: {
        totalAreaM2: quoteResult.totalAreaM2,
        suggestedFinalPrice,
        finalAgreedPrice: effectivePrice,
      },
    });
  };

  const quoteToSave = {
    clientName,
    clientPhone,
    totalAreaM2: quoteResult.totalAreaM2,
    suggestedFinalPrice,
    finalAgreedPrice: effectivePrice,
    discountApplied: discountValue > 0 ? discountValue : 0,
    roomsData: rooms,
    materialsSnapshot: quoteResult.rooms,
  };
  const currentContent = JSON.stringify(quoteToSave);

  const saveState = isSaving
    ? "salvando"
    : savedContent === null
      ? "novo"
      : savedContent === currentContent
        ? "salvo"
        : "alterado";

  const handleSaveQuoteToDb = async () => {
    if (savingRef.current || saveState === "salvo") return;
    if (!clientName.trim()) {
      toast.error("Informe o nome do cliente antes de salvar.");
      return;
    }
    const reason = blockReason();
    if (reason) {
      toast.error(reason);
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    const toastId = toast.loading("Salvando proposta negociada...");
    try {
      const result = await saveQuoteAction(quoteToSave);
      if (result.success) {
        setSavedContent(currentContent);
        toast.success("Orçamento salvo no banco com sucesso!", { id: toastId });
      } else {
        toast.error(result.error || "Erro ao salvar.", { id: toastId });
      }
    } catch {
      // A resposta se perdeu: o orçamento pode ter sido gravado mesmo assim
      toast.error("A conexão falhou. Confira no histórico se o orçamento foi salvo antes de tentar de novo.", { id: toastId });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#f8f9fa] text-neutral-900 p-4 sm:p-8">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Topo do Painel */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-neutral-200/80">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-brand-red">
              Painel Administrativo O Ponto do Gesso
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-brand-charcoal-dark mt-1">
              Gerador Inteligente de Orçamentos
            </h1>
            <p className="text-xs sm:text-sm text-neutral-600 mt-1">
              Cálculo paramétrico determinístico para gesso tradicional e revestimentos.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/admin/precos"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold transition-all border border-neutral-200"
            >
              <Settings className="w-4 h-4 text-neutral-600" /> Ajustar Preços
            </Link>
            <Link
              href="/admin/estoque"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold transition-all border border-neutral-200"
            >
              <Package className="w-4 h-4 text-neutral-600" /> Estoque & Cargas
            </Link>
            <button
              type="button"
              onClick={async () => {
                await logoutAdmin(); // a action já redireciona para /admin/login
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-100 hover:bg-rose-50 text-neutral-700 hover:text-rose-700 text-xs font-bold transition-all border border-neutral-200"
              aria-label="Encerrar sessão administrativa"
            >
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        </header>

        {pricesStatus === "erro" && (
          <div role="alert" className="flex flex-col sm:flex-row sm:items-center gap-3 bg-rose-50 border border-rose-300 text-rose-900 p-4 rounded-2xl text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
            <p className="flex-1">
              <strong>Não foi possível carregar a sua tabela de preços.</strong> Os valores abaixo são de exemplo; salvar e gerar PDF ficam bloqueados até ela carregar.
            </p>
            <button
              type="button"
              onClick={() => {
                setPricesStatus("carregando");
                fetchPrices();
              }}
              className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Dados do Cliente */}
        <section className="bg-white p-6 rounded-2xl shadow-sm border border-neutral-200/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="client-name-input" className="block text-xs font-bold text-neutral-700 uppercase mb-1">
              Nome do Cliente
            </label>
            <input
              id="client-name-input"
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Ex: Maria da Silva"
              className="w-full px-4 py-2.5 rounded-xl border border-neutral-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-red/50 text-neutral-900"
            />
          </div>
          <div>
            <label htmlFor="client-phone-input" className="block text-xs font-bold text-neutral-700 uppercase mb-1">
              WhatsApp / Contato
            </label>
            <input
              id="client-phone-input"
              type="tel"
              inputMode="tel"
              value={clientPhone}
              maxLength={15}
              onChange={(e) => setClientPhone(formatPhoneValue(e.target.value))}
              placeholder="(79) 99999-9999"
              className="w-full px-4 py-2.5 rounded-xl border border-neutral-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-red/50 text-neutral-900"
            />
          </div>
        </section>

        {/* Grid Principal: Cômodos e Resumo */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Lado Esquerdo: Lista de Cômodos */}
          <div className="lg:col-span-2 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-brand-charcoal-dark flex items-center gap-2">
                <Calculator className="w-5 h-5 text-brand-red" /> Cômodos e Ambientes
              </h2>
              <button
                type="button"
                onClick={handleAddRoom}
                className="inline-flex items-center gap-2 bg-brand-red hover:bg-brand-red-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-all shadow-sm"
              >
                <Plus className="w-4 h-4" /> Adicionar Cômodo
              </button>
            </div>

            {rooms.map((room) => (
              <RoomCard
                key={room.id}
                room={room}
                canRemove={rooms.length > 1}
                onChange={(field, value) => handleRoomChange(room.id, field, value)}
                onRemove={() => handleRemoveRoom(room.id)}
                onAddService={() => handleAddService(room.id)}
                onRemoveService={(idx) => handleRemoveService(room.id, idx)}
                onServiceChange={(idx, field, value) => handleServiceChange(room.id, idx, field, value)}
              />
            ))}
          </div>

          {/* Lado Direito: Resumo do Orçamento & Negociação */}
          <div className="lg:col-span-1 space-y-6">
            <QuoteSummary
              quoteResult={quoteResult}
              effectivePrice={effectivePrice}
              negotiation={negotiation}
              saveState={saveState}
              pricesReady={pricesStatus === "ok"}
              onToggleCustomPrice={handleToggleCustomPrice}
              onCustomPriceChange={handleCustomPriceChange}
              onSave={handleSaveQuoteToDb}
              onDownloadPdf={handleDownloadPdf}
            />
          </div>
        </div>
      </div>
    </main>
  );
}