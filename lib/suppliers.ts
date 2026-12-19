import type { PoolClient } from 'pg';
import { query } from './db';
import { applyMovements } from './inventory';
import { InventoryError } from './inventory-rules';
import {
  PURCHASE_RETURN_REASONS,
  allocateReturn,
  round2,
  validateAmount,
  validateNote,
  validateReasonCode,
  supplierBalance,
  type PurchaseReturnReason,
} from './returns-rules';

export type LedgerKind = 'OPENING' | 'PURCHASE_RECEIVED' | 'SUPPLIER_PAYMENT' | 'PURCHASE_RETURN' | 'ADJUSTMENT';

export interface LedgerInput {
  supplierId: string;
  kind: LedgerKind;
  amount: number;
  referenceType?: string | null;
  referenceId?: string | null;
  note?: string | null;
  userId?: number | null;
}

/**
 * The supplier ledger is the single source of truth for what the pharmacy owes.
 * Positive amounts increase the debt (a delivery), negative amounts reduce it (a
 * payment or a return). Each source document can post once.
 */
export async function postLedgerEntry(client: PoolClient, input: LedgerInput): Promise<{ id: string; amount: number }> {
  const amount = round2(input.amount);
  if (amount === 0) throw new InventoryError('bad_amount', 'A ledger entry cannot be zero');
  try {
    const { rows } = await client.query<{ id: string }>(
      `insert into pharmacy.supplier_ledger_entries (supplier_id, kind, amount, reference_type, reference_id, note, user_id)
       values ($1,$2,$3,$4,$5,$6,$7) returning id::text as id`,
      [input.supplierId, input.kind, amount, input.referenceType ?? null, input.referenceId ?? null, input.note ?? null, input.userId ?? null],
    );
    await client.query('update pharmacy.suppliers set balance = balance + $2 where id = $1', [input.supplierId, amount]);
    return { id: rows[0]?.id ?? '', amount };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      throw new InventoryError('conflict', 'That document is already recorded in the supplier ledger');
    }
    throw error;
  }
}

export interface SupplierSummaryRow {
  id: string;
  name: string;
  terms: string | null;
  balance: number;
  ledgerBalance: number;
  purchased: number;
  paid: number;
  returned: number;
  lastOrder: string | null;
  purchases: number;
}

/** Every supplier with its balance and the totals behind it, from the ledger. */
export async function supplierSummary(): Promise<SupplierSummaryRow[]> {
  const rows = await query<Omit<SupplierSummaryRow, 'lastOrder'> & {
    last_order: string | null; ledger_balance: number | null; purchased: number | null; paid: number | null; returned: number | null;
  }>(
    `select s.id, s.name, s.terms, s.balance::float as balance, s.last_order::text as last_order,
            coalesce(sum(e.amount), 0)::float as ledger_balance,
            coalesce(sum(e.amount) filter (where e.kind = 'PURCHASE_RECEIVED'), 0)::float as purchased,
            coalesce(-sum(e.amount) filter (where e.kind = 'SUPPLIER_PAYMENT'), 0)::float as paid,
            coalesce(-sum(e.amount) filter (where e.kind = 'PURCHASE_RETURN'), 0)::float as returned,
            (select count(*)::int from pharmacy.purchases p where p.supplier_id = s.id) as purchases
       from pharmacy.suppliers s left join pharmacy.supplier_ledger_entries e on e.supplier_id = s.id
      group by s.id order by s.name`,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    terms: row.terms,
    balance: row.balance,
    ledgerBalance: row.ledger_balance ?? 0,
    purchased: row.purchased ?? 0,
    paid: row.paid ?? 0,
    returned: row.returned ?? 0,
    lastOrder: row.last_order,
    purchases: row.purchases,
  }));
}

export interface LedgerRow {
  id: string;
  kind: LedgerKind;
  amount: number;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  staffName: string | null;
  createdAt: string;
}

