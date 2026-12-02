export interface Product {
  sku: string;
  name: string;
  unitAmount: number;
}

export interface CartLine {
  sku: string;
  qty: number;
}

/** Display-only total. The server recalculates the real amount from its own catalog. */
export function cartTotal(products: Product[], qty: Partial<Record<string, number>>): number {
  return products.reduce((sum, p) => sum + p.unitAmount * (qty[p.sku] ?? 0), 0);
}

export function cartLines(qty: Partial<Record<string, number>>): CartLine[] {
  return Object.entries(qty)
    .filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) > 0)
    .map(([sku, n]) => ({ sku, qty: n }));
}

/** One cart id per browser tab, reused on retries so the API returns the same PaymentIntent. */
export function cartId(storage: Pick<Storage, 'getItem' | 'setItem'> | null): string {
  const make = () => `cart_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`;
  try {
    const existing = storage?.getItem('cartId');
    if (existing) return existing;
    const id = make();
    storage?.setItem('cartId', id);
    return id;
  } catch {
    return make();
  }
}

export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
