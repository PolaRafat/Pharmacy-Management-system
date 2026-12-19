import type { PoolClient } from 'pg';
import { query } from './db';
import {
  InventoryError,
  allocateFefo,
  todayInCairo,
  validateBatchNumber,
  validateDate,
  validateMoney,
  validateOptionalDate,
  validateQuantity,
  type Allocation,
  type BatchStock,
  type Shortage,
  type StockLine,
} from './inventory-rules';
import { applyMovements, insertBatch, type AppliedMovement, type MovementMeta } from './inventory';

const TODAY = "(now() at time zone 'Africa/Cairo')::date";

export interface SellRequest {
  medicineId: string;
  qty: number;
}

interface BatchRow {
  id: string;
  medicine_id: string;
  available_quantity: number;
  expiry_date: string | null;
  status: string;
  created_at: string;
}

async function medicineName(client: PoolClient, medicineId: string): Promise<string> {
  const { rows } = await client.query<{ name: string }>('select name from pharmacy.medicines where id = $1', [medicineId]);
  return rows[0]?.name ?? medicineId;
}

/** Locks the eligible batches of one medicine and allocates first-expired-first-out. */
export async function allocateForSale(
  client: PoolClient,
  medicineId: string,
  qty: number,
  today: string = todayInCairo(),
): Promise<Allocation[]> {
  const wanted = validateQuantity(qty);
  const { rows } = await client.query<BatchRow>(
    `select id, medicine_id, available_quantity, expiry_date::text as expiry_date, status, created_at::text as created_at
       from pharmacy.medicine_batches
      where medicine_id = $1 and status = 'Active' and available_quantity > 0
      order by expiry_date nulls last, created_at, id
      for update`,
    [medicineId],
  );
  const stock: BatchStock[] = rows.map((row) => ({
    id: row.id,
    medicineId: row.medicine_id,
    available: row.available_quantity,
    expiryDate: row.expiry_date,
    status: row.status,
    createdAt: row.created_at,
  }));
  const { allocations, shortage } = allocateFefo(stock, wanted, today);
  if (shortage > 0) {
    throw new InventoryError('insufficient_stock', 'Not enough sellable stock', [
      { id: medicineId, name: await medicineName(client, medicineId), available: wanted - shortage, requested: wanted },
    ]);
  }
  return allocations;
}

/** Sells each requested medicine from its earliest expiring batches, one movement per batch. */
export async function sellFefo(client: PoolClient, requests: SellRequest[], meta: MovementMeta): Promise<AppliedMovement[]> {
  const lines: StockLine[] = [];
  const shortages: Shortage[] = [];
  for (const request of requests) {
    try {
      const allocations = await allocateForSale(client, request.medicineId, request.qty);
      for (const allocation of allocations) {
        lines.push({ medicineId: request.medicineId, batchId: allocation.batchId, qtyChange: -allocation.qty });
      }
    } catch (error) {
      if (error instanceof InventoryError && error.code === 'insufficient_stock') shortages.push(...error.shortages);
      else throw error;
    }
  }
  if (shortages.length) throw new InventoryError('insufficient_stock', 'Not enough sellable stock', shortages);
  return applyMovements(client, lines, meta);
}

/** Puts stock back into the batches it came from, reopening a withdrawn batch if needed. */
export async function restoreAllocations(
  client: PoolClient,
  allocations: { medicineId: string; batchId: string; qty: number }[],
  meta: MovementMeta,
): Promise<AppliedMovement[]> {
  if (!allocations.length) return [];
  const ids = [...new Set(allocations.map((row) => row.batchId))];
  await client.query(
    "update pharmacy.medicine_batches set status = 'Active', updated_at = now() where id = any($1) and status = 'Withdrawn'",
    [ids],
  );
  return applyMovements(
    client,
    allocations.map((row) => ({ medicineId: row.medicineId, batchId: row.batchId, qtyChange: validateQuantity(row.qty) })),
    meta,
  );
}

