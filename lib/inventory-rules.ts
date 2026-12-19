/** Pure stock-movement rules: types, validation and query parsing. No database or
 *  framework imports, so the rules can be unit tested on their own. */

/** Every stock change is recorded with one of these types. Keep in sync with the
 *  `stock_movements_type_check` constraint in db/schema.sql and the migration. */
export const MOVEMENT_TYPES = [
  'PURCHASE_RECEIVED',
  'POS_SALE',
  'ONLINE_ORDER_ACCEPTED',
  'ONLINE_ORDER_CANCELLED',
  'MANUAL_ADJUSTMENT',
  'CUSTOMER_RETURN',
  'SUPPLIER_RETURN',
  'STOCK_CORRECTION',
  'OPENING_BALANCE',
] as const;

export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const REFERENCE_TYPES = ['invoice', 'purchase', 'purchase_receipt', 'order', 'medicine', 'adjustment', 'migration', 'return', 'return_quarantine', 'purchase_return', 'supplier_payment'] as const;

export type ReferenceType = (typeof REFERENCE_TYPES)[number];

export const MAX_QUANTITY = 100_000;
const MAX_REASON = 200;

export type InventoryErrorCode =
  | 'bad_quantity'
  | 'bad_batch'
  | 'bad_date'
  | 'bad_money'
  | 'reason_required'
  | 'not_found'
  | 'inactive'
  | 'expired_batch'
  | 'batch_conflict'
  | 'bad_amount'
  | 'bad_reason'
  | 'bad_status'
  | 'exceeds'
  | 'conflict'
  | 'nothing_refundable'
  | 'insufficient_stock'
  | 'duplicate_movement'
  | 'bad_fields'
  | 'bad_password'
  | 'forbidden';

export interface Shortage {
  id: string;
  name: string;
  available: number;
  requested: number;
}

export class InventoryError extends Error {
  readonly code: InventoryErrorCode;
  readonly shortages: Shortage[];

  constructor(code: InventoryErrorCode, message: string, shortages: Shortage[] = []) {
    super(message);
    this.name = 'InventoryError';
    this.code = code;
    this.shortages = shortages;
  }
}

