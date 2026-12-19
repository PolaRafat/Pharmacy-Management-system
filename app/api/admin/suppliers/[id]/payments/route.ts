import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { isDate } from '@/lib/inventory-rules';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { listPayments, recordPayment } from '@/lib/suppliers';
import { SUPPLIER_PAYMENT_METHODS } from '@/lib/returns-rules';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'supplier.view')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_supplier', 400);
  const search = new URL(request.url).searchParams;
  const from = search.get('from') ?? undefined;
  const to = search.get('to') ?? undefined;
  if ((from && !isDate(from)) || (to && !isDate(to))) return fail('bad_date', 400);
  const method = search.get('method') ?? undefined;
  if (method && !SUPPLIER_PAYMENT_METHODS.includes(method as (typeof SUPPLIER_PAYMENT_METHODS)[number])) return fail('bad_query', 400);
  return json(await listPayments(id, {
    from, to, method,
    page: Math.max(1, Number(search.get('page') ?? 1) || 1),
    pageSize: Math.max(1, Math.min(100, Number(search.get('pageSize') ?? 50) || 50)),
  }));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'supplier.payment.create')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_supplier', 400);
  const input = await body(request);
  if (typeof input.amount !== 'number' || typeof input.method !== 'string') return fail('bad_fields');
  const purchaseId = typeof input.purchaseId === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(input.purchaseId) ? input.purchaseId : null;
  try {
    const payment = await transaction((client) => recordPayment(client, {
      supplierId: id,
      amount: input.amount as number,
      method: input.method as string,
      reference: typeof input.reference === 'string' ? input.reference : null,
      notes: typeof input.notes === 'string' || input.notes === null ? (input.notes as string | null) : null,
      purchaseId,
      userId: staff.id,
    }));
    return json({ payment }, 201);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