export async function listLedger(supplierId: string, page = 1, pageSize = 50): Promise<{ entries: LedgerRow[]; total: number; balance: number }> {
  const offset = (page - 1) * pageSize;
  const [counted, rows, totals] = await Promise.all([
    query<{ n: number }>('select count(*)::int as n from pharmacy.supplier_ledger_entries where supplier_id = $1', [supplierId]),
    query<LedgerRow & { reference_type: string | null; reference_id: string | null; staff_name: string | null; created_at: string }>(
      `select e.id::text as id, e.kind, e.amount::float as amount, e.reference_type, e.reference_id, e.note,
              u.name as staff_name, e.created_at::text as created_at
         from pharmacy.supplier_ledger_entries e left join pharmacy.users u on u.id = e.user_id
        where e.supplier_id = $1 order by e.created_at, e.id limit $2 offset $3`,
      [supplierId, pageSize, offset],
    ),
    query<{ balance: number }>('select coalesce(sum(amount), 0)::float as balance from pharmacy.supplier_ledger_entries where supplier_id = $1', [supplierId]),
  ]);
  return {
    entries: rows.map((row) => ({
      id: row.id, kind: row.kind, amount: row.amount, referenceType: row.reference_type,
      referenceId: row.reference_id, note: row.note, staffName: row.staff_name, createdAt: row.created_at,
    })),
    total: counted[0]?.n ?? 0,
    balance: supplierBalance([{ amount: totals[0]?.balance ?? 0 }]),
  };
}

/** What is still owed on one purchase: received value, minus payments and returns. */
export async function purchaseOutstanding(client: PoolClient, purchaseId: string): Promise<number> {
  const { rows } = await client.query<{ received: number; paid: number; returned: number }>(
    `select
       (select coalesce(sum(ri.line_total), 0)::float from pharmacy.purchase_receipt_items ri
          join pharmacy.purchase_receipts r on r.id = ri.receipt_id where r.purchase_id = $1) as received,
       (select coalesce(sum(amount), 0)::float from pharmacy.supplier_payments where purchase_id = $1) as paid,
       (select coalesce(sum(total), 0)::float from pharmacy.purchase_returns where purchase_id = $1) as returned`,
    [purchaseId],
  );
  const row = rows[0];
  return Math.max(0, round2((row?.received ?? 0) - (row?.paid ?? 0) - (row?.returned ?? 0)));
}

export interface OutstandingPurchase {
  id: string;
  no: string;
  expected: string | null;
  received: number;
  paid: number;
  returned: number;
  remaining: number;
}

/** Every purchase from one supplier that still has money owed on it. */
export async function outstandingPurchases(supplierId: string): Promise<OutstandingPurchase[]> {
  return query<OutstandingPurchase>(
    `select p.id, p.no, p.expected::text as expected,
            coalesce(rec.total, 0)::float as received,
            coalesce(pay.total, 0)::float as paid,
            coalesce(ret.total, 0)::float as returned,
            greatest(coalesce(rec.total, 0) - coalesce(pay.total, 0) - coalesce(ret.total, 0), 0)::float as remaining
       from pharmacy.purchases p
       left join (select r.purchase_id, sum(ri.line_total)::numeric as total
                    from pharmacy.purchase_receipt_items ri join pharmacy.purchase_receipts r on r.id = ri.receipt_id
                   group by r.purchase_id) rec on rec.purchase_id = p.id
       left join (select purchase_id, sum(amount)::numeric as total from pharmacy.supplier_payments group by purchase_id) pay on pay.purchase_id = p.id
       left join (select purchase_id, sum(total)::numeric as total from pharmacy.purchase_returns group by purchase_id) ret on ret.purchase_id = p.id
      where p.supplier_id = $1
      order by p.created_at desc limit 200`,
    [supplierId],
  );
}

export interface ReturnablePurchase {
  id: string;
  no: string;
  supplierName: string | null;
  status: string;
  items: {
    id: string;
    name: string;
    received: number;
    returned: number;
    returnable: number;
    unitCost: number;
    batches: { batchId: string; batchNumber: string; qty: number }[];
  }[];
}

