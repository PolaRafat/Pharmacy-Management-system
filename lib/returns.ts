import type { PoolClient } from 'pg';
import { query } from './db';
import { applyMovements, insertBatch } from './inventory';
import { InventoryError, todayInCairo } from './inventory-rules';
import {
  SALES_RETURN_REASONS,
  allocateReturn,
  invoiceState,
  lineReturnValue,
  outstandingBalance,
  refundableAmount,
  round2,
  validateAmount,
  validateDisposition,
  validateNote,
  validateReasonCode,
  type Disposition,
  type InvoiceState,
} from './returns-rules';

export interface InvoiceRow {
  id: string;
  no: string;
  customer_id: string | null;
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  payment: string;
  status: string;
}

export interface InvoiceItemRow {
  id: string;
  medicine_id: string | null;
  name: string;
  qty: number;
  price: number;
  line_total: number;
}

export interface InvoiceFinance {
  invoice: InvoiceRow;
  paid: number;
  returned: number;
  refunded: number;
  pendingRefunds: number;
  outstanding: number;
  refundable: number;
  state: InvoiceState;
}

/** What the customer actually handed over for this invoice. */
export function paidAmount(invoice: Pick<InvoiceRow, 'total' | 'payment' | 'status'>): number {
  /* A credit sale that is still Unpaid brought no money in; anything else was settled
     at the counter, including the legacy rows marked Paid and the one Refunded. */
  return invoice.status === 'Unpaid' ? 0 : round2(invoice.total);
}

export async function lockInvoice(client: PoolClient, invoiceId: string): Promise<InvoiceRow> {
  const { rows } = await client.query<InvoiceRow>(
    `select id, no, customer_id, subtotal::float as subtotal, discount::float as discount,
            vat::float as vat, total::float as total, payment, status
       from pharmacy.invoices where id = $1 for update`,
    [invoiceId],
  );
  const invoice = rows[0];
  if (!invoice) throw new InventoryError('not_found', 'Invoice not found');
  return invoice;
}

export async function invoiceFinance(client: PoolClient, invoice: InvoiceRow): Promise<InvoiceFinance> {
  const { rows: [returned] } = await client.query<{ returned: number }>(
    `select coalesce(sum(i.line_total), 0)::float as returned
       from pharmacy.sales_return_items i join pharmacy.sales_returns r on r.id = i.return_id
      where r.invoice_id = $1`,
    [invoice.id],
  );
  const { rows: [refunds] } = await client.query<{ completed: number; pending: number }>(
    `select coalesce(sum(amount) filter (where status = 'Completed'), 0)::float as completed,
            coalesce(sum(amount) filter (where status = 'Pending'), 0)::float as pending
       from pharmacy.refunds where invoice_id = $1`,
    [invoice.id],
  );
  const paid = paidAmount(invoice);
  const returnedTotal = round2(returned?.returned ?? 0);
  const refunded = round2(refunds?.completed ?? 0);
  const pendingRefunds = round2(refunds?.pending ?? 0);
  return {
    invoice,
    paid,
    returned: returnedTotal,
    refunded,
    pendingRefunds,
    outstanding: outstandingBalance({ total: invoice.total, paid, returned: returnedTotal }),
    refundable: refundableAmount({ returned: returnedTotal, refunded, pending: pendingRefunds, paid }),
    state: invoiceState({ total: invoice.total, paid, returned: returnedTotal }),
  };
}

export interface ReturnLineInput {
  invoiceItemId: string;
  qty: number;
  disposition?: Disposition;
  reasonCode?: string;
  note?: string | null;
  allocations?: { batchId: string; qty: number; disposition?: Disposition }[];
}

export interface CreateReturnInput {
  invoiceId: string;
  reasonCode: string;
  notes?: string | null;
  lines: ReturnLineInput[];
  userId: number;
}

export interface ReturnResult {
  id: string;
  no: string;
  total: number;
  allocations: { batchId: string | null; qty: number; disposition: Disposition }[];
}

async function nextNumber(client: PoolClient, prefix: string): Promise<{ id: string; no: string }> {
  const { rows: [seq] } = await client.query<{ n: string }>("select nextval('pharmacy.invoice_no_seq')::text as n");
  if (!seq) throw new Error('Cannot number document');
  return { id: `${prefix.toLowerCase()}${seq.n}`, no: `${prefix}-${seq.n}` };
}