export interface SellableStock {
  sellable: number;
  physical: number;
  nearestExpiry: string | null;
}

/** Sellable and physical quantities per medicine, from its batches. */
export async function sellableQuantities(client: PoolClient, medicineIds: string[]): Promise<Map<string, SellableStock>> {
  const map = new Map<string, SellableStock>();
  if (!medicineIds.length) return map;
  const { rows } = await client.query<{ medicine_id: string; sellable: number; physical: number; nearest_expiry: string | null }>(
    `select medicine_id,
            coalesce(sum(available_quantity) filter (where status = 'Active' and (expiry_date is null or expiry_date >= ${TODAY})), 0)::int as sellable,
            coalesce(sum(available_quantity) filter (where status <> 'Withdrawn'), 0)::int as physical,
            min(expiry_date) filter (where available_quantity > 0 and status = 'Active')::text as nearest_expiry
       from pharmacy.medicine_batches
      where medicine_id = any($1)
      group by medicine_id`,
    [medicineIds],
  );
  for (const row of rows) {
    map.set(row.medicine_id, { sellable: row.sellable, physical: row.physical, nearestExpiry: row.nearest_expiry });
  }
  for (const id of medicineIds) {
    if (!map.has(id)) map.set(id, { sellable: 0, physical: 0, nearestExpiry: null });
  }
  return map;
}

export interface ReceiveLine {
  medicineId: string;
  qty: number;
  batchNumber: string;
  expiryDate: string;
  manufactureDate?: string | null;
  unitCost: number;
  sellingPrice?: number | null;
  supplierId?: string | null;
  purchaseId?: string | null;
}

/**
 * Receives stock into its batch. A batch number that already exists for the medicine
 * is topped up only when its expiry matches; a different expiry is a conflict, not a
 * silent merge. Stock always arrives through a movement.
 */
export async function receiveLine(
  client: PoolClient,
  line: ReceiveLine,
  meta: MovementMeta,
): Promise<AppliedMovement[]> {
  const qty = validateQuantity(line.qty);
  const batchNumber = validateBatchNumber(line.batchNumber);
  const expiryDate = validateDate(line.expiryDate, 'expiryDate');
  const manufactureDate = validateOptionalDate(line.manufactureDate ?? null, 'manufactureDate');
  if (manufactureDate && manufactureDate > expiryDate) throw new InventoryError('bad_date', 'Manufacturing date is after the expiry date');
  const unitCost = validateMoney(line.unitCost, 'unitCost');
  const sellingPrice = line.sellingPrice === null || line.sellingPrice === undefined ? null : validateMoney(line.sellingPrice, 'sellingPrice');

  const { rows } = await client.query<{ id: string; expiry_date: string | null; status: string }>(
    'select id, expiry_date::text as expiry_date, status from pharmacy.medicine_batches where medicine_id = $1 and batch_number = $2 for update',
    [line.medicineId, batchNumber],
  );
  const existing = rows[0];
  let batchId: string;
  if (existing) {
    if (existing.status === 'Withdrawn') throw new InventoryError('inactive', 'That batch is withdrawn');
    if (existing.expiry_date !== expiryDate) {
      throw new InventoryError('batch_conflict', 'A batch with this number already exists with a different expiry date');
    }
    await client.query('update pharmacy.medicine_batches set initial_quantity = initial_quantity + $2, updated_at = now() where id = $1', [existing.id, qty]);
    batchId = existing.id;
  } else {
    batchId = await insertBatch(client, {
      medicineId: line.medicineId,
      batchNumber,
      expiryDate,
      manufactureDate,
      initialQuantity: qty,
      unitCost,
      sellingPrice,
      supplierId: line.supplierId ?? null,
      purchaseId: line.purchaseId ?? null,
    });
  }
  return applyMovements(client, [{ medicineId: line.medicineId, batchId, qtyChange: qty }], meta);
}

export interface BatchListFilters {
  search?: string;
  expiry?: 'expired' | 'd30' | 'd60' | 'd90' | 'valid' | 'unknown';
  supplierId?: string;
  medicineId?: string;
  status?: string;
  sort?: 'expiry' | 'medicine' | 'recent';
  page: number;
  pageSize: number;
}

