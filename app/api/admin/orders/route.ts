import { listOrders, updateOrder } from '@/lib/admin-orders';
import { body, fail, json } from '@/lib/http';
import { ORDER_STATUSES } from '@/lib/orders';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

export async function GET(request: Request): Promise<Response> {
  if (!await currentStaff()) return fail('unauthorized', 401);
  const status = new URL(request.url).searchParams.get('status') ?? 'all';
  return json({ orders: await listOrders(status) });
}

export async function PATCH(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'sale.create')) return fail('forbidden', 403);
  const id = new URL(request.url).searchParams.get('id');
  const input = await body(request);
  const status = ORDER_STATUSES.find((value) => value === input.status);
  if (!id || !status) return fail('bad_order');
  const result = await updateOrder(id, status, staff);
  if (result.status === 'ok') return json(result);
  if (result.status === 'not_found') return fail(result.status, 404);
  return fail(result.status, 409, result.status === 'insufficient_stock' ? { items: result.items } : {});
}