/** The batch a medicine's pre-batch stock lives in, created if it has none. */
async function openingBatchId(client: PoolClient, medicineId: string, qty: number): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "select id from pharmacy.medicine_batches where medicine_id = $1 and batch_number = 'OPENING' order by id limit 1",
    [medicineId],
  );
  if (rows[0]) return rows[0].id;
  return insertBatch(client, {
    medicineId, batchNumber: 'OPENING', expiryDate: null, manufactureDate: null,
    initialQuantity: qty, unitCost: 0, sellingPrice: null,
  });
}

/**
 * Records a sales return: validates what is still returnable, values it at its share
 * of the invoice total, ties every unit to the batch the sale took it from, and puts
 * only the resellable units back into that batch.
 */
export async function createReturn(client: PoolClient, input: CreateReturnInput): Promise<ReturnResult> {
  const reasonCode = validateReasonCode(input.reasonCode, SALES_RETURN_REASONS);
  const notes = validateNote(input.notes);
  if (!Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 100) {
    throw new InventoryError('bad_quantity', 'Choose at least one line to return');
  }
  const invoice = await lockInvoice(client, input.invoiceId);
  const finance = await invoiceFinance(client, invoice);
  const { rows: items } = await client.query<InvoiceItemRow>(
    `select id::text as id, medicine_id, name, qty, price::float as price, line_total::float as line_total
       from pharmacy.invoice_items where invoice_id = $1 order by id`,
    [invoice.id],
  );
  const byId = new Map(items.map((item) => [item.id, item]));
  const { rows: returnedPerItem } = await client.query<{ invoice_item_id: string; qty: number }>(
    `select i.invoice_item_id::text as invoice_item_id, sum(i.qty)::int as qty
       from pharmacy.sales_return_items i join pharmacy.sales_returns r on r.id = i.return_id
      where r.invoice_id = $1 group by i.invoice_item_id`,
    [invoice.id],
  );
  const returnedMap = new Map(returnedPerItem.map((row) => [row.invoice_item_id, row.qty]));

  const { id, no } = await nextNumber(client, 'RET');
  await client.query(
    'insert into pharmacy.sales_returns (id, no, invoice_id, customer_id, reason_code, notes, user_id) values ($1,$2,$3,$4,$5,$6,$7)',
    [id, no, invoice.id, invoice.customer_id, reasonCode, notes, input.userId],
  );

  const allocationsOut: ReturnResult['allocations'] = [];
  let returnTotal = 0;
  for (const line of input.lines) {
    const item = byId.get(String(line.invoiceItemId));
    if (!item) throw new InventoryError('not_found', 'That line is not on this invoice');
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw new InventoryError('bad_quantity', 'Returned quantity must be a whole number above zero');
    const already = returnedMap.get(item.id) ?? 0;
    const remaining = item.qty - already;
    if (line.qty > remaining) {
      throw new InventoryError('exceeds', `Only ${remaining} of ${item.name} can still be returned`, [
        { id: item.id, name: item.name, available: remaining, requested: line.qty },
      ]);
    }
    const value = lineReturnValue(item.line_total, line.qty, item.qty, invoice.subtotal, invoice.total);
    const lineReason = line.reasonCode ? validateReasonCode(line.reasonCode, SALES_RETURN_REASONS) : reasonCode;
    const itemDisposition = line.disposition ? validateDisposition(line.disposition) : 'resellable';

    const { rows: [returnItem] } = await client.query<{ id: string }>(
      `insert into pharmacy.sales_return_items (return_id, invoice_item_id, medicine_id, qty, unit_price, line_total, reason_code, note)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id::text as id`,
      [id, item.id, item.medicine_id, line.qty, round2(value / line.qty), value, lineReason, validateNote(line.note ?? null)],
    );
    if (!returnItem) throw new Error('Cannot record the return line');

    /* Which batches did this line actually come from? */
    let planned: { batchId: string | null; qty: number; disposition: Disposition }[];
    if (item.medicine_id) {
      /* In the same order the sale consumed them: earliest expiry first, so a return
         unwinds the newest units the customer took last. */
      const { rows: sold } = await client.query<{ batch_id: string; qty: number }>(
        `select m.batch_id, sum(-m.qty_change)::int as qty
           from pharmacy.stock_movements m
           left join pharmacy.medicine_batches b on b.id = m.batch_id
          where m.movement_type = 'POS_SALE' and m.reference_type = 'invoice' and m.reference_id = $1
            and m.medicine_id = $2 and m.batch_id is not null
          group by m.batch_id, b.expiry_date
          order by b.expiry_date nulls last, m.batch_id`,
        [invoice.id, item.medicine_id],
      );
      const { rows: takenBack } = await client.query<{ batch_id: string; qty: number }>(
        `select a.batch_id, sum(a.qty)::int as qty
           from pharmacy.sales_return_allocations a join pharmacy.sales_return_items i on i.id = a.return_item_id
          where i.invoice_item_id = $1 and a.batch_id is not null group by a.batch_id`,
        [item.id],
      );
      const takenMap = new Map(takenBack.map((row) => [row.batch_id, row.qty]));
      const remainingBatches = sold.map((row) => ({ batchId: row.batch_id, remaining: row.qty - (takenMap.get(row.batch_id) ?? 0) }));
      if (line.allocations?.length) {
        planned = line.allocations.map((allocation) => ({
          batchId: allocation.batchId,
          qty: allocation.qty,
          disposition: allocation.disposition ? validateDisposition(allocation.disposition) : itemDisposition,
        }));
        const sum = planned.reduce((total, allocation) => total + allocation.qty, 0);
        if (sum !== line.qty) throw new InventoryError('bad_quantity', 'The batch allocation must add up to the returned quantity');
        for (const allocation of planned) {
          const left = remainingBatches.find((batch) => batch.batchId === allocation.batchId);
          if (!left || allocation.qty > left.remaining) {
            throw new InventoryError('exceeds', 'A batch allocation is more than this invoice sold from that batch');
          }
        }
      } else {
        planned = allocateReturn(remainingBatches, line.qty).map((allocation) => ({ ...allocation, disposition: itemDisposition }));
      }
      if (!planned.length) {
        /* Sold before batches existed: the goods go back to the opening batch. */
        planned = [{ batchId: await openingBatchId(client, item.medicine_id, line.qty), qty: line.qty, disposition: itemDisposition }];
      }
    } else {
      planned = [{ batchId: null, qty: line.qty, disposition: itemDisposition }];
    }

    for (const allocation of planned) {
      let disposition = allocation.disposition;
      if (allocation.batchId) {
        const { rows: [batch] } = await client.query<{ id: string; expiry_date: string | null; status: string }>(
          'select id, expiry_date::text as expiry_date, status from pharmacy.medicine_batches where id = $1 for update',
          [allocation.batchId],
        );
        if (!batch) throw new InventoryError('not_found', 'Batch not found');
        /* A batch that has expired, or that was withdrawn, can never go back on sale. */
        if (disposition === 'resellable' && (batch.status === 'Withdrawn' || (batch.expiry_date !== null && batch.expiry_date < todayInCairo()))) {
          disposition = 'expired';
        }
      }
      await client.query(
        'insert into pharmacy.sales_return_allocations (return_item_id, batch_id, qty, disposition) values ($1,$2,$3,$4)',
        [returnItem.id, allocation.batchId, allocation.qty, disposition],
      );
      allocationsOut.push({ batchId: allocation.batchId, qty: allocation.qty, disposition });
    }
    returnTotal = round2(returnTotal + value);
  }

  const newReturned = round2(finance.returned + returnTotal);
  if (newReturned > round2(invoice.total) + 0.005) {
    throw new InventoryError('exceeds', 'The return is worth more than what is left of the invoice');
  }

  /* Only the resellable units go back on the shelf, each into the batch it came from,
     one movement per batch in the same transaction as the return. */
  const { rows: restock } = await client.query<{ batch_id: string; medicine_id: string; qty: number }>(
    `select a.batch_id, i.medicine_id, a.qty::int as qty
       from pharmacy.sales_return_allocations a join pharmacy.sales_return_items i on i.id = a.return_item_id
      where i.return_id = $1 and a.disposition = 'resellable' and a.batch_id is not null order by a.id`,
    [id],
  );
  if (restock.length) {
    await applyMovements(client, restock.map((line) => ({ medicineId: line.medicine_id, batchId: line.batch_id, qtyChange: line.qty })), {
      type: 'CUSTOMER_RETURN', reference: { type: 'return', id }, reason: `Return ${no}`, userId: input.userId,
    });
  }

  return { id, no, total: returnTotal, allocations: allocationsOut };
}