export interface BatchListItem {
  id: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  supplierId: string | null;
  supplierName: string | null;
  purchaseId: string | null;
  purchaseNo: string | null;
  manufactureDate: string | null;
  expiryDate: string | null;
  initialQuantity: number;
  availableQuantity: number;
  unitCost: number;
  sellingPrice: number | null;
  status: string;
  createdAt: string;
  daysLeft: number | null;
}

interface BatchListRow {
  id: string;
  medicine_id: string;
  medicine_name: string;
  batch_number: string;
  supplier_id: string | null;
  supplier_name: string | null;
  purchase_id: string | null;
  purchase_no: string | null;
  manufacture_date: string | null;
  expiry_date: string | null;
  initial_quantity: number;
  available_quantity: number;
  unit_cost: number;
  selling_price: number | null;
  status: string;
  created_at: string;
  days_left: number | null;
}

function batchWhere(filters: BatchListFilters): { clause: string; args: unknown[] } {
  const where: string[] = [];
  const args: unknown[] = [];
  if (filters.medicineId) {
    args.push(filters.medicineId);
    where.push(`b.medicine_id = $${args.length}`);
  }
  if (filters.search) {
    args.push(`%${filters.search}%`);
    where.push(`(m.name ilike $${args.length} or b.batch_number ilike $${args.length})`);
  }
  if (filters.supplierId) {
    args.push(filters.supplierId);
    where.push(`b.supplier_id = $${args.length}`);
  }
  if (filters.status) {
    args.push(filters.status);
    where.push(`b.status = $${args.length}`);
  }
  switch (filters.expiry) {
    case 'expired':
      where.push(`b.expiry_date < ${TODAY}`);
      break;
    case 'd30':
      where.push(`b.expiry_date >= ${TODAY} and b.expiry_date <= ${TODAY} + 30`);
      break;
    case 'd60':
      where.push(`b.expiry_date >= ${TODAY} and b.expiry_date <= ${TODAY} + 60`);
      break;
    case 'd90':
      where.push(`b.expiry_date >= ${TODAY} and b.expiry_date <= ${TODAY} + 90`);
      break;
    case 'valid':
      where.push(`(b.expiry_date is null or b.expiry_date >= ${TODAY})`);
      break;
    case 'unknown':
      where.push('b.expiry_date is null');
      break;
    default:
      break;
  }
  return { clause: where.length ? `where ${where.join(' and ')}` : '', args };
}

const BATCH_SELECT = `select b.id, b.medicine_id, m.name as medicine_name, b.batch_number,
    b.supplier_id, s.name as supplier_name, b.purchase_id, p.no as purchase_no,
    b.manufacture_date::text as manufacture_date, b.expiry_date::text as expiry_date,
    b.initial_quantity, b.available_quantity, b.unit_cost::float as unit_cost, b.selling_price::float as selling_price,
    b.status, b.created_at::text as created_at,
    case when b.expiry_date is null then null else (b.expiry_date - ${TODAY}) end as days_left
  from pharmacy.medicine_batches b
  join pharmacy.medicines m on m.id = b.medicine_id
  left join pharmacy.suppliers s on s.id = b.supplier_id
  left join pharmacy.purchases p on p.id = b.purchase_id`;

function toItem(row: BatchListRow): BatchListItem {
  return {
    id: row.id,
    medicineId: row.medicine_id,
    medicineName: row.medicine_name,
    batchNumber: row.batch_number,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    purchaseId: row.purchase_id,
    purchaseNo: row.purchase_no,
    manufactureDate: row.manufacture_date,
    expiryDate: row.expiry_date,
    initialQuantity: row.initial_quantity,
    availableQuantity: row.available_quantity,
    unitCost: row.unit_cost,
    sellingPrice: row.selling_price,
    status: row.status,
    createdAt: row.created_at,
    daysLeft: row.days_left,
  };
}

