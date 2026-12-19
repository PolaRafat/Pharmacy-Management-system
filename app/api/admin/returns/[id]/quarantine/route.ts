import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { decideQuarantine } from '@/lib/returns';

/** Decides the final fate of a quarantined returned quantity. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'refund.complete')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_return', 400);
  const input = await body(request);
  if (input.decision !== 'restocked' && input.decision !== 'destroyed') return fail('bad_fields');
  if (typeof input.allocationId !== 'string' || !/^\d{1,20}$/.test(input.allocationId)) return fail('bad_fields');
  try {
    return json(await transaction((client) => decideQuarantine(client, input.allocationId as string, input.decision as 'restocked' | 'destroyed', staff.id)));
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