export interface ReturnSummary {
  id: string;
  no: string;
  invoiceId: string;
  invoiceNo: string;
  customerName: string | null;
  reasonCode: string;
  notes: string | null;
  total: number;
  staffName: string | null;
  createdAt: string;
  refunded: number;
  pendingRefunds: number;
  items: number;
}

export interface ReturnFilters {
  search?: string;
  invoiceId?: string;
  from?: string;
  to?: string;
  refund?: 'pending' | 'completed' | 'none';
  page: number;
  pageSize: number;
}

export async function listReturns(filters: ReturnFilters): Promise<{ returns: ReturnSummary[]; total: number; pages: number }> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (filters.invoiceId) {
    args.push(filters.invoiceId);
    where.push(`r.invoice_id = $${args.length}`);
  }
  if (filters.search) {
    args.push(`%${filters.search}%`);
    where.push(`(i.no ilike $${args.length} or c.name ilike $${args.length})`);
  }
  if (filters.from) {
    args.push(filters.from);
    where.push(`r.created_at >= $${args.length}::date`);
  }
  if (filters.to) {
    args.push(filters.to);
    where.push(`r.created_at < ($${args.length}::date + 1)`);
  }
  if (filters.refund === 'pending') where.push('coalesce(f.pending, 0) > 0');
  if (filters.refund === 'completed') where.push('coalesce(f.pending, 0) = 0 and coalesce(f.refunded, 0) > 0');
  if (filters.refund === 'none') where.push('coalesce(f.pending, 0) = 0 and coalesce(f.refunded, 0) = 0');
  const clause = where.length ? `where ${where.join(' and ')}` : '';
  const offset = (filters.page - 1) * filters.pageSize;
  const base = `from pharmacy.sales_returns r
      join pharmacy.invoices i on i.id = r.invoice_id
      left join pharmacy.customers c on c.id = r.customer_id
      left join pharmacy.users u on u.id = r.user_id
      left join (select return_id, sum(line_total)::float as total, count(*)::int as items from pharmacy.sales_return_items group by return_id) t on t.return_id = r.id
      left join (select return_id, coalesce(sum(amount) filter (where status = 'Completed'), 0)::float as refunded,
                        coalesce(sum(amount) filter (where status = 'Pending'), 0)::float as pending
                   from pharmacy.refunds group by return_id) f on f.return_id = r.id`;
  const [counted, rows] = await Promise.all([
    query<{ n: number }>(`select count(*)::int as n ${base} ${clause}`, args),
    query<ReturnSummary & { invoice_id: string; invoice_no: string; customer_name: string | null; reason_code: string; staff_name: string | null; created_at: string; refunded: number | null; pending: number | null; total: number | null; items: number | null }>(
      `select r.id, r.no, r.invoice_id, i.no as invoice_no, c.name as customer_name, r.reason_code, r.notes,
              coalesce(t.total, 0) as total, u.name as staff_name, r.created_at::text as created_at,
              coalesce(f.refunded, 0) as refunded, coalesce(f.pending, 0) as pending, coalesce(t.items, 0) as items
       ${base} ${clause} order by r.created_at desc, r.id desc limit $${args.length + 1} offset $${args.length + 2}`,
      [...args, filters.pageSize, offset],
    ),
  ]);
  const total = counted[0]?.n ?? 0;
  return {
    returns: rows.map((row) => ({
      id: row.id, no: row.no, invoiceId: row.invoice_id, invoiceNo: row.invoice_no,
      customerName: row.customer_name, reasonCode: row.reason_code, notes: row.notes,
      total: row.total ?? 0, staffName: row.staff_name, createdAt: row.created_at,
      refunded: row.refunded ?? 0, pendingRefunds: row.pending ?? 0, items: row.items ?? 0,
    })),
    total,
    pages: Math.max(1, Math.ceil(total / filters.pageSize)),
  };
}

