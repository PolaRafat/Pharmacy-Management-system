/** Pure money and allocation rules for returns, refunds and supplier balances. */
import { InventoryError } from './inventory-rules.ts';

export const SALES_RETURN_REASONS = ['changed_mind', 'wrong_product', 'damaged', 'expired', 'quality', 'other'] as const;
export const PURCHASE_RETURN_REASONS = ['damaged', 'expired', 'wrong_item', 'quality', 'other'] as const;
export const DISPOSITIONS = ['resellable', 'damaged', 'expired', 'quarantined'] as const;
export const REFUND_METHODS = ['Cash', 'Card', 'Wallet'] as const;
export const REFUND_STATUSES = ['Pending', 'Completed', 'Failed', 'Cancelled'] as const;
export const SUPPLIER_PAYMENT_METHODS = ['Cash', 'Bank transfer', 'Card', 'Other'] as const;

export type SalesReturnReason = (typeof SALES_RETURN_REASONS)[number];
export type PurchaseReturnReason = (typeof PURCHASE_RETURN_REASONS)[number];
export type Disposition = (typeof DISPOSITIONS)[number];
export type RefundMethod = (typeof REFUND_METHODS)[number];
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const round2 = (value: number): number => Math.round(value * 100) / 100;

export function validateAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1_000_000) {
    throw new InventoryError('bad_amount', 'Amount must be a number above zero and below one million');
  }
  return round2(value);
}

export function validateReasonCode(value: unknown, allowed: readonly string[]): string {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new InventoryError('bad_reason', 'Choose one of the supported reasons');
  }
  return value;
}

export function validateNote(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || value.length > 500) throw new InventoryError('bad_reason', 'Notes must be text under 500 characters');
  return value.trim() || null;
}

export function validateDisposition(value: unknown): Disposition {
  if (typeof value !== 'string' || !(DISPOSITIONS as readonly string[]).includes(value)) {
    throw new InventoryError('bad_reason', 'Choose a valid disposition');
  }
  return value as Disposition;
}

/**
 * A returned line is worth its share of what the customer actually paid for the
 * invoice, so an invoice-level discount and VAT come back in proportion.
 */
export function lineReturnValue(lineTotal: number, qty: number, itemQty: number, invoiceSubtotal: number, invoiceTotal: number): number {
  if (itemQty <= 0 || qty <= 0 || qty > itemQty) throw new InventoryError('bad_quantity', 'Returned quantity is out of range');
  const share = invoiceSubtotal > 0 ? invoiceTotal / invoiceSubtotal : 1;
  return round2(lineTotal * (qty / itemQty) * share);
}

export interface RemainingBatch {
  batchId: string;
  remaining: number;
}

/** Allocates a returned quantity against the batches the sale actually took from. */
export function allocateReturn(remaining: RemainingBatch[], wanted: number): { batchId: string; qty: number }[] {
  if (!Number.isInteger(wanted) || wanted <= 0) throw new InventoryError('bad_quantity', 'Returned quantity must be a positive whole number');
  const allocations: { batchId: string; qty: number }[] = [];
  let left = wanted;
  for (const batch of remaining) {
    if (left === 0) break;
    const take = Math.min(batch.remaining, left);
    if (take <= 0) continue;
    allocations.push({ batchId: batch.batchId, qty: take });
    left -= take;
  }
  if (left > 0) {
    throw new InventoryError('exceeds', 'The returned quantity is more than the batches this invoice sold', [
      { id: '', name: '', available: wanted - left, requested: wanted },
    ]);
  }
  return allocations;
}

export type InvoiceState = 'Fully Paid' | 'Partially Paid' | 'Unpaid' | 'Partially Refunded' | 'Fully Refunded';

/**
 * The invoice's financial state, derived from what was billed, what was received and
 * what has been returned. The stored `invoices.status` is left as the settlement
 * marker it always was; this is the answer to "where does this invoice stand now".
 */
export function invoiceState(input: { total: number; paid: number; returned: number }): InvoiceState {
  const { total, paid, returned } = input;
  if (returned > 0 && returned >= round2(total)) return 'Fully Refunded';
  if (returned > 0) return 'Partially Refunded';
  if (paid >= round2(total)) return 'Fully Paid';
  if (paid > 0) return 'Partially Paid';
  return 'Unpaid';
}

/** What is still owed by the customer: billed, minus what was received, minus returns. */
export function outstandingBalance(input: { total: number; paid: number; returned: number }): number {
  return Math.max(0, round2(input.total - input.paid - input.returned));
}

/** How much cash may still be handed back for a return, never more than was received. */
export function refundableAmount(input: { returned: number; refunded: number; pending: number; paid: number }): number {
  const committed = round2(input.refunded + input.pending);
  const byReturns = round2(input.returned - committed);
  const byPaid = round2(input.paid - committed);
  return Math.max(0, round2(Math.min(byReturns, byPaid)));
}

export interface LedgerEntry {
  amount: number;
}

/** Supplier balance: positive means the pharmacy owes the supplier. */
export function supplierBalance(entries: LedgerEntry[]): number {
  return round2(entries.reduce((sum, entry) => sum + entry.amount, 0));
}
