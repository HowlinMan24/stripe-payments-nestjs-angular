import { cartId, cartLines, cartTotal, money } from './cart';

describe('cart helpers', () => {
  const products = [
    { sku: 'mug-classic', name: 'Mug', unitAmount: 1800 },
    { sku: 'sticker-pack', name: 'Stickers', unitAmount: 600 },
  ];

  it('totals the cart for display', () => {
    expect(cartTotal(products, { 'mug-classic': 2, 'sticker-pack': 1 })).toBe(4200);
  });

  it('sends only positive whole quantities to the API', () => {
    expect(cartLines({ 'mug-classic': 2, 'sticker-pack': 0, 'tee-logo': 1.5 })).toEqual([{ sku: 'mug-classic', qty: 2 }]);
  });

  it('reuses the same cart id so retries map to the same PaymentIntent', () => {
    const data: Record<string, string> = {};
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
    const first = cartId(storage);
    expect(cartId(storage)).toBe(first);
    expect(first).toMatch(/^cart_[a-f0-9]{20}$/);
  });

  it('formats cents as dollars', () => {
    expect(money(4200)).toBe('$42.00');
  });
});
