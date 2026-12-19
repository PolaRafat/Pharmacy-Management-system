import type { PoolClient } from 'pg';
import { query } from './db';
import { receiveLine } from './batches';
import { InventoryError } from './inventory-rules';
import { round2, validateNote } from './returns-rules';
import { postLedgerEntry } from './suppliers';

export interface ReceiptLineInput {
  purchaseItemId: string;
  qty: number;
  batchNumber: string;
  expiryDate: string;
  manufactureDate?: string | null;
  unitCost?: number | null;
}

export interface ReceiveInput {
  purchaseId: string;
  reference?: string | null;
  note?: string | null;
  lines?: ReceiptLineInput[];
  userId: number;
}

export interface ReceiptSummary {
  id: string;
  no: string;
  purchaseId: string;
  status: string;
  total: number;
  lines: { purchaseItemId: string; qty: number; batchId: string | null }[];
}

/**
 * Receives a delivery against a purchase. A purchase can be received in several
 * deliveries: each one is its own receipt, only the delivered quantities enter stock,
 * and a receipt can never take an item past its ordered quantity.
 */
export async function receivePurchase(client: PoolClient, input: ReceiveInput): Promise<ReceiptSummary> {
  const { rows: [purchase] } = await client.query<{ id: string; no: string; supplier_id: string | null; status: string; expected: string | null }>(
    'select id, no, supplier_id, status, expected::text as expected from pharmacy.purchases where id = $1 for update',
    [input.purchaseId],
  );
  if (!purchase) throw new InventoryError('not_found', 'Purchase not found');
  if (!['Pending', 'Partially received'].includes(purchase.status)) {
    throw new InventoryError(purchase.status === 'Received' ? 'conflict' : 'bad_status',
      purchase.status === 'Received' ? 'This purchase is already fully received' : 'This purchase cannot be received');
  }
  const { rows: items } = await client.query<{
    id: string; medicine_id: string | null; name: string; qty: number; cost: number;
    received_quantity: number; batch_number: string | null; expiry_date: string | null; manufacture_date: string | null;
  }>(
    `select id::text as id, medicine_id, name, qty, cost::float as cost, received_quantity,
            batch_number, expiry_date::text as expiry_date, manufacture_date::text as manufacture_date
       from pharmacy.purchase_items where purchase_id = $1 order by id for update`,
    [purchase.id],
  );
  if (!items.length) throw new InventoryError('bad_status', 'This purchase has no lines');
  const byId = new Map(items.map((item) => [item.id, item]));

  /* With no explicit lines, receive everything still outstanding with the batch
     details stored on the purchase. */
  const requested: ReceiptLineInput[] = input.lines?.length
    ? input.lines
    : items
        .filter((item) => item.received_quantity < item.qty)
        .map((item) => ({
          purchaseItemId: item.id,
          qty: item.qty - item.received_quantity,
          batchNumber: item.batch_number ?? '',
          expiryDate: item.expiry_date ?? '',
          manufactureDate: item.manufacture_date,
          unitCost: item.cost,
        }));
  if (!requested.length) throw new InventoryError('conflict', 'Nothing is left to receive on this purchase');

  const reference = input.reference ? validateNote(input.reference) : null;
  const { rows: [seq] } = await client.query<{ n: string }>("select nextval('pharmacy.invoice_no_seq')::text as n");
  const id = `grn${seq?.n ?? '0'}`, no = `GRN-${seq?.n ?? '0'}`;
  try {
    await client.query(
      'insert into pharmacy.purchase_receipts (id, no, purchase_id, reference, user_id, note) values ($1,$2,$3,$4,$5,$6)',
      [id, no, purchase.id, reference, input.userId, validateNote(input.note ?? null)],
    );
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      throw new InventoryError('conflict', 'This delivery is already recorded for this purchase');
    }
    throw error;
  }

  let total = 0;
  const recorded: ReceiptSummary['lines'] = [];
  for (const line of requested) {
    const item = byId.get(String(line.purchaseItemId));
    if (!item) throw new InventoryError('not_found', 'That line is not on this purchase');
    if (!item.medicine_id) throw new InventoryError('bad_status', `${item.name} is not linked to a medicine`);
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw new InventoryError('bad_quantity', 'Received quantity must be a whole number above zero');
    const remaining = item.qty - item.received_quantity;
    if (line.qty > remaining) {
      throw new InventoryError('exceeds', `Only ${remaining} of ${item.name} is still outstanding`, [
        { id: item.id, name: item.name, available: remaining, requested: line.qty },
      ]);
    }
    const unitCost = line.unitCost === null || line.unitCost === undefined ? item.cost : line.unitCost;
    if (typeof unitCost !== 'number' || !Number.isFinite(unitCost) || unitCost < 0 || unitCost > 1_000_000) {
      throw new InventoryError('bad_amount', 'Unit cost must be a number');
    }
    const movements = await receiveLine(client, {
      medicineId: item.medicine_id,
      qty: line.qty,
      batchNumber: line.batchNumber,
      expiryDate: line.expiryDate,
      manufactureDate: line.manufactureDate ?? null,
      unitCost,
      sellingPrice: null,
      supplierId: purchase.supplier_id,
      purchaseId: purchase.id,
    }, { type: 'PURCHASE_RECEIVED', reference: { type: 'purchase_receipt', id }, reason: `Delivery ${no} on ${purchase.no}`, userId: input.userId });
    const batchId = movements[0]?.batchId ?? null;
    const lineTotal = round2(unitCost * line.qty);
    await client.query(
      `insert into pharmacy.purchase_receipt_items (receipt_id, purchase_item_id, qty, batch_id, unit_cost, line_total)
       values ($1,$2,$3,$4,$5,$6)`,
      [id, item.id, line.qty, batchId, unitCost, lineTotal],
    );
    await client.query('update pharmacy.purchase_items set received_quantity = received_quantity + $2 where id = $1', [item.id, line.qty]);
    item.received_quantity += line.qty;
    total = round2(total + lineTotal);
    recorded.push({ purchaseItemId: item.id, qty: line.qty, batchId });
  }

  const complete = items.every((item) => item.received_quantity >= item.qty);
  const status = complete ? 'Received' : 'Partially received';
  await client.query(
    `update pharmacy.purchases
        set status = $2, received_at = coalesce(received_at, now()), received_by = coalesce(received_by, $3)
      where id = $1`,
    [purchase.id, status, input.userId],
  );
  if (purchase.supplier_id && total > 0) {
    await postLedgerEntry(client, {
      supplierId: purchase.supplier_id, kind: 'PURCHASE_RECEIVED', amount: total,
      referenceType: 'purchase_receipt', referenceId: id, note: `Delivery ${no} on ${purchase.no}`, userId: input.userId,
    });
  }
  await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('stock',$1,$2)",
    [`${purchase.no} ${complete ? 'received' : 'partially received'} (${no})`, `${purchase.no} ${complete ? 'تم الاستلام' : 'استلام جزئي'} (${no})`]);
  return { id, no, purchaseId: purchase.id, status, total, lines: recorded };
}