export interface ReturnDetail {
  return: ReturnSummary;
  lines: {
    id: string; invoiceItemId: string; name: string; medicineId: string | null;
    qty: number; unitPrice: number; lineTotal: number; reasonCode: string; note: string | null;
    allocations: { id: string; batchId: string | null; batchNumber: string | null; qty: number; disposition: string; quarantineDecision: string | null }[];
  }[];
  refunds: RefundRow[];
}

export interface RefundRow {
  id: string; no: string; returnId: string; invoiceId: string; returnNo: string; invoiceNo: string; amount: number; method: string;
  status: string; reference: string | null; note: string | null; createdAt: string;
  createdByName: string | null; completedAt: string | null; completedByName: string | null;
}

export async function getReturn(id: string): Promise<ReturnDetail | null> {
  const [head] = await query<{ id: string; no: string; invoice_id: string; invoice_no: string; customer_name: string | null; reason_code: string; notes: string | null; created_at: string; staff_name: string | null }>(
    `select r.id, r.no, r.invoice_id, i.no as invoice_no, c.name as customer_name, r.reason_code, r.notes,
            r.created_at::text as created_at, u.name as staff_name
       from pharmacy.sales_returns r join pharmacy.invoices i on i.id = r.invoice_id
       left join pharmacy.customers c on c.id = r.customer_id left join pharmacy.users u on u.id = r.user_id
      where r.id = $1`,
    [id],
  );
  if (!head) return null;
  const lines = await query<{ id: string; invoice_item_id: string; name: string; medicine_id: string | null; qty: number; unit_price: number; line_total: number; reason_code: string; note: string | null }>(
    `select i.id::text as id, i.invoice_item_id::text as invoice_item_id, n.name, i.medicine_id, i.qty,
            i.unit_price::float as unit_price, i.line_total::float as line_total, i.reason_code, i.note
       from pharmacy.sales_return_items i left join pharmacy.invoice_items n on n.id = i.invoice_item_id
      where i.return_id = $1 order by i.id`,
    [id],
  );
  const allocations = await query<{ id: string; return_item_id: string; batch_id: string | null; batch_number: string | null; qty: number; disposition: string; quarantine_decision: string | null }>(
    `select a.id::text as id, a.return_item_id::text as return_item_id, a.batch_id, b.batch_number, a.qty,
            a.disposition, a.quarantine_decision
       from pharmacy.sales_return_allocations a left join pharmacy.medicine_batches b on b.id = a.batch_id
      where a.return_item_id in (select id from pharmacy.sales_return_items where return_id = $1) order by a.id`,
    [id],
  );
  const refunds = await listRefunds({ returnId: id, page: 1, pageSize: 50 });
  return {
    return: {
      id: head.id, no: head.no, invoiceId: head.invoice_id, invoiceNo: head.invoice_no,
      customerName: head.customer_name, reasonCode: head.reason_code, notes: head.notes,
      total: round2(lines.reduce((sum, line) => sum + line.line_total, 0)), staffName: head.staff_name,
      createdAt: head.created_at, refunded: round2(refunds.refunds.filter((row) => row.status === 'Completed').reduce((sum, row) => sum + row.amount, 0)),
      pendingRefunds: round2(refunds.refunds.filter((row) => row.status === 'Pending').reduce((sum, row) => sum + row.amount, 0)),
      items: lines.length,
    },
    lines: lines.map((line) => ({
      id: line.id, invoiceItemId: line.invoice_item_id, name: line.name ?? '', medicineId: line.medicine_id,
      qty: line.qty, unitPrice: line.unit_price, lineTotal: line.line_total, reasonCode: line.reason_code, note: line.note,
      allocations: allocations.filter((allocation) => allocation.return_item_id === line.id).map((allocation) => ({
        id: allocation.id, batchId: allocation.batch_id, batchNumber: allocation.batch_number,
        qty: allocation.qty, disposition: allocation.disposition, quarantineDecision: allocation.quarantine_decision,
      })),
    })),
    refunds: refunds.refunds,
  };
}

