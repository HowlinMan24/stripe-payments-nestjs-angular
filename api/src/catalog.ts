/** Prices live on the server. The browser sends SKUs and quantities only, never amounts. */
export const CATALOG: Record<string, { name: string; unitAmount: number }> = {
  'mug-classic': { name: 'Classic mug', unitAmount: 1800 },
  'tee-logo': { name: 'Logo T-shirt', unitAmount: 2500 },
  'sticker-pack': { name: 'Sticker pack', unitAmount: 600 },
};

export const CURRENCY = 'usd';
export const MAX_QTY = 20;

export interface CartLine {
  sku: string;
  qty: number;
}

export function priceCart(lines: unknown): { lines: CartLine[]; amount: number } {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 20) {
    throw new Error('cart must have 1-20 lines');
  }
  const merged = new Map<string, number>();
  for (const raw of lines) {
    const { sku, qty } = (raw ?? {}) as Partial<CartLine>;
    if (typeof sku !== 'string' || !(sku in CATALOG)) throw new Error(`unknown sku: ${String(sku)}`);
    if (!Number.isInteger(qty) || (qty as number) < 1) throw new Error(`bad quantity for ${sku}`);
    merged.set(sku, (merged.get(sku) ?? 0) + (qty as number));
  }
  const clean = [...merged].map(([sku, qty]) => {
    if (qty > MAX_QTY) throw new Error(`max ${MAX_QTY} of ${sku}`);
    return { sku, qty };
  });
  const amount = clean.reduce((sum, l) => sum + CATALOG[l.sku].unitAmount * l.qty, 0);
  return { lines: clean.sort((a, b) => a.sku.localeCompare(b.sku)), amount };
}
