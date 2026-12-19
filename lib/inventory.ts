import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query } from './db';
import {
  InventoryError,
  MOVEMENT_TYPES,
  REFERENCE_TYPES,
  normalizeLines,
  todayInCairo,
  validateChange,
  validateQuantity,
  validateReason,
  type MovementQuery,
  type MovementType,
  type ReferenceType,
  type Shortage,
  type StockLine,
} from './inventory-rules';

export * from './inventory-rules';

export interface MovementRef {
  type: ReferenceType;
  id: string;
}

export interface MovementMeta {
  type: MovementType;
  reference?: MovementRef | null;
  reason?: string | null;
  userId?: number | null;
}

export interface AppliedMovement {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string | null;
  qtyChange: number;
  qtyBefore: number;
  qtyAfter: number;
}

interface LockedMedicine {
  id: string;
  name: string;
  qty: number;
  active: boolean;
}

interface LockedBatch {
  id: string;
  medicine_id: string;
  available_quantity: number;
  expiry_date: string | null;
  status: string;
}

/** Movement types that take stock out of the sellable pool and so may not touch an expired batch. */
const SALE_TYPES = new Set<MovementType>(['POS_SALE', 'ONLINE_ORDER_ACCEPTED']);

/**
 * The single place that changes stock. Must run inside a transaction: it locks the
 * affected medicine rows and batches, refuses negative stock, refuses to sell from
 * an expired batch, updates the quantities and writes one movement per medicine and
 * batch with the before/after values. A movement that repeats the same type and
 * reference is refused, so a retried business operation cannot post twice.
 *
 * `medicines.qty` is the sum of the batch quantities and is kept in step here.
 */
