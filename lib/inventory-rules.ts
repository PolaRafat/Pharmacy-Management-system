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

export const REFERENCE_TYPES = ['invoice', 'purchase', 'order', 'medicine', 'adjustment', 'migration'] as const;

export type ReferenceType = (typeof REFERENCE_TYPES)[number];

export const MAX_QUANTITY = 100_000;
const MAX_REASON = 200;

export type InventoryErrorCode =
  | 'bad_quantity'
  | 'reason_required'
  | 'not_found'
  | 'inactive'
  | 'insufficient_stock'
  | 'duplicate_movement';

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
    case 'bad_quantity':
    case 'reason_required':
      return { error: error.code, status: 400 };
    case 'not_found':
      return { error: error.code, status: 404 };
    case 'inactive':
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
}

/** Collapses lines for the same medicine and drops lines that cancel out. */
export function normalizeLines(lines: StockLine[]): StockLine[] {
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (!line || typeof line.medicineId !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(line.medicineId)) {
      throw new InventoryError('bad_quantity', 'Unknown medicine in the movement');
    }
    const change = validateChange(line.qtyChange);
    merged.set(line.medicineId, (merged.get(line.medicineId) ?? 0) + change);
  }
  const result: StockLine[] = [];
  for (const [medicineId, qtyChange] of merged) {
    if (qtyChange === 0) continue;
    validateChange(qtyChange);
    result.push({ medicineId, qtyChange });
  }
  return result.sort((a, b) => a.medicineId.localeCompare(b.medicineId));
}

export interface MovementQuery {
  page: number;
  pageSize: number;
  medicineId?: string;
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
