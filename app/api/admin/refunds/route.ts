import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { isDate } from '@/lib/inventory-rules';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { createRefund, listRefunds } from '@/lib/returns';
import { REFUND_STATUSES } from '@/lib/returns-rules';

function identifier(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value) ? value : null;
}

export async function GET(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'refund.view')) return fail('forbidden', 403);
  const params = new URL(request.url).searchParams;
  const page = Math.max(1, Math.min(100000, Number(params.get('page') ?? 1) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(params.get('pageSize') ?? 25) || 25));
  const filters: { status?: string; returnId?: string; invoiceId?: string; page: number; pageSize: number } = { page, pageSize };
  const status = params.get('status');
  if (status) {
    if (!REFUND_STATUSES.includes(status as (typeof REFUND_STATUSES)[number])) return fail('bad_query', 400);
    filters.status = status;
  }
  const returnId = params.get('return');
  if (returnId) {
    const value = identifier(returnId);
    if (!value) return fail('bad_query', 400);
    filters.returnId = value;
  }
  const invoiceId = params.get('invoice');
  if (invoiceId) {
    const value = identifier(invoiceId);
    if (!value) return fail('bad_query', 400);
    filters.invoiceId = value;
  }
  const from = params.get('from');
  if (from && !isDate(from)) return fail('bad_date', 400);
  return json(await listRefunds(filters));
}

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'refund.create')) return fail('forbidden', 403);
  const input = await body(request);
  const returnId = identifier(input.returnId);
  if (!returnId) return fail('bad_fields');
  if (typeof input.amount !== 'number' || typeof input.method !== 'string') return fail('bad_fields');
  try {
    const refund = await transaction((client) => createRefund(client, {
      returnId,
      amount: input.amount as number,
      method: input.method as string,
      reference: typeof input.reference === 'string' ? input.reference : null,
      note: typeof input.note === 'string' || input.note === null ? (input.note as string | null) : null,
      userId: staff.id,
    }));
    return json({ refund }, 201);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