export async function applyMovements(
  client: PoolClient,
  lines: StockLine[],
  meta: MovementMeta,
): Promise<AppliedMovement[]> {
  const normalized = normalizeLines(lines);
  if (!normalized.length) throw new InventoryError('bad_quantity', 'The movement changes no quantities');
  const reference = meta.reference ?? null;
  if (!(MOVEMENT_TYPES as readonly string[]).includes(meta.type)) {
    throw new InventoryError('bad_quantity', 'Unknown movement type');
  }
  if (reference) {
    if (!(REFERENCE_TYPES as readonly string[]).includes(reference.type) || !reference.id || reference.id.length > 100) {
      throw new InventoryError('bad_quantity', 'Invalid reference');
    }
  }

  const medicineIds = [...new Set(normalized.map((line) => line.medicineId))];
  const batchIds = [...new Set(normalized.map((line) => line.batchId).filter((id): id is string => Boolean(id)))];

  const { rows: medicineRows } = await client.query<LockedMedicine>(
    'select id, name, qty, active from pharmacy.medicines where id = any($1) order by id for update',
    [medicineIds],
  );
  const medicines = new Map(medicineRows.map((row) => [row.id, row]));
  for (const id of medicineIds) {
    const row = medicines.get(id);
    if (!row) throw new InventoryError('not_found', `Medicine ${id} does not exist`);
    if (!row.active) throw new InventoryError('inactive', `Medicine ${id} is not active`);
  }

  const batches = new Map<string, LockedBatch>();
  if (batchIds.length) {
    const { rows } = await client.query<LockedBatch>(
      'select id, medicine_id, available_quantity, expiry_date, status from pharmacy.medicine_batches where id = any($1) order by id for update',
      [batchIds],
    );
    for (const row of rows) batches.set(row.id, row);
    for (const line of normalized) {
      if (!line.batchId) continue;
      const batch = batches.get(line.batchId);
      if (!batch) throw new InventoryError('not_found', `Batch ${line.batchId} does not exist`);
      if (batch.medicine_id !== line.medicineId) throw new InventoryError('bad_batch', 'Batch does not belong to this medicine');
      if (batch.status === 'Withdrawn') throw new InventoryError('inactive', 'Batch is withdrawn');
    }
  }

  if (reference) {
    if (batchIds.length) {
      const { rows: posted } = await client.query<{ batch_id: string }>(
        `select batch_id from pharmacy.stock_movements
          where movement_type = $1 and reference_type = $2 and reference_id = $3 and batch_id = any($4)`,
        [meta.type, reference.type, reference.id, batchIds],
      );
      if (posted.length) throw new InventoryError('duplicate_movement', 'This operation is already recorded in the stock history');
    }
    const medicineLevel = [...new Set(normalized.filter((line) => !line.batchId).map((line) => line.medicineId))];
    if (medicineLevel.length) {
      const { rows: posted } = await client.query<{ medicine_id: string }>(
        `select medicine_id from pharmacy.stock_movements
          where movement_type = $1 and reference_type = $2 and reference_id = $3 and batch_id is null and medicine_id = any($4)`,
        [meta.type, reference.type, reference.id, medicineLevel],
      );
      if (posted.length) throw new InventoryError('duplicate_movement', 'This operation is already recorded in the stock history');
    }
  }

  const today = todayInCairo();
  const shortages: Shortage[] = [];
  const planned = normalized.map((line) => {
    const medicine = medicines.get(line.medicineId) as LockedMedicine;
    if (line.batchId) {
      const batch = batches.get(line.batchId) as LockedBatch;
      if (line.qtyChange < 0 && batch.expiry_date && batch.expiry_date < today && SALE_TYPES.has(meta.type)) {
        throw new InventoryError('expired_batch', `Batch ${batch.id} has expired and cannot be sold`);
      }
      const before = batch.available_quantity;
      const after = before + line.qtyChange;
      if (after < 0) {
        shortages.push({ id: batch.id, name: `${medicine.name} (${batch.id})`, available: before, requested: -line.qtyChange });
      }
      return { line, medicine, batch, before, after };
    }
    const before = medicine.qty;
    const after = before + line.qtyChange;
    if (after < 0) {
      shortages.push({ id: medicine.id, name: medicine.name, available: before, requested: -line.qtyChange });
    }
    return { line, medicine, batch: null, before, after };
  });
  if (shortages.length) {
    throw new InventoryError('insufficient_stock', 'Not enough stock for this operation', shortages);
  }

  const applied: AppliedMovement[] = [];
  for (const { line, medicine, batch, before, after } of planned) {
    if (batch) {
      const status = after === 0 ? 'Depleted' : 'Active';
      await client.query(
        'update pharmacy.medicine_batches set available_quantity = $2, status = $3, updated_at = now() where id = $1',
        [batch.id, after, status],
      );
    }
    const { rows: inserted } = await client.query<{ id: string }>(
      `insert into pharmacy.stock_movements
         (medicine_id, movement_type, qty_change, qty_before, qty_after, reference_type, reference_id, batch_id, reason, user_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       returning id::text as id`,
      [
        line.medicineId,
        meta.type,
        line.qtyChange,
        before,
        after,
        reference?.type ?? null,
        reference?.id ?? null,
        batch?.id ?? null,
        meta.reason ?? null,
        meta.userId ?? null,
      ],
    );
    applied.push({
      id: inserted[0]?.id ?? '',
      medicineId: line.medicineId,
      medicineName: medicine.name,
      batchId: batch?.id ?? null,
      qtyChange: line.qtyChange,
      qtyBefore: before,
      qtyAfter: after,
    });
  }

  /* Keep the medicine total equal to the sum of its batches. */
  const totals = new Map<string, number>();
  for (const line of normalized) {
    totals.set(line.medicineId, (totals.get(line.medicineId) ?? 0) + line.qtyChange);
  }
  for (const [medicineId, change] of totals) {
    const medicine = medicines.get(medicineId) as LockedMedicine;
    const next = medicine.qty + change;
    if (next < 0) {
      throw new InventoryError('insufficient_stock', 'Not enough stock for this operation', [
        { id: medicineId, name: medicine.name, available: medicine.qty, requested: -change },
      ]);
    }
    await client.query('update pharmacy.medicines set qty = $2, updated_at = now() where id = $1', [medicineId, next]);
  }
  return applied;
}

export interface StockInput {
  medicineId: string;
  batchId?: string | null;
  qty: number;
  type: MovementType;
  reference?: MovementRef | null;
  reason?: string | null;
  userId?: number | null;
}

export async function increaseStock(client: PoolClient, input: StockInput): Promise<AppliedMovement[]> {
  return applyMovements(client, [{ medicineId: input.medicineId, batchId: input.batchId ?? null, qtyChange: validateQuantity(input.qty) }], input);
}

export async function decreaseStock(client: PoolClient, input: StockInput): Promise<AppliedMovement[]> {
  return applyMovements(client, [{ medicineId: input.medicineId, batchId: input.batchId ?? null, qtyChange: -validateQuantity(input.qty) }], input);
}

