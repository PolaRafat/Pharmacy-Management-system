import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query } from './db';
import {
  InventoryError,
  MOVEMENT_TYPES,
  REFERENCE_TYPES,
  normalizeLines,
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
  qtyChange: number;
  qtyBefore: number;
  qtyAfter: number;
}

interface LockedRow {
  id: string;
  name: string;
  qty: number;
  active: boolean;
}

/**
 * The single place that changes stock. Must run inside a transaction: it locks the
 * affected medicine rows, refuses negative stock, updates each quantity and writes
 * one movement per medicine with the before/after values. A movement that repeats
 * the same type and reference for the same medicine is refused, so a retried
 * business operation cannot post twice.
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

  const ids = normalized.map((line) => line.medicineId);
  const { rows } = await client.query<LockedRow>(
    'select id, name, qty, active from pharmacy.medicines where id = any($1) order by id for update',
    [ids],
  );
  const locked = new Map(rows.map((row) => [row.id, row]));
  for (const id of ids) {
    const row = locked.get(id);
    if (!row) throw new InventoryError('not_found', `Medicine ${id} does not exist`);
    if (!row.active) throw new InventoryError('inactive', `Medicine ${id} is not active`);
  }

  if (reference) {
    const { rows: posted } = await client.query<{ medicine_id: string }>(
      `select medicine_id from pharmacy.stock_movements
        where movement_type = $1 and reference_type = $2 and reference_id = $3 and medicine_id = any($4)`,
      [meta.type, reference.type, reference.id, ids],
    );
    if (posted.length) {
      throw new InventoryError('duplicate_movement', 'This operation is already recorded in the stock history');
    }
  }

  const shortages: Shortage[] = [];
  const planned = normalized.map((line) => {
    const row = locked.get(line.medicineId) as LockedRow;
    const after = row.qty + line.qtyChange;
    if (after < 0) shortages.push({ id: row.id, name: row.name, available: row.qty, requested: -line.qtyChange });
    return { line, row, after };
  });
  if (shortages.length) {
    throw new InventoryError('insufficient_stock', 'Not enough stock for this operation', shortages);
  }

  const applied: AppliedMovement[] = [];
  for (const { line, row, after } of planned) {
    await client.query('update pharmacy.medicines set qty = $2, updated_at = now() where id = $1', [row.id, after]);
    const { rows: inserted } = await client.query<{ id: string }>(
      `insert into pharmacy.stock_movements
         (medicine_id, movement_type, qty_change, qty_before, qty_after, reference_type, reference_id, reason, user_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       returning id::text as id`,
      [
        row.id,
        meta.type,
        line.qtyChange,
        row.qty,
        after,
        reference?.type ?? null,
        reference?.id ?? null,
        meta.reason ?? null,
        meta.userId ?? null,
      ],
    );
    applied.push({
      id: inserted[0]?.id ?? '',
      medicineId: row.id,
      medicineName: row.name,
      qtyChange: line.qtyChange,
      qtyBefore: row.qty,
      qtyAfter: after,
    });
  }
  return applied;
}

export interface StockInput {
  medicineId: string;
  qty: number;
  type: MovementType;
  reference?: MovementRef | null;
  reason?: string | null;
  userId?: number | null;
}

export async function increaseStock(client: PoolClient, input: StockInput): Promise<AppliedMovement[]> {
  return applyMovements(client, [{ medicineId: input.medicineId, qtyChange: validateQuantity(input.qty) }], input);
}

export async function decreaseStock(client: PoolClient, input: StockInput): Promise<AppliedMovement[]> {
  return applyMovements(client, [{ medicineId: input.medicineId, qtyChange: -validateQuantity(input.qty) }], input);
}

export interface AdjustInput {
  medicineId: string;
  newQty: number;
  reason: string;
  userId?: number | null;
  type?: MovementType;
}

/** Sets an absolute quantity after a manual count, recording the difference. */
export async function adjustStock(client: PoolClient, input: AdjustInput): Promise<AppliedMovement | null> {
  const reason = validateReason(input.reason);
  const { rows } = await client.query<{ id: string; qty: number }>(
    'select id, qty from pharmacy.medicines where id = $1 for update',
    [input.medicineId],
  );
  const current = rows[0];
  if (!current) throw new InventoryError('not_found', 'Medicine not found');
  const delta = current.qty === input.newQty ? 0 : validateChange(input.newQty - current.qty);
  if (delta === 0) return null;
  const [movement] = await applyMovements(
    client,
    [{ medicineId: current.id, qtyChange: delta }],
    { type: input.type ?? 'MANUAL_ADJUSTMENT', reference: { type: 'adjustment', id: randomUUID() }, reason, userId: input.userId ?? null },
  );
  return movement ?? null;
}

/** Availability check for a set of needs, without touching stock. */
export async function checkAvailability(
  client: PoolClient,
  needs: { medicineId: string; qty: number }[],
): Promise<Shortage[]> {
  if (!needs.length) return [];
  const { rows } = await client.query<{ id: string; name: string; qty: number }>(
    'select id, name, qty from pharmacy.medicines where id = any($1) order by id for update',
    [needs.map((need) => need.medicineId)],
  );
  const stock = new Map(rows.map((row) => [row.id, row]));
  const shortages: Shortage[] = [];
  for (const need of needs) {
    const row = stock.get(need.medicineId);
    if (!row || row.qty < need.qty) {
      shortages.push({ id: need.medicineId, name: row?.name ?? need.medicineId, available: row?.qty ?? 0, requested: need.qty });
    }
  }
  return shortages;
}

export interface MovementRecord {
  id: string;
  medicineId: string;
  medicineName: string;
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
      `select s.id::text as id, s.medicine_id, m.name as medicine_name, s.movement_type, s.qty_change,
              s.qty_before, s.qty_after, s.reference_type, s.reference_id, s.reason,
              u.name as staff_name, s.created_at
         from pharmacy.stock_movements s
         join pharmacy.medicines m on m.id = s.medicine_id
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