export async function listBatches(filters: BatchListFilters): Promise<{ batches: BatchListItem[]; total: number; pages: number }> {
  const { clause, args } = batchWhere(filters);
  const order = filters.sort === 'medicine'
    ? 'm.name, b.expiry_date nulls last, b.id'
    : filters.sort === 'recent'
      ? 'b.created_at desc, b.id'
      : 'b.expiry_date nulls last, m.name, b.id';
  const offset = (filters.page - 1) * filters.pageSize;
  const [counted, rows] = await Promise.all([
    query<{ n: number }>(
      `select count(*)::int as n from pharmacy.medicine_batches b join pharmacy.medicines m on m.id = b.medicine_id ${clause}`,
      args,
    ),
    query<BatchListRow>(`${BATCH_SELECT} ${clause} order by ${order} limit $${args.length + 1} offset $${args.length + 2}`,
      [...args, filters.pageSize, offset]),
  ]);
  const total = counted[0]?.n ?? 0;
  return { batches: rows.map(toItem), total, pages: Math.max(1, Math.ceil(total / filters.pageSize)) };
}

export async function getBatch(id: string): Promise<BatchListItem | null> {
  const rows = await query<BatchListRow>(`${BATCH_SELECT} where b.id = $1`, [id]);
  return rows[0] ? toItem(rows[0]) : null;
}

export interface ExpirySummary {
  expiredBatches: number;
  expiredUnits: number;
  expiredValue: number;
  d30Batches: number;
  d30Units: number;
  d30Value: number;
  d60Batches: number;
  d60Units: number;
  d60Value: number;
  d90Batches: number;
  d90Units: number;
  d90Value: number;
  totalUnits: number;
  totalValue: number;
}

/** Counts and value at risk for the expiry dashboard, from live batch quantities. */
export async function expirySummary(): Promise<ExpirySummary> {
  const rows = await query<Record<string, number>>(
    `select
       count(*) filter (where expiry_date < ${TODAY})::int as expired_batches,
       coalesce(sum(available_quantity) filter (where expiry_date < ${TODAY}), 0)::int as expired_units,
       coalesce(sum(available_quantity * unit_cost) filter (where expiry_date < ${TODAY}), 0)::float as expired_value,
       count(*) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 30)::int as d30_batches,
       coalesce(sum(available_quantity) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 30), 0)::int as d30_units,
       coalesce(sum(available_quantity * unit_cost) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 30), 0)::float as d30_value,
       count(*) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 60)::int as d60_batches,
       coalesce(sum(available_quantity) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 60), 0)::int as d60_units,
       coalesce(sum(available_quantity * unit_cost) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 60), 0)::float as d60_value,
       count(*) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 90)::int as d90_batches,
       coalesce(sum(available_quantity) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 90), 0)::int as d90_units,
       coalesce(sum(available_quantity * unit_cost) filter (where expiry_date >= ${TODAY} and expiry_date <= ${TODAY} + 90), 0)::float as d90_value,
       coalesce(sum(available_quantity), 0)::int as total_units,
       coalesce(sum(available_quantity * unit_cost), 0)::float as total_value
     from pharmacy.medicine_batches
     where status = 'Active' and available_quantity > 0`,
  );
  const row = rows[0] ?? {};
  return {
    expiredBatches: row.expired_batches ?? 0,
    expiredUnits: row.expired_units ?? 0,
    expiredValue: row.expired_value ?? 0,
    d30Batches: row.d30_batches ?? 0,
    d30Units: row.d30_units ?? 0,
    d30Value: row.d30_value ?? 0,
    d60Batches: row.d60_batches ?? 0,
    d60Units: row.d60_units ?? 0,
    d60Value: row.d60_value ?? 0,
    d90Batches: row.d90_batches ?? 0,
    d90Units: row.d90_units ?? 0,
    d90Value: row.d90_value ?? 0,
    totalUnits: row.total_units ?? 0,
    totalValue: row.total_value ?? 0,
  };
}
