// src/app/utils/pricingClient.ts
import { getPricingConfigAction, savePricingConfigAction } from '../actions/pricingActions';
import { sanitizePricingConfig, type PricingConfig } from '../data/pricingConfig';

const LEGACY_STORAGE_KEY = 'opontodogesso_pricing_config';

// Carrega os preços do banco. Na primeira vez, se o banco ainda não tem nada e este
// navegador tem a tabela antiga do localStorage, ela é migrada para o banco e apagada daqui.
// Em caso de falha devolve só o erro, nunca os preços padrão: quem chama não pode confundi-los com
// a tabela real (a tela de preços gravaria os padrões por cima dela).
export async function loadPricingConfig(): Promise<{ ok: true; config: PricingConfig } | { ok: false; error: string }> {
  let res: Awaited<ReturnType<typeof getPricingConfigAction>>;
  try {
    res = await getPricingConfigAction();
  } catch (err) {
    console.error('Erro ao carregar tabela de preços:', err);
    return { ok: false, error: 'Sem conexão com o servidor. Não foi possível carregar a tabela de preços.' };
  }
  if (!res.success) return { ok: false, error: res.error };

  let legacy: string | null = null;
  try {
    legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    // localStorage indisponível (navegação privada etc.)
  }

  if (res.isDefault && legacy) {
    try {
      const saved = await savePricingConfigAction(sanitizePricingConfig(JSON.parse(legacy)));
      if (saved.success) {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        return { ok: true, config: saved.config };
      }
    } catch (err) {
      console.error('Erro ao migrar preços do navegador:', err);
    }
  } else if (legacy) {
    // O banco já tem a tabela oficial; a cópia local é obsoleta
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  }

  return { ok: true, config: res.config };
}
