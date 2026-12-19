import { transaction } from '@/lib/db';
import { fail, json, body } from '@/lib/http';
import { applyMovements, insertBatch, inventoryFailure, validateReason } from '@/lib/inventory';
import { listBatches, type BatchListFilters } from '@/lib/batches';
import {
  validateBatchNumber, validateDate, validateMoney, validateOptionalDate, validateQuantity,
} from '@/lib/inventory-rules';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

const EXPIRY = new Set(['expired', 'd30', 'd60', 'd90', 'valid', 'unknown']);
const SORT = new Set(['expiry', 'medicine', 'recent']);

function parseFilters(params: URLSearchParams): BatchListFilters | null {
  const positive = (name: string, fallback: number, max: number): number | null => {
    const raw = params.get(name);
    if (raw === null || raw === '') return fallback;
    if (!/^\d{1,7}$/.test(raw)) return null;
    const value = Number(raw);
    return value >= 1 && value <= max ? value : null;
  };
  const page = positive('page', 1, 100000);
  const pageSize = positive('pageSize', 25, 100);
  if (page === null || pageSize === null) return null;
  const filters: BatchListFilters = { page, pageSize };
  const search = params.get('search')?.trim();
  if (search) {
    if (search.length > 60) return null;
    filters.search = search;
  }
  const expiry = params.get('expiry');
  if (expiry) {
    if (!EXPIRY.has(expiry)) return null;
    filters.expiry = expiry as BatchListFilters['expiry'];
  }
  const supplierId = params.get('supplierId');
  if (supplierId) {
    if (!/^[a-zA-Z0-9_-]{1,60}$/.test(supplierId)) return null;
    filters.supplierId = supplierId;
  }
  const medicineId = params.get('medicineId');
  if (medicineId) {
    if (!/^[a-zA-Z0-9_-]{1,60}$/.test(medicineId)) return null;
    filters.medicineId = medicineId;
  }
  const status = params.get('status');
  if (status) {
    if (!['Active', 'Depleted', 'Withdrawn'].includes(status)) return null;
    filters.status = status;
  }
  const sort = params.get('sort');
  if (sort) {
    if (!SORT.has(sort)) return null;
    filters.sort = sort as BatchListFilters['sort'];
  }
  return filters;
}

export async function GET(request: Request): Promise<Response> {
  if (!await currentStaff()) return fail('unauthorized', 401);
  const filters = parseFilters(new URL(request.url).searchParams);
  if (!filters) return fail('bad_query', 400);
  return json(await listBatches(filters));
}

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'batch.create')) return fail('forbidden', 403);
  const input = await body(request);
  try {
    const medicineId = typeof input.medicineId === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(input.medicineId) ? input.medicineId : null;
    if (!medicineId) return fail('bad_fields');
    const batchNumber = validateBatchNumber(input.batchNumber);
    const expiryDate = validateDate(input.expiryDate, 'expiryDate');
    const manufactureDate = validateOptionalDate(input.manufactureDate ?? null, 'manufactureDate');
    if (manufactureDate && manufactureDate > expiryDate) return fail('bad_date');
    const quantity = validateQuantity(input.quantity);
    const unitCost = validateMoney(input.unitCost ?? 0, 'unitCost');
    const sellingPrice = input.sellingPrice === undefined || input.sellingPrice === null || input.sellingPrice === ''
      ? null : validateMoney(input.sellingPrice, 'sellingPrice');
    const reason = validateReason(input.reason);
    const result = await transaction(async (client) => {
      const { rowCount } = await client.query('select id from pharmacy.medicines where id = $1 and active', [medicineId]);
      if (!rowCount) return null;
      const batchId = await insertBatch(client, {
        medicineId, batchNumber, expiryDate, manufactureDate, initialQuantity: quantity, unitCost, sellingPrice,
      });
      await applyMovements(client, [{ medicineId, batchId, qtyChange: quantity }], {
        type: 'OPENING_BALANCE', reference: { type: 'medicine', id: batchId }, reason, userId: staff.id,
      });
      return batchId;
    });
    if (!result) return fail('not_found', 404);
    return json({ batch: { id: result } }, 201);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') return fail('batch_exists', 409);
    if (error && typeof error === 'object' && 'code' in error && (error.code === '22008' || error.code === '22007')) return fail('bad_date', 400);
    throw error;
  }
}