export interface ReceiptRow {
  id: string;
  no: string;
  reference: string | null;
  receivedAt: string;
  staffName: string | null;
  note: string | null;
  total: number;
  lines: { purchaseItemId: string; name: string; qty: number; batchNumber: string | null; expiryDate: string | null; unitCost: number }[];
}

/** The deliveries recorded against one purchase, newest first. */
export async function listReceipts(purchaseId: string): Promise<ReceiptRow[]> {
  const heads = await query<{ id: string; no: string; reference: string | null; received_at: string; staff_name: string | null; note: string | null; total: number }>(
    `select r.id, r.no, r.reference, r.received_at::text as received_at, u.name as staff_name, r.note,
            coalesce(sum(ri.line_total), 0)::float as total
       from pharmacy.purchase_receipts r
       left join pharmacy.users u on u.id = r.user_id
       left join pharmacy.purchase_receipt_items ri on ri.receipt_id = r.id
      where r.purchase_id = $1 group by r.id, u.name order by r.received_at desc, r.id desc`,
    [purchaseId],
  );
  if (!heads.length) return [];
  const lines = await query<{ receipt_id: string; purchase_item_id: string; name: string; qty: number; batch_number: string | null; expiry_date: string | null; unit_cost: number }>(
    `select ri.receipt_id, ri.purchase_item_id::text as purchase_item_id, i.name, ri.qty,
            b.batch_number, b.expiry_date::text as expiry_date, ri.unit_cost::float as unit_cost
       from pharmacy.purchase_receipt_items ri
       join pharmacy.purchase_receipts r on r.id = ri.receipt_id
       join pharmacy.purchase_items i on i.id = ri.purchase_item_id
       left join pharmacy.medicine_batches b on b.id = ri.batch_id
      where r.purchase_id = $1 order by ri.id`,
    [purchaseId],
  );
  return heads.map((head) => ({
    id: head.id, no: head.no, reference: head.reference, receivedAt: head.received_at,
    staffName: head.staff_name, note: head.note, total: head.total,
    lines: lines.filter((line) => line.receipt_id === head.id).map((line) => ({
      purchaseItemId: line.purchase_item_id, name: line.name, qty: line.qty,
      batchNumber: line.batch_number, expiryDate: line.expiry_date, unitCost: line.unit_cost,
    })),
  }));
}