export async function listRefunds(filters: { status?: string; returnId?: string; invoiceId?: string; page: number; pageSize: number }): Promise<{ refunds: RefundRow[]; total: number; pages: number }> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (filters.status) {
    args.push(filters.status);
    where.push(`f.status = $${args.length}`);
  }
  if (filters.returnId) {
    args.push(filters.returnId);
    where.push(`f.return_id = $${args.length}`);
  }
  if (filters.invoiceId) {
    args.push(filters.invoiceId);
    where.push(`f.invoice_id = $${args.length}`);
  }
  const clause = where.length ? `where ${where.join(' and ')}` : '';
  const offset = (filters.page - 1) * filters.pageSize;
  const [counted, rows] = await Promise.all([
    query<{ n: number }>(`select count(*)::int as n from pharmacy.refunds f ${clause}`, args),
    query<Omit<RefundRow, 'returnNo' | 'invoiceNo'> & { return_no: string; invoice_no: string; return_id: string; invoice_id: string; created_at: string; created_by_name: string | null; completed_at: string | null; completed_by_name: string | null }>(
      `select f.id, f.no, f.return_id, f.invoice_id, r.no as return_no, i.no as invoice_no,
              f.amount::float as amount, f.method, f.status, f.reference, f.note,
              f.created_at::text as created_at, u.name as created_by_name,
              f.completed_at::text as completed_at, cu.name as completed_by_name
         from pharmacy.refunds f
         join pharmacy.sales_returns r on r.id = f.return_id
         join pharmacy.invoices i on i.id = f.invoice_id
         left join pharmacy.users u on u.id = f.created_by
         left join pharmacy.users cu on cu.id = f.completed_by
         ${clause} order by f.created_at desc, f.id desc limit $${args.length + 1} offset $${args.length + 2}`,
      [...args, filters.pageSize, offset],
    ),
  ]);
  const total = counted[0]?.n ?? 0;
  return {
    refunds: rows.map((row) => ({
      id: row.id, no: row.no, returnId: row.return_id, invoiceId: row.invoice_id,
      returnNo: row.return_no, invoiceNo: row.invoice_no, amount: row.amount,
      method: row.method, status: row.status, reference: row.reference, note: row.note,
      createdAt: row.created_at, createdByName: row.created_by_name,
      completedAt: row.completed_at, completedByName: row.completed_by_name,
    })),
    total,
    pages: Math.max(1, Math.ceil(total / filters.pageSize)),
  };
}

