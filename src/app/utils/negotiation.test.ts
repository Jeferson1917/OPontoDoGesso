import { describe, expect, it } from 'vitest';
import { hasValidPrice, isOutdated, priceWithSameDiscount } from './negotiation';

describe('negociação', () => {
  it('vazio, zero e negativo não são valores válidos', () => {
    expect([null, 0, -10, Number.NaN].some((price) => hasValidPrice({ price, basedOn: 1000 }))).toBe(false);
    expect(hasValidPrice({ price: 900, basedOn: 1000 })).toBe(true);
  });

  it('fica desatualizada quando o preço sugerido muda depois do acordo', () => {
    expect(isOutdated({ price: 900, basedOn: 1000 }, 1000)).toBe(false);
    expect(isOutdated({ price: 900, basedOn: 1000 }, 1500)).toBe(true);
  });

  it('mantém o percentual de desconto ou acréscimo no novo preço', () => {
    expect(priceWithSameDiscount({ price: 900, basedOn: 1000 }, 1500)).toBe(1350);
    expect(priceWithSameDiscount({ price: 1100, basedOn: 1000 }, 1500)).toBe(1650);
    expect(priceWithSameDiscount({ price: 100, basedOn: 0 }, 1500)).toBe(1500);
  });
});