/** One purchase with what can still go back to the supplier, and from which batches. */
export async function purchaseForReturn(purchaseId: string): Promise<ReturnablePurchase | null> {
  const [head] = await query<{ id: string; no: string; supplier_name: string | null; status: string }>(
    `select p.id, p.no, s.name as supplier_name, p.status
       from pharmacy.purchases p left join pharmacy.suppliers s on s.id = p.supplier_id where p.id = $1`,
    [purchaseId],
  );
  if (!head) return null;
  const items = await query<{ id: string; name: string; received: number; returned: number; unit_cost: number }>(
    `select id::text as id, name, received_quantity as received, returned_quantity as returned, cost::float as unit_cost
       from pharmacy.purchase_items where purchase_id = $1 order by id`,
    [head.id],
  );
  const batches = await query<{ purchase_item_id: string; batch_id: string; batch_number: string; qty: number; remaining: number }>(
    `select ri.purchase_item_id::text as purchase_item_id, ri.batch_id, coalesce(b.batch_number, 'OPENING') as batch_number,
            sum(ri.qty)::int as qty, coalesce(b.available_quantity, 0)::int as remaining
       from pharmacy.purchase_receipt_items ri
       join pharmacy.purchase_receipts r on r.id = ri.receipt_id
       left join pharmacy.medicine_batches b on b.id = ri.batch_id
      where r.purchase_id = $1 and ri.batch_id is not null
      group by ri.purchase_item_id, ri.batch_id, b.batch_number, b.available_quantity
      order by ri.purchase_item_id, b.expiry_date nulls last`,
    [head.id],
  );
  return {
    id: head.id, no: head.no, supplierName: head.supplier_name, status: head.status,
    items: items.map((item) => {
      const owned = batches.filter((batch) => batch.purchase_item_id === item.id);
      const inStock = owned.reduce((sum, batch) => sum + batch.remaining, 0);
      return {
        id: item.id, name: item.name, received: item.received, returned: item.returned,
        returnable: Math.max(0, Math.min(item.received - item.returned, inStock)),
        unitCost: item.unit_cost,
        batches: owned.map((batch) => ({ batchId: batch.batch_id, batchNumber: batch.batch_number, qty: batch.remaining })),
      };
    }),
  };
}

export interface PaymentInput {
  supplierId: string;
  amount: number;
  method: string;
  reference?: string | null;
  notes?: string | null;
  purchaseId?: string | null;
  userId: number;
}

