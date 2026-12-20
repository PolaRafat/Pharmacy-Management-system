import { body, fail, json } from '@/lib/http';
import { pool, query } from '@/lib/db';
import { currentCustomer } from '@/lib/session';
import { canCancel, canReschedule } from '@/lib/order-tracking';
import type { OrderItemRow } from '@/lib/types';

interface TrackRow {
  id: string; no: string; status: string; stock_moved: boolean; created_at: string;
  delivery_slot: string | null; total: number; subtotal: number; delivery_fee: number; payment: string;
}

async function load(no: string, customerId: string): Promise<TrackRow | null> {
  const rows = await query<TrackRow>(
    `select id, no, status, stock_moved, created_at::text, delivery_slot::text,
            total::float as total, subtotal::float as subtotal, delivery_fee::float as delivery_fee, payment
       from pharmacy.orders where no = $1 and customer_id = $2`,
    [no, customerId],
  );
  return rows[0] ?? null;
}

export async function GET(_request: Request, { params }: { params: Promise<{ no: string }> }): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);
  const { no } = await params;
  const order = await load(decodeURIComponent(no), customer.id);
  if (!order) return fail('not_found', 404);
  const items = await query<OrderItemRow>(
    'select order_id, product_id, medicine_id, name, price::float as price, qty, line_total::float as line_total from pharmacy.order_items where order_id = $1 order by id',
    [order.id],
  );
  return json({ order: { ...order, items } });
}

interface ActionBody extends Record<string, unknown> { action?: string; slot?: string }

export async function POST(request: Request, { params }: { params: Promise<{ no: string }> }): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);
  const { no } = await params;
  const input = await body<ActionBody>(request);
  const orderNo = decodeURIComponent(no);

  if (input.action === 'cancel') {
    const client = await pool().connect();
    try {
      await client.query('begin');
      const { rows } = await client.query<TrackRow>(
        `select id, no, status, stock_moved, created_at::text, delivery_slot::text,
                total::float as total, subtotal::float as subtotal, delivery_fee::float as delivery_fee, payment
           from pharmacy.orders where no = $1 and customer_id = $2 for update`,
        [orderNo, customer.id],
      );
      const order = rows[0];
      if (!order) { await client.query('rollback'); return fail('not_found', 404); }
      if (!canCancel(order)) { await client.query('rollback'); return fail('cancel_not_allowed', 409); }
      await client.query("update pharmacy.orders set status = 'cancelled', updated_at = now() where id = $1", [order.id]);
      await client.query("insert into pharmacy.activity (kind, text_en, text_ar) values ('order', $1, $2)",
        [`Order ${order.no}: cancelled by the customer`, `الطلب ${order.no}: العميل لغاه`]);
      await client.query('commit');
      return json({ order: { ...order, status: 'cancelled' } });
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  if (input.action === 'reschedule') {
    const slot = typeof input.slot === 'string' ? new Date(input.slot) : null;
    if (!slot || Number.isNaN(slot.getTime())) return fail('bad_slot');
    const client = await pool().connect();
    try {
      await client.query('begin');
      const { rows } = await client.query<TrackRow>(
        `select id, no, status, stock_moved, created_at::text, delivery_slot::text,
                total::float as total, subtotal::float as subtotal, delivery_fee::float as delivery_fee, payment
           from pharmacy.orders where no = $1 and customer_id = $2 for update`,
        [orderNo, customer.id],
      );
      const order = rows[0];
      if (!order) { await client.query('rollback'); return fail('not_found', 404); }
      if (!canReschedule(order)) { await client.query('rollback'); return fail('reschedule_not_allowed', 409); }
      await client.query('update pharmacy.orders set delivery_slot = $2, updated_at = now() where id = $1', [order.id, slot.toISOString()]);
      await client.query("insert into pharmacy.activity (kind, text_en, text_ar) values ('order', $1, $2)",
        [`Order ${order.no}: delivery moved to ${slot.toISOString()}`, `الطلب ${order.no}: العميل غيّر موعد التسليم`]);
      await client.query('commit');
      return json({ order: { ...order, delivery_slot: slot.toISOString() } });
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  return fail('bad_action');
}