export interface CreateRefundInput {
  returnId: string;
  amount: number;
  method: string;
  reference?: string | null;
  note?: string | null;
  userId: number;
}

/**
 * Records a refund as a separate financial record. It is created Pending and only
 * becomes Completed when an employee confirms the money actually went back; the
 * amount can never exceed what was received for the invoice.
 */
export async function createRefund(client: PoolClient, input: CreateRefundInput): Promise<{ id: string; no: string; amount: number; status: string }> {
  const amount = validateAmount(input.amount);
  if (!['Cash', 'Card', 'Wallet'].includes(input.method)) throw new InventoryError('bad_reason', 'Choose a refund method');
  const note = validateNote(input.note ?? null);
  const reference = input.reference ? validateNote(input.reference) : null;
  const { rows: [head] } = await client.query<{ id: string; no: string; invoice_id: string }>(
    'select id, no, invoice_id from pharmacy.sales_returns where id = $1', [input.returnId],
  );
  if (!head) throw new InventoryError('not_found', 'Return not found');
  const invoice = await lockInvoice(client, head.invoice_id);
  const finance = await invoiceFinance(client, invoice);
  const { rows: [returned] } = await client.query<{ total: number }>(
    'select coalesce(sum(line_total), 0)::float as total from pharmacy.sales_return_items where return_id = $1', [head.id],
  );
  const { rows: [own] } = await client.query<{ completed: number; pending: number }>(
    `select coalesce(sum(amount) filter (where status = 'Completed'), 0)::float as completed,
            coalesce(sum(amount) filter (where status = 'Pending'), 0)::float as pending
       from pharmacy.refunds where return_id = $1`, [head.id],
  );
  const returnTotal = round2(returned?.total ?? 0);
  const ownCommitted = round2((own?.completed ?? 0) + (own?.pending ?? 0));
  const leftForReturn = round2(returnTotal - ownCommitted);
  const leftForInvoice = finance.refundable;
  const capacity = round2(Math.min(leftForReturn, leftForInvoice));
  if (capacity <= 0) throw new InventoryError('nothing_refundable', 'Nothing left to refund on this return');
  if (amount > capacity) {
    throw new InventoryError('exceeds', `At most ${capacity} can be refunded on this return`, [
      { id: head.id, name: head.no, available: capacity, requested: amount },
    ]);
  }
  const { id, no } = await nextNumber(client, 'RF');
  await client.query(
    `insert into pharmacy.refunds (id, no, return_id, invoice_id, amount, method, status, reference, note, created_by)
     values ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9)`,
    [id, no, head.id, head.invoice_id, amount, input.method, reference, note, input.userId],
  );
  return { id, no, amount, status: 'Pending' };
}

