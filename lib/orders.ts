import type { CartLine, DeliveryRules, Product } from './types';

export const DELIVERY: DeliveryRules = { fee: 25, freeOver: 500, minOrder: 150, minutes: 45 };

export interface PricedLine {
  product: Product;
  qty: number;
  lineTotal: number;
}

export interface Totals {
  lines: PricedLine[];
  subtotal: number;
  fee: number;
  total: number;
  belowMin: boolean;
  missing: number;
}

/** Prices a cart against the catalogue. Unknown ids are dropped and reported. */
export function priceCart(
  cart: CartLine[],
  products: Product[],
  rules: DeliveryRules = DELIVERY,
): Totals {
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: PricedLine[] = [];
  let missing = 0;

  for (const line of cart) {
    const product = byId.get(line.id);
    if (!product || line.qty <= 0) {
      missing += 1;
      continue;
    }
    lines.push({ product, qty: line.qty, lineTotal: round2(product.price * line.qty) });
  }

  const subtotal = round2(lines.reduce((sum, l) => sum + l.lineTotal, 0));
  const fee = lines.length === 0 || subtotal >= rules.freeOver ? 0 : rules.fee;
  return {
    lines,
    subtotal,
    fee,
    total: round2(subtotal + fee),
    belowMin: subtotal < rules.minOrder,
    missing,
  };
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface StockNeed {
  medicineId: string;
  qty: number;
}

/** Collapses order lines into one required quantity per medicine. */
export function stockNeeds(items: { medicine_id: string | null; qty: number }[]): StockNeed[] {
  const needs = new Map<string, number>();
  for (const item of items) {
    if (!item.medicine_id) continue;
    needs.set(item.medicine_id, (needs.get(item.medicine_id) ?? 0) + item.qty);
  }
  return [...needs.entries()]
    .map(([medicineId, qty]) => ({ medicineId, qty }))
    .sort((a, b) => a.medicineId.localeCompare(b.medicineId));
}

export type OrderStatus = 'new' | 'whatsapp' | 'preparing' | 'out' | 'delivered' | 'cancelled';

export const ORDER_STATUSES: OrderStatus[] = ['new', 'whatsapp', 'preparing', 'out', 'delivered', 'cancelled'];

export interface TransitionPlan {
  moveStock: boolean;
  restoreStock: boolean;
  allowed: boolean;
}

/** Accepting (new -> preparing) moves stock once; cancelling a moved order puts it back. */
export function planTransition(
  from: OrderStatus,
  to: OrderStatus,
  stockMoved: boolean,
): TransitionPlan {
  if (from === to) return { moveStock: false, restoreStock: false, allowed: true };
  const next: Partial<Record<OrderStatus, OrderStatus>> = { new: 'preparing', whatsapp: 'preparing', preparing: 'out', out: 'delivered' };
  if (!next[from] || (to !== next[from] && to !== 'cancelled')) return { moveStock: false, restoreStock: false, allowed: false };
  if (to === 'preparing' && !stockMoved) return { moveStock: true, restoreStock: false, allowed: true };
  if (to === 'cancelled' && stockMoved) return { moveStock: false, restoreStock: true, allowed: true };
  return { moveStock: false, restoreStock: false, allowed: true };
}

/** Lines whose stock cannot cover the request, for a 409 with details. */
export function shortages(
  needs: StockNeed[],
  stock: Map<string, { name: string; qty: number }>,
): { id: string; name: string; available: number; requested: number }[] {
  const short: { id: string; name: string; available: number; requested: number }[] = [];
  for (const need of needs) {
    const row = stock.get(need.medicineId);
    if (!row || row.qty < need.qty) {
      short.push({
        id: need.medicineId,
        name: row?.name ?? need.medicineId,
        available: row?.qty ?? 0,
        requested: need.qty,
      });
    }
  }
  return short;
}

export function parseCart(input: unknown): CartLine[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 100) return null;
  const totals = new Map<string, number>();
  for (const value of input as unknown[]) {
    if (!value || typeof value !== 'object' || !('id' in value) || !('qty' in value)) return null;
    const { id, qty } = value;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(id) || typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 1) return null;
    const next = (totals.get(id) ?? 0) + qty;
    if (next > 999) return null;
    totals.set(id, next);
  }
  return Array.from(totals, ([id, qty]) => ({ id, qty }));
}