/** Maps a service error to the API error shape, or null when it is not one. */
export function inventoryFailure(error: unknown): { error: string; status: number; extra?: Record<string, unknown> } | null {
  if (!(error instanceof InventoryError)) return null;
  switch (error.code) {
    case 'bad_fields':
    case 'bad_password':
    case 'bad_quantity':
    case 'bad_batch':
    case 'bad_date':
    case 'bad_money':
    case 'bad_amount':
    case 'bad_reason':
    case 'bad_status':
    case 'reason_required':
      return { error: error.code, status: 400 };
    case 'forbidden':
      return { error: error.code, status: 403 };
    case 'not_found':
      return { error: error.code, status: 404 };
    case 'inactive':
    case 'expired_batch':
    case 'batch_conflict':
    case 'exceeds':
    case 'conflict':
    case 'nothing_refundable':
      return { error: error.code, status: 409 };
    case 'insufficient_stock':
      return { error: error.code, status: 409, extra: { items: error.shortages } };
    case 'duplicate_movement':
      return { error: error.code, status: 409 };
  }
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/** A positive quantity (how much to add or remove). */
export function validateQuantity(value: unknown): number {
  if (!isInteger(value) || value < 1 || value > MAX_QUANTITY) {
    throw new InventoryError('bad_quantity', 'Quantity must be a whole number between 1 and 100000');
  }
  return value;
}

/** A signed movement: positive adds stock, negative removes it. */
export function validateChange(value: unknown): number {
  if (!isInteger(value) || value === 0 || Math.abs(value) > MAX_QUANTITY) {
    throw new InventoryError('bad_quantity', 'Movement must be a non-zero whole number up to 100000');
  }
  return value;
}

/** The delta between the current quantity and a requested absolute quantity. */
export function adjustmentDelta(current: number, next: unknown): number {
  if (!isInteger(next) || next < 0 || next > MAX_QUANTITY) {
    throw new InventoryError('bad_quantity', 'Stock must be a whole number between 0 and 100000');
  }
  return next - current;
}

export function validateReason(value: unknown): string {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (reason.length < 3 || reason.length > MAX_REASON) {
    throw new InventoryError('reason_required', 'A reason between 3 and 200 characters is required');
  }
  return reason;
}

export interface StockLine {
  medicineId: string;
  qtyChange: number;
  /** When set, the change applies to this batch instead of the medicine total. */
  batchId?: string | null;
}

/** Collapses lines for the same medicine and batch, and drops lines that cancel out. */
export function normalizeLines(lines: StockLine[]): StockLine[] {
  const merged = new Map<string, StockLine>();
  for (const line of lines) {
    if (!line || typeof line.medicineId !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(line.medicineId)) {
      throw new InventoryError('bad_quantity', 'Unknown medicine in the movement');
    }
    const change = validateChange(line.qtyChange);
    const batchId = line.batchId ?? null;
    if (batchId !== null && !/^[a-zA-Z0-9_-]{1,60}$/.test(batchId)) {
      throw new InventoryError('bad_quantity', 'Unknown batch in the movement');
    }
    const key = `${line.medicineId}|${batchId ?? ''}`;
    const current = merged.get(key);
    if (current) current.qtyChange += change;
    else merged.set(key, { medicineId: line.medicineId, qtyChange: change, batchId });
  }
  const result: StockLine[] = [];
  for (const line of merged.values()) {
    if (line.qtyChange === 0) continue;
    validateChange(line.qtyChange);
    result.push(line);
  }
  return result.sort((a, b) => a.medicineId.localeCompare(b.medicineId)
    || String(a.batchId ?? '').localeCompare(String(b.batchId ?? '')));
}

/* ---------- dates and expiry ---------- */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in the pharmacy's timezone, as YYYY-MM-DD. */
export function todayInCairo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now);
}

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  /* Round-tripping rejects days that do not exist, such as 30 February. */
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Whole days from today until the date; negative when it has passed. */
export function daysUntil(date: string, today: string): number {
  const from = Date.parse(`${today}T00:00:00Z`);
  const to = Date.parse(`${date}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export const EXPIRY_BUCKETS = ['expired', 'd30', 'd60', 'd90', 'later', 'unknown'] as const;
export type ExpiryBucket = (typeof EXPIRY_BUCKETS)[number];

/** Which expiry window a batch falls in. A batch expiring today is still sellable. */
export function expiryBucket(expiryDate: string | null, today: string): ExpiryBucket {
  if (!expiryDate) return 'unknown';
  const days = daysUntil(expiryDate, today);
  if (days < 0) return 'expired';
  if (days <= 30) return 'd30';
  if (days <= 60) return 'd60';
  if (days <= 90) return 'd90';
  return 'later';
}

export interface BatchStock {
  id: string;
  medicineId: string;
  available: number;
  expiryDate: string | null;
  status: string;
  createdAt?: string;
}

export interface Allocation {
  batchId: string;
  qty: number;
}

/** Sellable batches are active, have stock, and have not expired. */
export function isSellable(batch: BatchStock, today: string): boolean {
  if (batch.status !== 'Active' || batch.available <= 0) return false;
  return !batch.expiryDate || batch.expiryDate >= today;
}

/** Orders sellable batches by earliest expiry (unknown expiry last). */
export function fefoOrder(batches: BatchStock[], today: string): BatchStock[] {
  return batches
    .filter((batch) => isSellable(batch, today))
    .sort((a, b) => {
      if (a.expiryDate !== b.expiryDate) {
        if (!a.expiryDate) return 1;
        if (!b.expiryDate) return -1;
        return a.expiryDate < b.expiryDate ? -1 : 1;
      }
      const created = String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
      return created !== 0 ? created : a.id.localeCompare(b.id);
    });
}

/** First expired, first out: takes the requested quantity from the earliest expiring stock. */
export function allocateFefo(
  batches: BatchStock[],
  qty: number,
  today: string,
): { allocations: Allocation[]; shortage: number } {
  const wanted = validateQuantity(qty);
  const ordered = fefoOrder(batches, today);
  const allocations: Allocation[] = [];
  let remaining = wanted;
  for (const batch of ordered) {
    if (remaining === 0) break;
    const take = Math.min(batch.available, remaining);
    if (take <= 0) continue;
    allocations.push({ batchId: batch.id, qty: take });
    remaining -= take;
  }
  return { allocations, shortage: remaining };
}

/* ---------- batch field validation ---------- */

export function validateBatchNumber(value: unknown): string {
  const batch = typeof value === 'string' ? value.trim() : '';
  if (batch.length < 1 || batch.length > 40 || !/^[\p{L}\p{N}][\p{L}\p{N}\-_.\/ ]*$/u.test(batch)) {
    throw new InventoryError('bad_batch', 'Batch number must be 1 to 40 letters, digits, dots, dashes or slashes');
  }
  return batch;
}

export function validateDate(value: unknown, field: string): string {
  if (!isDate(value)) throw new InventoryError('bad_date', `${field} must be a valid date`);
  return value;
}

export function validateOptionalDate(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  return validateDate(value, field);
}

export function validateMoney(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1_000_000) {
    throw new InventoryError('bad_money', `${field} must be a number between 0 and 1000000`);
  }
  return Math.round(value * 100) / 100;
}

export interface MovementQuery {
  page: number;
  pageSize: number;
  medicineId?: string;
  batchId?: string;
  types?: MovementType[];
  from?: string;
  to?: string;
  referenceType?: ReferenceType;
  referenceId?: string;
}

export type ParsedFilters = { ok: true; filters: MovementQuery } | { ok: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-zA-Z0-9_-]{1,60}$/;

/** Validates the movement history query string. Anything unexpected is rejected. */
export function parseMovementFilters(params: URLSearchParams): ParsedFilters {
  const positive = (name: string, fallback: number, max: number): number | null => {
    const raw = params.get(name);
    if (raw === null || raw === '') return fallback;
    if (!/^\d{1,7}$/.test(raw)) return null;
    const value = Number(raw);
    return value >= 1 && value <= max ? value : null;
  };
  const page = positive('page', 1, 100_000);
  if (page === null) return { ok: false, error: 'bad_page' };
  const pageSize = positive('pageSize', 25, 100);
  if (pageSize === null) return { ok: false, error: 'bad_page_size' };

  const filters: MovementQuery = { page, pageSize };

  const medicineId = params.get('medicineId');
  if (medicineId) {
    if (!ID.test(medicineId)) return { ok: false, error: 'bad_medicine' };
    filters.medicineId = medicineId;
  }

  const rawTypes = params.getAll('type').flatMap((value) => value.split(',')).map((value) => value.trim()).filter(Boolean);
  if (rawTypes.length) {
    if (rawTypes.length > MOVEMENT_TYPES.length) return { ok: false, error: 'bad_type' };
    for (const type of rawTypes) {
      if (!(MOVEMENT_TYPES as readonly string[]).includes(type)) return { ok: false, error: 'bad_type' };
    }
    filters.types = [...new Set(rawTypes)] as MovementType[];
  }

  for (const name of ['from', 'to'] as const) {
    const raw = params.get(name);
    if (!raw) continue;
    if (!DATE.test(raw) || Number.isNaN(new Date(`${raw}T00:00:00Z`).getTime())) return { ok: false, error: 'bad_date' };
    filters[name] = raw;
  }
  if (filters.from && filters.to && filters.from > filters.to) return { ok: false, error: 'bad_date_range' };

  const batchId = params.get('batchId');
  if (batchId) {
    if (!ID.test(batchId)) return { ok: false, error: 'bad_batch' };
    filters.batchId = batchId;
  }

  const referenceType = params.get('referenceType');
  if (referenceType) {
    if (!(REFERENCE_TYPES as readonly string[]).includes(referenceType)) return { ok: false, error: 'bad_reference' };
    filters.referenceType = referenceType as ReferenceType;
  }
  const referenceId = params.get('referenceId');
  if (referenceId) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(referenceId)) return { ok: false, error: 'bad_reference' };
    filters.referenceId = referenceId;
  }

  return { ok: true, filters };
}