export async function completeRefund(client: PoolClient, id: string, userId: number, note?: string | null): Promise<{ id: string; status: string }> {
  const { rows: [refund] } = await client.query<{ id: string; status: string }>('select id, status from pharmacy.refunds where id = $1 for update', [id]);
  if (!refund) throw new InventoryError('not_found', 'Refund not found');
  if (refund.status !== 'Pending') throw new InventoryError('bad_status', 'Only a pending refund can be completed');
  await client.query(
    "update pharmacy.refunds set status = 'Completed', completed_by = $2, completed_at = now(), note = coalesce($3, note) where id = $1",
    [id, userId, validateNote(note ?? null)],
  );
  return { id, status: 'Completed' };
}

export async function closeRefund(client: PoolClient, id: string, userId: number, status: 'Cancelled' | 'Failed'): Promise<{ id: string; status: string }> {
  const { rows: [refund] } = await client.query<{ id: string; status: string }>('select id, status from pharmacy.refunds where id = $1 for update', [id]);
  if (!refund) throw new InventoryError('not_found', 'Refund not found');
  if (refund.status !== 'Pending') throw new InventoryError('bad_status', 'Only a pending refund can be cancelled or failed');
  await client.query(
    'update pharmacy.refunds set status = $2, cancelled_by = $3, cancelled_at = now() where id = $1',
    [id, status, userId],
  );
  return { id, status };
}

/** Decides what happens to a quarantined returned quantity. */
export async function decideQuarantine(client: PoolClient, allocationId: string, decision: 'restocked' | 'destroyed', userId: number): Promise<{ id: string; decision: string }> {
  const { rows: [allocation] } = await client.query<{ id: string; batch_id: string | null; qty: number; disposition: string; quarantine_decision: string | null; return_item_id: string; medicine_id: string | null; return_id: string; no: string }>(
    `select a.id::text as id, a.batch_id, a.qty, a.disposition, a.quarantine_decision,
            a.return_item_id::text as return_item_id, i.medicine_id, i.return_id, r.no
       from pharmacy.sales_return_allocations a
       join pharmacy.sales_return_items i on i.id = a.return_item_id
       join pharmacy.sales_returns r on r.id = i.return_id
      where a.id = $1 for update of a`,
    [allocationId],
  );
  if (!allocation) throw new InventoryError('not_found', 'Return allocation not found');
  if (allocation.disposition !== 'quarantined') throw new InventoryError('bad_status', 'Only a quarantined quantity can be decided');
  if (allocation.quarantine_decision) throw new InventoryError('conflict', 'This quantity has already been decided');
  if (decision === 'restocked') {
    if (!allocation.batch_id || !allocation.medicine_id) throw new InventoryError('bad_status', 'This return has no batch to restore');
    await applyMovements(client, [{ medicineId: allocation.medicine_id, batchId: allocation.batch_id, qtyChange: allocation.qty }], {
      type: 'CUSTOMER_RETURN', reference: { type: 'return_quarantine', id: allocation.id }, reason: `Quarantine released on ${allocation.no}`, userId,
    });
  }
  await client.query('update pharmacy.sales_return_allocations set quarantine_decision = $2, decided_by = $3, decided_at = now() where id = $1',
    [allocation.id, decision, userId]);
  return { id: allocation.id, decision };
}

export interface ReturnableInvoice {
  id: string;
  no: string;
  createdAt: string;
  customerName: string | null;
  payment: string;
  status: string;
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  paid: number;
  returned: number;
  refunded: number;
  pendingRefunds: number;
  outstanding: number;
  refundable: number;
  state: InvoiceState;
  items: {
    id: string;
    name: string;
    medicineId: string | null;
    qty: number;
    price: number;
    lineTotal: number;
    returnedQty: number;
    returnableQty: number;
    allocations: { batchId: string; batchNumber: string; expiryDate: string | null; sold: number; remaining: number }[];
  }[];
}

/**
 * Everything the returns screen needs about one invoice: what was sold, what already
 * came back, which batches the sale took it from, and what can still be refunded.
 */
