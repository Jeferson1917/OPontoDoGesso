// src/app/utils/negotiation.ts
// Valor negociado na tela de orçamento. Guarda sobre qual preço sugerido ele foi combinado:
// se o orçamento mudar depois, a diferença não pode virar desconto sem ninguém perceber.

export interface Negotiation {
  price: number | null; // null: campo vazio
  basedOn: number;      // Preço sugerido no momento em que o valor foi informado
}

const cents = (value: number) => Math.round(value * 100) / 100;

export const hasValidPrice = (n: Negotiation): n is Negotiation & { price: number } =>
  n.price !== null && Number.isFinite(n.price) && n.price > 0;

// O orçamento mudou depois que o valor foi combinado
export const isOutdated = (n: Negotiation, suggestedPrice: number) =>
  hasValidPrice(n) && cents(n.basedOn) !== cents(suggestedPrice);

// Mesmo percentual de desconto (ou acréscimo) aplicado ao novo preço sugerido
export function priceWithSameDiscount(n: Negotiation, suggestedPrice: number): number {
  if (!hasValidPrice(n) || n.basedOn <= 0) return suggestedPrice;
  return cents(suggestedPrice * (n.price / n.basedOn));
}
