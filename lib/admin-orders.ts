import type { PoolClient } from 'pg';
import { pool, query } from './db';
import { insertBatch } from './inventory';
import { restoreAllocations, sellFefo } from './batches';
import { InventoryError } from './inventory-rules';
import { maskPhone } from './phone';
import { planTransition, shortages, stockNeeds } from './orders';
import type { OrderStatus } from './orders';

export interface QueueOrder {
  id: string;
  no: string;
  customer_name: string | null;
  phone: string | null;
  total: number;
  status: OrderStatus;
  payment: string;
  stock_moved: boolean;
  created_at: string;
  delivery_slot: string | null;
  lines: number;
}

export async function listOrders(status: string = 'all'): Promise<QueueOrder[]> {
  const rows = await query<QueueOrder>(`select o.id, o.no, o.customer_name, o.phone, o.total::float as total, o.status,
      o.payment, o.stock_moved, o.created_at::text,
      to_char(o.delivery_slot at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') as delivery_slot,
      count(i.id)::int as lines
    from pharmacy.orders o left join pharmacy.order_items i on i.order_id = o.id
    where ($1 = 'all' or o.status = $1 or ($1 = 'open' and o.status in ('new','whatsapp','preparing','out')))
    group by o.id order by o.created_at desc limit 100`, [status]);
  return rows.map((row) => ({ ...row, phone: row.phone ? maskPhone(row.phone) : null,
    customer_name: /^(Customer|عميل)\s*[0-9٠-٩]{1,3}$/i.test(row.customer_name ?? '') ? row.customer_name : 'Demo customer' }));
}

type Result = { status: 'ok'; stock: 'moved' | 'restored' | 'unchanged' }
  | { status: 'not_found' | 'invalid_transition' }
  | { status: 'insufficient_stock'; items: ReturnType<typeof shortages> };

/** The batch a medicine's pre-batch stock lives in, created if the medicine has none. */
async function openingBatchId(client: PoolClient, medicineId: string, qty: number): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "select id from pharmacy.medicine_batches where medicine_id = $1 and batch_number = 'OPENING' order by id limit 1",
    [medicineId],
  );
  if (rows[0]) return rows[0].id;
  return insertBatch(client, {
    medicineId,
    batchNumber: 'OPENING',
    expiryDate: null,
    manufactureDate: null,
    initialQuantity: qty,
    unitCost: 0,
    sellingPrice: null,
  });
}

/**
 * Moves an online order through its statuses. Accepting it takes the ordered
 * quantities out of stock by first-expired-first-out; cancelling an accepted order
 * puts exactly those quantities back into the batches they came from. Both changes go
 * through the inventory service, which records a movement per batch and refuses to
 * post the same one twice, and the whole transition runs in one transaction.
 */
export async function updateOrder(id: string, to: OrderStatus, staff: { id: number }): Promise<Result> {
  const client = await pool().connect();
  try {
    await client.query('begin');
    const { rows: [order] } = await client.query<{ no: string; status: OrderStatus; stock_moved: boolean }>(
      'select no, status, stock_moved from pharmacy.orders where id = $1 for update', [id],
    );
    if (!order) { await client.query('rollback'); return { status: 'not_found' }; }
    if (order.status === to) { await client.query('commit'); return { status: 'ok', stock: 'unchanged' }; }
    const plan = planTransition(order.status, to, order.stock_moved);
    if (!plan.allowed) { await client.query('rollback'); return { status: 'invalid_transition' }; }
    if (plan.moveStock) {
      const { rows } = await client.query<{ medicine_id: string | null; qty: number }>(
        'select medicine_id, qty from pharmacy.order_items where order_id = $1', [id],
      );
      const needs = stockNeeds(rows);
      if (needs.length) {
        await sellFefo(client, needs.map((need) => ({ medicineId: need.medicineId, qty: need.qty })), {
          type: 'ONLINE_ORDER_ACCEPTED', reference: { type: 'order', id }, reason: `Order ${order.no} accepted`, userId: staff.id,
        });
      }
    }
    if (plan.restoreStock) {
      /* Restore what was actually taken, into the batches it was taken from. Orders
         accepted before batches existed have no batch on their movements, so those
         quantities go back to the medicine's opening batch. */
      const { rows: accepted } = await client.query<{ medicine_id: string; batch_id: string | null; qty_change: number }>(
        `select medicine_id, batch_id, qty_change from pharmacy.stock_movements
          where movement_type = 'ONLINE_ORDER_ACCEPTED' and reference_type = 'order' and reference_id = $1
          order by id`, [id],
      );
      const allocations: { medicineId: string; batchId: string; qty: number }[] = [];
      for (const row of accepted) {
        const qty = -row.qty_change;
        if (qty <= 0) continue;
        const batchId = row.batch_id ?? await openingBatchId(client, row.medicine_id, qty);
        allocations.push({ medicineId: row.medicine_id, batchId, qty });
      }
      if (!accepted.length) {
        const { rows: items } = await client.query<{ medicine_id: string | null; qty: number }>(
          'select medicine_id, qty from pharmacy.order_items where order_id = $1', [id],
        );
        for (const need of stockNeeds(items)) {
          const batchId = await openingBatchId(client, need.medicineId, need.qty);
          allocations.push({ medicineId: need.medicineId, batchId, qty: need.qty });
        }
      }
      if (allocations.length) {
        await restoreAllocations(client, allocations, {
          type: 'ONLINE_ORDER_CANCELLED', reference: { type: 'order', id }, reason: `Order ${order.no} cancelled`, userId: staff.id,
        });
      }
    }
    await client.query('update pharmacy.orders set status = $2, stock_moved = $3, updated_at = now() where id = $1',
      [id, to, plan.moveStock || (!plan.restoreStock && order.stock_moved)]);
    await client.query("insert into pharmacy.activity (kind, text_en, text_ar) values ('order', $1, $2)",
      [`Order ${order.no}: ${to}`, `الطلب ${order.no}: ${to}`]);
    await client.query('commit');
    return { status: 'ok', stock: plan.moveStock ? 'moved' : plan.restoreStock ? 'restored' : 'unchanged' };
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    if (error instanceof InventoryError && error.code === 'insufficient_stock') {
      return { status: 'insufficient_stock', items: error.shortages };
    }
    throw error;
  } finally {
    client.release();
  }
}