export interface AdjustInput {
  medicineId?: string;
  batchId?: string;
  newQty: number;
  reason: string;
  userId?: number | null;
  type?: MovementType;
}

/**
 * Sets an absolute quantity after a manual count, recording the difference. With a
 * batch it adjusts that batch; without one it creates an adjustment batch when stock
 * grows, or writes the difference off the earliest expiring batches when it shrinks.
 */
export async function adjustStock(client: PoolClient, input: AdjustInput): Promise<AppliedMovement[] | null> {
  const reason = validateReason(input.reason);
  const type = input.type ?? 'MANUAL_ADJUSTMENT';
  const reference = { type: 'adjustment' as ReferenceType, id: randomUUID() };

  if (input.batchId) {
    const { rows } = await client.query<{ id: string; medicine_id: string; available_quantity: number; status: string }>(
      'select id, medicine_id, available_quantity, status from pharmacy.medicine_batches where id = $1 for update',
      [input.batchId],
    );
    const batch = rows[0];
    if (!batch) throw new InventoryError('not_found', 'Batch not found');
    if (batch.status === 'Withdrawn') throw new InventoryError('inactive', 'Batch is withdrawn');
    if (!Number.isInteger(input.newQty) || input.newQty < 0 || input.newQty > 100000) {
      throw new InventoryError('bad_quantity', 'Stock must be a whole number between 0 and 100000');
    }
    const delta = input.newQty - batch.available_quantity;
    if (delta === 0) return null;
    return applyMovements(client, [{ medicineId: batch.medicine_id, batchId: batch.id, qtyChange: delta }], {
      type, reference, reason, userId: input.userId ?? null,
    });
  }

  if (!input.medicineId) throw new InventoryError('bad_quantity', 'A medicine or a batch is required');
  const { rows } = await client.query<{ id: string; qty: number; buy: number; sell: number }>(
    'select id, qty, buy::float as buy, sell::float as sell from pharmacy.medicines where id = $1 for update',
    [input.medicineId],
  );
  const medicine = rows[0];
  if (!medicine) throw new InventoryError('not_found', 'Medicine not found');
  if (!Number.isInteger(input.newQty) || input.newQty < 0 || input.newQty > 100000) {
    throw new InventoryError('bad_quantity', 'Stock must be a whole number between 0 and 100000');
  }
  const delta = input.newQty - medicine.qty;
  if (delta === 0) return null;

  if (delta > 0) {
    const batchId = await insertBatch(client, {
      medicineId: medicine.id,
      batchNumber: adjustmentBatchNumber(),
      expiryDate: null,
      manufactureDate: null,
      initialQuantity: delta,
      unitCost: medicine.buy,
      sellingPrice: medicine.sell,
      status: 'Active',
    });
    return applyMovements(client, [{ medicineId: medicine.id, batchId, qtyChange: delta }], {
      type, reference, reason, userId: input.userId ?? null,
    });
  }

  /* A shortfall is written off the batches that would leave first: sellable stock by
     expiry, then expired stock. */
  const { rows: batches } = await client.query<{ id: string; available_quantity: number; expiry_date: string | null; status: string }>(
    `select id, available_quantity, expiry_date, status from pharmacy.medicine_batches
      where medicine_id = $1 and available_quantity > 0 and status = 'Active'
      order by expiry_date nulls last, created_at, id for update`,
    [medicine.id],
  );
  let remaining = -delta;
  const lines: StockLine[] = [];
  for (const batch of batches) {
    if (remaining === 0) break;
    const take = Math.min(batch.available_quantity, remaining);
    lines.push({ medicineId: medicine.id, batchId: batch.id, qtyChange: -take });
    remaining -= take;
  }
  if (remaining > 0) {
    throw new InventoryError('insufficient_stock', 'Not enough recorded stock to adjust down to this quantity', [
      { id: medicine.id, name: medicine.id, available: medicine.qty - remaining, requested: medicine.qty },
    ]);
  }
  return applyMovements(client, lines, { type, reference, reason, userId: input.userId ?? null });
}

