import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { closeRefund } from '@/lib/returns';

/** Cancels or fails a pending refund. Neither counts as money refunded. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'refund.complete')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_refund', 400);
  const input = await body(request);
  const status = input.status === 'Failed' ? 'Failed' : 'Cancelled';
  try {
    const refund = await transaction((client) => closeRefund(client, id, staff.id, status));
    return json({ refund });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