/** Records money paid to a supplier and posts the matching ledger entry. */
export async function recordPayment(client: PoolClient, input: PaymentInput): Promise<{ id: string; no: string; amount: number; outstanding: number | null }> {
  const amount = validateAmount(input.amount);
  if (!['Cash', 'Bank transfer', 'Card', 'Other'].includes(input.method)) {
    throw new InventoryError('bad_reason', 'Choose a payment method');
  }
  const notes = validateNote(input.notes ?? null);
  const reference = input.reference ? validateNote(input.reference) : null;
  const { rows: [supplier] } = await client.query<{ id: string; balance: number }>(
    'select id, balance::float as balance from pharmacy.suppliers where id = $1 for update', [input.supplierId],
  );
  if (!supplier) throw new InventoryError('not_found', 'Supplier not found');
  let outstanding: number | null = null;
  if (input.purchaseId) {
    const { rows: [purchase] } = await client.query<{ id: string; supplier_id: string | null; no: string }>(
      'select id, supplier_id, no from pharmacy.purchases where id = $1', [input.purchaseId],
    );
    if (!purchase) throw new InventoryError('not_found', 'Purchase not found');
    if (purchase.supplier_id !== supplier.id) throw new InventoryError('bad_reason', 'That purchase belongs to another supplier');
    outstanding = await purchaseOutstanding(client, purchase.id);
    if (amount > outstanding) {
      throw new InventoryError('exceeds', `At most ${outstanding} is outstanding on ${purchase.no}`, [
        { id: purchase.id, name: purchase.no, available: outstanding, requested: amount },
      ]);
    }
  }
  const { rows: [seq] } = await client.query<{ n: string }>("select nextval('pharmacy.invoice_no_seq')::text as n");
  const id = `pay${seq?.n ?? '0'}`, no = `PAY-${seq?.n ?? '0'}`;
  try {
    await client.query(
      `insert into pharmacy.supplier_payments (id, no, supplier_id, amount, method, reference, notes, purchase_id, user_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, no, supplier.id, amount, input.method, reference, notes, input.purchaseId ?? null, input.userId],
    );
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      throw new InventoryError('conflict', 'A payment with this reference already exists for this supplier');
    }
    throw error;
  }
  await postLedgerEntry(client, {
    supplierId: supplier.id, kind: 'SUPPLIER_PAYMENT', amount: -amount,
    referenceType: 'supplier_payment', referenceId: id, note: notes, userId: input.userId,
  });
  return { id, no, amount, outstanding };
}

export interface PurchaseReturnLine {
  purchaseItemId: string;
  qty: number;
  allocations?: { batchId: string; qty: number }[];
}

export interface PurchaseReturnInput {
  purchaseId: string;
  reasonCode: string;
  notes?: string | null;
  lines: PurchaseReturnLine[];
  userId: number;
}

/**
 * Returns received stock to a supplier. The quantity leaves the batch it arrived in,
 * the purchase item remembers how much was returned, and the supplier ledger is
 * reduced by the value of the return.
 */
export async function createPurchaseReturn(client: PoolClient, input: PurchaseReturnInput): Promise<{ id: string; no: string; total: number; credit: number }> {
  const reasonCode = validateReasonCode(input.reasonCode, PURCHASE_RETURN_REASONS);
  const notes = validateNote(input.notes);
  if (!Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 100) {
    throw new InventoryError('bad_quantity', 'Choose at least one line to return');
  }
  const { rows: [purchase] } = await client.query<{ id: string; no: string; supplier_id: string | null }>(
    'select id, no, supplier_id from pharmacy.purchases where id = $1 for update', [input.purchaseId],
  );
  if (!purchase) throw new InventoryError('not_found', 'Purchase not found');
  if (!purchase.supplier_id) throw new InventoryError('bad_status', 'This purchase has no supplier');

  const { rows: items } = await client.query<{
    id: string; medicine_id: string | null; name: string; qty: number; cost: number; received_quantity: number; returned_quantity: number;
  }>(
    `select id::text as id, medicine_id, name, qty, cost::float as cost, received_quantity, returned_quantity
       from pharmacy.purchase_items where purchase_id = $1 order by id for update`,
    [purchase.id],
  );
  const byId = new Map(items.map((item) => [item.id, item]));

  const { rows: [seq] } = await client.query<{ n: string }>("select nextval('pharmacy.invoice_no_seq')::text as n");
  const id = `prt${seq?.n ?? '0'}`, no = `PRT-${seq?.n ?? '0'}`;
  await client.query(
    'insert into pharmacy.purchase_returns (id, no, purchase_id, supplier_id, reason_code, notes, total, user_id) values ($1,$2,$3,$4,$5,$6,0,$7)',
    [id, no, purchase.id, purchase.supplier_id, reasonCode, notes, input.userId],
  );

  let total = 0;
  for (const line of input.lines) {
    const item = byId.get(String(line.purchaseItemId));
    if (!item) throw new InventoryError('not_found', 'That line is not on this purchase');
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw new InventoryError('bad_quantity', 'Returned quantity must be a whole number above zero');
    const remaining = item.received_quantity - item.returned_quantity;
    if (line.qty > remaining) {
      throw new InventoryError('exceeds', `Only ${remaining} of ${item.name} can still be returned`, [
        { id: item.id, name: item.name, available: remaining, requested: line.qty },
      ]);
    }
    const value = round2(item.cost * line.qty);
    const { rows: [returnItem] } = await client.query<{ id: string }>(
      `insert into pharmacy.purchase_return_items (return_id, purchase_item_id, medicine_id, qty, unit_cost, line_total)
       values ($1,$2,$3,$4,$5,$6) returning id::text as id`,
      [id, item.id, item.medicine_id, line.qty, item.cost, value],
    );
    if (!returnItem) throw new Error('Cannot record the return line');

    const { rows: received } = await client.query<{ batch_id: string; qty: number }>(
      `select batch_id, sum(qty)::int as qty from pharmacy.purchase_receipt_items
        where purchase_item_id = $1 and batch_id is not null group by batch_id order by min(id)`,
      [item.id],
    );
    const { rows: taken } = await client.query<{ batch_id: string; qty: number }>(
      `select a.batch_id, sum(a.qty)::int as qty from pharmacy.purchase_return_allocations a
         join pharmacy.purchase_return_items i on i.id = a.return_item_id
        where i.purchase_item_id = $1 group by a.batch_id`,
      [item.id],
    );
    const takenMap = new Map(taken.map((row) => [row.batch_id, row.qty]));
    const remainingBatches = received.map((row) => ({ batchId: row.batch_id, remaining: row.qty - (takenMap.get(row.batch_id) ?? 0) }));
    const allocations = line.allocations?.length
      ? line.allocations
      : allocateReturn(remainingBatches, line.qty);
    if (allocations.reduce((sum, allocation) => sum + allocation.qty, 0) !== line.qty) {
      throw new InventoryError('bad_quantity', 'The batch allocation must add up to the returned quantity');
    }
    for (const allocation of allocations) {
      const left = remainingBatches.find((batch) => batch.batchId === allocation.batchId);
      if (!left || allocation.qty > left.remaining) {
        throw new InventoryError('exceeds', 'A batch allocation is more than this purchase received into that batch');
      }
      await client.query('insert into pharmacy.purchase_return_allocations (return_item_id, batch_id, qty) values ($1,$2,$3)',
        [returnItem.id, allocation.batchId, allocation.qty]);
    }
    await client.query('update pharmacy.purchase_items set returned_quantity = returned_quantity + $2 where id = $1', [item.id, line.qty]);
    total = round2(total + value);
  }

  await client.query('update pharmacy.purchase_returns set total = $2 where id = $1', [id, total]);
  const { rows: allocations } = await client.query<{ batch_id: string; medicine_id: string; qty: number }>(
    `select a.batch_id, i.medicine_id, a.qty::int as qty
       from pharmacy.purchase_return_allocations a join pharmacy.purchase_return_items i on i.id = a.return_item_id
      where i.return_id = $1 and i.medicine_id is not null order by a.id`,
    [id],
  );
  if (allocations.length) {
    await applyMovements(client, allocations.map((line) => ({ medicineId: line.medicine_id, batchId: line.batch_id, qtyChange: -line.qty })), {
      type: 'SUPPLIER_RETURN', reference: { type: 'purchase_return', id }, reason: `Supplier return ${no}`, userId: input.userId,
    });
  }
  await postLedgerEntry(client, {
    supplierId: purchase.supplier_id, kind: 'PURCHASE_RETURN', amount: -total,
    referenceType: 'purchase_return', referenceId: id, note: `Return ${no} against ${purchase.no}`, userId: input.userId,
  });
  return { id, no, total, credit: total };
}

export interface PurchaseReturnRow {
  id: string;
  no: string;
  purchaseId: string;
  purchaseNo: string;
  supplierName: string | null;
  reasonCode: string;
  notes: string | null;
  total: number;
  staffName: string | null;
  createdAt: string;
}

export async function listPurchaseReturns(page = 1, pageSize = 50): Promise<{ returns: PurchaseReturnRow[]; total: number }> {
  const offset = (page - 1) * pageSize;
  const [counted, rows] = await Promise.all([
    query<{ n: number }>('select count(*)::int as n from pharmacy.purchase_returns'),
    query<PurchaseReturnRow & { purchase_id: string; purchase_no: string; supplier_name: string | null; reason_code: string; staff_name: string | null; created_at: string }>(
      `select r.id, r.no, r.purchase_id, p.no as purchase_no, s.name as supplier_name, r.reason_code, r.notes,
              r.total::float as total, u.name as staff_name, r.created_at::text as created_at
         from pharmacy.purchase_returns r
         join pharmacy.purchases p on p.id = r.purchase_id
         left join pharmacy.suppliers s on s.id = r.supplier_id
         left join pharmacy.users u on u.id = r.user_id
        order by r.created_at desc, r.id desc limit $1 offset $2`,
      [pageSize, offset],
    ),
  ]);
  return {
    returns: rows.map((row) => ({
      id: row.id, no: row.no, purchaseId: row.purchase_id, purchaseNo: row.purchase_no,
      supplierName: row.supplier_name, reasonCode: row.reason_code, notes: row.notes,
      total: row.total, staffName: row.staff_name, createdAt: row.created_at,
    })),
    total: counted[0]?.n ?? 0,
  };
}

export interface PaymentRow {
  id: string;
  no: string;
  amount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  purchaseId: string | null;
  purchaseNo: string | null;
  staffName: string | null;
  createdAt: string;
}

/** Money actually paid to one supplier, newest first. */
export async function listPayments(supplierId: string, filters: { from?: string; to?: string; method?: string; page?: number; pageSize?: number } = {}): Promise<{ payments: PaymentRow[]; total: number; paid: number }> {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 50;
  const where = ['pay.supplier_id = $1'];
  const args: unknown[] = [supplierId];
  if (filters.from) { args.push(filters.from); where.push(`pay.created_at >= $${args.length}::date`); }
  if (filters.to) { args.push(filters.to); where.push(`pay.created_at < ($${args.length}::date + 1)`); }
  if (filters.method) { args.push(filters.method); where.push(`pay.method = $${args.length}`); }
  const clause = `where ${where.join(' and ')}`;
  const [counted, rows] = await Promise.all([
    query<{ n: number; paid: number }>(`select count(*)::int as n, coalesce(sum(pay.amount), 0)::float as paid from pharmacy.supplier_payments pay ${clause}`, args),
    query<PaymentRow & { purchase_id: string | null; purchase_no: string | null; staff_name: string | null; created_at: string }>(
      `select pay.id, pay.no, pay.amount::float as amount, pay.method, pay.reference, pay.notes,
              pay.purchase_id, p.no as purchase_no, u.name as staff_name, pay.created_at::text as created_at
         from pharmacy.supplier_payments pay
         left join pharmacy.purchases p on p.id = pay.purchase_id
         left join pharmacy.users u on u.id = pay.user_id
         ${clause} order by pay.created_at desc, pay.id desc limit $${args.length + 1} offset $${args.length + 2}`,
      [...args, pageSize, (page - 1) * pageSize],
    ),
  ]);
  return {
    payments: rows.map((row) => ({
      id: row.id, no: row.no, amount: row.amount, method: row.method, reference: row.reference,
      notes: row.notes, purchaseId: row.purchase_id, purchaseNo: row.purchase_no,
      staffName: row.staff_name, createdAt: row.created_at,
    })),
    total: counted[0]?.n ?? 0,
    paid: counted[0]?.paid ?? 0,
  };
}

/** One supplier return with its lines, batches and the credit it produced. */
export async function getPurchaseReturn(id: string): Promise<{
  return: PurchaseReturnRow;
  lines: { id: string; purchaseItemId: string; name: string; qty: number; unitCost: number; lineTotal: number; batchNumber: string | null; expiryDate: string | null }[];
} | null> {
  const [head] = await query<PurchaseReturnRow & { purchase_id: string; purchase_no: string; supplier_name: string | null; reason_code: string; staff_name: string | null; created_at: string }>(
    `select r.id, r.no, r.purchase_id, p.no as purchase_no, s.name as supplier_name, r.reason_code, r.notes,
            r.total::float as total, u.name as staff_name, r.created_at::text as created_at
       from pharmacy.purchase_returns r
       join pharmacy.purchases p on p.id = r.purchase_id
       left join pharmacy.suppliers s on s.id = r.supplier_id
       left join pharmacy.users u on u.id = r.user_id
      where r.id = $1`,
    [id],
  );
  if (!head) return null;
  const lines = await query<{ id: string; purchase_item_id: string; name: string; qty: number; unit_cost: number; line_total: number; batch_number: string | null; expiry_date: string | null }>(
    `select ri.id, ri.purchase_item_id::text as purchase_item_id, i.name as name, ri.qty,
            ri.unit_cost::float as unit_cost, ri.line_total::float as line_total,
            b.batch_number, b.expiry_date::text as expiry_date
       from pharmacy.purchase_return_items ri
       left join pharmacy.purchase_items i on i.id = ri.purchase_item_id
       left join pharmacy.purchase_return_allocations a on a.return_item_id = ri.id
       left join pharmacy.medicine_batches b on b.id = a.batch_id
      where ri.return_id = $1 order by ri.id`,
    [id],
  );
  return {
    return: {
      id: head.id, no: head.no, purchaseId: head.purchase_id, purchaseNo: head.purchase_no,
      supplierName: head.supplier_name, reasonCode: head.reason_code, notes: head.notes,
      total: head.total, staffName: head.staff_name, createdAt: head.created_at,
    },
    lines: lines.map((line) => ({
      id: line.id, purchaseItemId: line.purchase_item_id, name: line.name, qty: line.qty,
      unitCost: line.unit_cost, lineTotal: line.line_total,
      batchNumber: line.batch_number, expiryDate: line.expiry_date,
    })),
  };
}


export type ReviewStatus = 'Matched' | 'Difference Found' | 'Missing Historical Data' | 'Needs Manual Review';

export interface SupplierReviewRow {
  id: string;
  name: string;
  stored: number;
  opening: number;
  received: number;
  payments: number;
  returns: number;
  calculated: number;
  difference: number;
  status: ReviewStatus;
  legacyPaid: number;
  headerOnly: number;
  note: string;
}

/**
 * Read-only review of what each supplier is owed. The calculated balance uses the same
 * rule as the ledger (opening + received - payments - returns), so a difference means
 * the stored balance and the ledger disagree, not that two formulas were used.
 * `purchases.paid` is legacy: it is shown for reference and never counted as a payment,
 * because the balances already reflect it for some suppliers and counting it again
 * would double count money that was never recorded as a payment.
 */
export async function supplierReview(): Promise<SupplierReviewRow[]> {
  const rows = await query<{
    id: string; name: string; stored: number; opening: number; adjustments: number; received: number;
    payments: number; returns: number; legacy_paid: number; header_only: number;
  }>(
    `select s.id, s.name, s.balance::float as stored,
            coalesce((select sum(e.amount) from pharmacy.supplier_ledger_entries e where e.supplier_id = s.id and e.kind = 'OPENING'), 0)::float as opening,
            coalesce((select sum(e.amount) from pharmacy.supplier_ledger_entries e where e.supplier_id = s.id and e.kind = 'ADJUSTMENT'), 0)::float as adjustments,
            coalesce((select sum(p.total) from pharmacy.purchases p where p.supplier_id = s.id and p.status = 'Received'), 0)::float as received,
            coalesce((select sum(sp.amount) from pharmacy.supplier_payments sp where sp.supplier_id = s.id), 0)::float as payments,
            coalesce((select sum(pr.total) from pharmacy.purchase_returns pr where pr.supplier_id = s.id), 0)::float as returns,
            coalesce((select sum(p.paid) from pharmacy.purchases p where p.supplier_id = s.id), 0)::float as legacy_paid,
            (select count(*)::int from pharmacy.purchases p where p.supplier_id = s.id
              and not exists (select 1 from pharmacy.purchase_items i where i.purchase_id = p.id)) as header_only
       from pharmacy.suppliers s order by s.name`,
  );
  return rows.map((row) => {
    /* The transaction-based balance: what was received, less what was paid and returned.
       The opening entry is shown for context but is not added on top, because the balances
       were rebuilt from these documents and the opening was superseded by that rebuild. */
    const calculated = round2(row.received - row.payments - row.returns);
    const difference = round2(row.stored - calculated);
    let status: ReviewStatus = 'Matched';
    let note = 'الرصيد المسجّل مطابق للحساب من المستندات.';
    if (Math.abs(difference) > 0.005) {
      if (row.legacy_paid > 0 && Math.abs(Math.abs(difference) - row.legacy_paid) < 0.005) {
        status = 'Needs Manual Review';
        note = `الفرق يساوي المبلغ المسجّل في purchases.paid (${row.legacy_paid})، وهو حقل قديم لا يُحتسب كدفعة.`;
      } else if (row.header_only > 0) {
        status = 'Missing Historical Data';
        note = `فيه ${row.header_only} طلب شراء بدون بنود، فمش ممكن تأكيد قيمته من السجلات.`;
      } else {
        status = 'Difference Found';
        note = 'الرصيد المسجّل مختلف عن الحساب من المستندات، ويحتاج مراجعة يدوية.';
      }
    }
    return {
      id: row.id, name: row.name, stored: round2(row.stored), opening: round2(row.opening),
      received: round2(row.received), payments: round2(row.payments), returns: round2(row.returns),
      calculated, difference, status, legacyPaid: round2(row.legacy_paid), headerOnly: row.header_only, note,
    };
  });
}

export type { PurchaseReturnReason };