function adjustmentBatchNumber(): string {
  return `ADJ-${todayInCairo().replaceAll('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

export interface NewBatch {
  medicineId: string;
  batchNumber: string;
  expiryDate: string | null;
  manufactureDate: string | null;
  initialQuantity: number;
  unitCost: number;
  sellingPrice: number | null;
  supplierId?: string | null;
  purchaseId?: string | null;
  status?: 'Active' | 'Depleted';
}

/** Inserts a batch row with no stock. Stock always arrives through a movement. */
export async function insertBatch(client: PoolClient, input: NewBatch): Promise<string> {
  const id = `b${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  await client.query(
    `insert into pharmacy.medicine_batches
       (id, medicine_id, batch_number, supplier_id, purchase_id, manufacture_date, expiry_date,
        initial_quantity, available_quantity, unit_cost, selling_price, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11)`,
    [
      id, input.medicineId, input.batchNumber, input.supplierId ?? null, input.purchaseId ?? null,
      input.manufactureDate, input.expiryDate, input.initialQuantity, input.unitCost, input.sellingPrice,
      input.status ?? 'Active',
    ],
  );
  return id;
}

export interface MovementRecord {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string | null;
  batchNumber: string | null;
  type: MovementType;
  qtyChange: number;
  qtyBefore: number;
  qtyAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  reason: string | null;
  staffName: string | null;
  createdAt: string;
}

interface MovementRow {
  id: string;
  medicine_id: string;
  medicine_name: string;
  batch_id: string | null;
  batch_number: string | null;
  movement_type: MovementType;
  qty_change: number;
  qty_before: number;
  qty_after: number;
  reference_type: string | null;
  reference_id: string | null;
  reason: string | null;
  staff_name: string | null;
  created_at: string;
}

export interface MovementPage {
  movements: MovementRecord[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
}

/** Reads the movement history. Callers must have checked staff authorization. */
export async function listMovements(filters: MovementQuery): Promise<MovementPage> {
  const where: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, value: unknown): void => {
    args.push(value);
    where.push(sql.replace('?', `$${args.length}`));
  };

  if (filters.medicineId) add('s.medicine_id = ?', filters.medicineId);
  if (filters.batchId) add('s.batch_id = ?', filters.batchId);
  if (filters.types?.length) add('s.movement_type = any(?::text[])', filters.types);
  if (filters.from) {
    args.push(filters.from);
    where.push(`s.created_at >= ($${args.length}::date)::timestamp at time zone 'Africa/Cairo'`);
  }
  if (filters.to) {
    args.push(filters.to);
    where.push(`s.created_at < (($${args.length}::date + 1)::timestamp at time zone 'Africa/Cairo')`);
  }
  if (filters.referenceType) add('s.reference_type = ?', filters.referenceType);
  if (filters.referenceId) add('s.reference_id = ?', filters.referenceId);

  const clause = where.length ? `where ${where.join(' and ')}` : '';
  const offset = (filters.page - 1) * filters.pageSize;
  const [counted, rows] = await Promise.all([
    query<{ n: number }>(`select count(*)::int as n from pharmacy.stock_movements s ${clause}`, args),
    query<MovementRow>(
      `select s.id::text as id, s.medicine_id, m.name as medicine_name, s.batch_id, b.batch_number,
              s.movement_type, s.qty_change, s.qty_before, s.qty_after, s.reference_type, s.reference_id,
              s.reason, u.name as staff_name, s.created_at
         from pharmacy.stock_movements s
         join pharmacy.medicines m on m.id = s.medicine_id
         left join pharmacy.medicine_batches b on b.id = s.batch_id
         left join pharmacy.users u on u.id = s.user_id
         ${clause}
        order by s.created_at desc, s.id desc
        limit $${args.length + 1} offset $${args.length + 2}`,
      [...args, filters.pageSize, offset],
    ),
  ]);

  const total = counted[0]?.n ?? 0;
  return {
    movements: rows.map((row) => ({
      id: row.id,
      medicineId: row.medicine_id,
      medicineName: row.medicine_name,
      batchId: row.batch_id,
      batchNumber: row.batch_number,
      type: row.movement_type,
      qtyChange: row.qty_change,
      qtyBefore: row.qty_before,
      qtyAfter: row.qty_after,
      referenceType: row.reference_type,
      referenceId: row.reference_id,
      reason: row.reason,
      staffName: row.staff_name,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    page: filters.page,
    pageSize: filters.pageSize,
    total,
    pages: Math.max(1, Math.ceil(total / filters.pageSize)),
  };
}
