import { pool, query } from './db';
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
  lines: number;
}

export async function listOrders(status: string = 'all'): Promise<QueueOrder[]> {
  const rows = await query<QueueOrder>(`select o.id, o.no, o.customer_name, o.phone, o.total::float as total, o.status,
      o.payment, o.stock_moved, o.created_at::text, count(i.id)::int as lines
    from pharmacy.orders o left join pharmacy.order_items i on i.order_id = o.id
    where ($1 = 'all' or o.status = $1 or ($1 = 'open' and o.status in ('new','preparing','out')))
    group by o.id order by o.created_at desc limit 100`, [status]);
  return rows.map((row) => ({ ...row, phone: row.phone ? maskPhone(row.phone) : null,
    customer_name: /^(Customer|عميل)\s*[0-9٠-٩]{1,3}$/i.test(row.customer_name ?? '') ? row.customer_name : 'Demo customer' }));
}

type Result = { status: 'ok'; stock: 'moved' | 'restored' | 'unchanged' }
  | { status: 'not_found' | 'invalid_transition' }
  | { status: 'insufficient_stock'; items: ReturnType<typeof shortages> };

export async function updateOrder(id: string, to: OrderStatus): Promise<Result> {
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
    if (plan.moveStock || plan.restoreStock) {
      const { rows } = await client.query<{ medicine_id: string | null; qty: number }>(
        'select medicine_id, qty from pharmacy.order_items where order_id = $1', [id],
      );
      const needs = stockNeeds(rows);
      if (needs.length) {
        const { rows: stock } = await client.query<{ id: string; name: string; qty: number }>(
          'select id, name, qty from pharmacy.medicines where id = any($1) order by id for update', [needs.map((row) => row.medicineId)],
        );
        const missing = plan.moveStock ? shortages(needs, new Map(stock.map((row) => [row.id, row]))) : [];
        if (missing.length) { await client.query('rollback'); return { status: 'insufficient_stock', items: missing }; }
        for (const row of needs) {
          await client.query('update pharmacy.medicines set qty = qty + $2, updated_at = now() where id = $1',
            [row.medicineId, plan.moveStock ? -row.qty : row.qty]);
        }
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
    throw error;
  } finally {
    client.release();
  }
}