export async function invoiceForReturn(key: string): Promise<ReturnableInvoice | null> {
  const [invoice] = await query<{
    id: string; no: string; created_at: string; customer_name: string | null; payment: string; status: string;
    subtotal: number; discount: number; vat: number; total: number;
  }>(
    `select i.id, i.no, i.created_at::text as created_at, c.name as customer_name, i.payment, i.status,
            i.subtotal::float as subtotal, i.discount::float as discount, i.vat::float as vat, i.total::float as total
       from pharmacy.invoices i left join pharmacy.customers c on c.id = i.customer_id
      where i.id = $1 or upper(i.no) = upper($1) order by i.created_at desc limit 1`,
    [key],
  );
  if (!invoice) return null;
  const items = await query<{
    id: string; name: string; medicine_id: string | null; qty: number; price: number; line_total: number; returned: number;
  }>(
    `select it.id::text as id, it.name, it.medicine_id, it.qty, it.price::float as price, it.line_total::float as line_total,
            coalesce((select sum(r.qty) from pharmacy.sales_return_items r where r.invoice_item_id = it.id), 0)::int as returned
       from pharmacy.invoice_items it where it.invoice_id = $1 order by it.id`,
    [invoice.id],
  );
  const batches = await query<{ medicine_id: string; batch_id: string; batch_number: string; expiry_date: string | null; sold: number; remaining: number }>(
    `select m.medicine_id, m.batch_id, coalesce(b.batch_number, 'OPENING') as batch_number,
            b.expiry_date::text as expiry_date, -sum(m.qty_change)::int as sold, coalesce(b.available_quantity, 0)::int as remaining
       from pharmacy.stock_movements m
       left join pharmacy.medicine_batches b on b.id = m.batch_id
      where m.reference_type = 'invoice' and m.reference_id = $1 and m.batch_id is not null
      group by m.medicine_id, m.batch_id, b.batch_number, b.expiry_date, b.available_quantity
      having -sum(m.qty_change) > 0
      order by m.medicine_id, b.expiry_date nulls last, m.batch_id`,
    [invoice.id],
  );
  const paid = paidAmount(invoice);
  const totals = await invoiceTotals(invoice.id);
  const state = invoiceState({ total: invoice.total, paid, returned: totals.returned });
  return {
    id: invoice.id, no: invoice.no, createdAt: invoice.created_at, customerName: invoice.customer_name,
    payment: invoice.payment, status: invoice.status, subtotal: invoice.subtotal, discount: invoice.discount,
    vat: invoice.vat, total: invoice.total, paid, returned: totals.returned,
    refunded: totals.refunded, pendingRefunds: totals.pending,
    outstanding: outstandingBalance({ total: invoice.total, paid, returned: totals.returned }),
    refundable: refundableAmount({ returned: totals.returned, refunded: totals.refunded, pending: totals.pending, paid }),
    state,
    items: items.map((item) => ({
      id: item.id, name: item.name, medicineId: item.medicine_id, qty: item.qty, price: item.price,
      lineTotal: item.line_total, returnedQty: item.returned,
      returnableQty: Math.max(0, item.qty - item.returned),
      allocations: batches.filter((batch) => batch.medicine_id === item.medicine_id).map((batch) => ({
        batchId: batch.batch_id, batchNumber: batch.batch_number, expiryDate: batch.expiry_date,
        sold: batch.sold, remaining: batch.remaining,
      })),
    })),
  };
}

/** The return, refund and pending totals recorded against one invoice. */
async function invoiceTotals(invoiceId: string): Promise<{ returned: number; refunded: number; pending: number }> {
  const [row] = await query<{ returned: number; refunded: number; pending: number }>(
    `select coalesce((select sum(i.line_total) from pharmacy.sales_return_items i
                        join pharmacy.sales_returns r on r.id = i.return_id where r.invoice_id = $1), 0)::float as returned,
            coalesce((select sum(amount) from pharmacy.refunds where invoice_id = $1 and status = 'Completed'), 0)::float as refunded,
            coalesce((select sum(amount) from pharmacy.refunds where invoice_id = $1 and status = 'Pending'), 0)::float as pending`,
    [invoiceId],
  );
  return row ?? { returned: 0, refunded: 0, pending: 0 };
}
