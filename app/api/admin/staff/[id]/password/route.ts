import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { setStaffPassword, validatePassword } from '@/lib/staff';

/** Sets a new password for an employee. The password is never returned or logged. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'staff.manage')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id)) return fail('bad_staff', 400);
  const input = await body(request);
  try {
    const password = validatePassword(input.password);
    const result = await transaction((client) => setStaffPassword(client, Number(id), password));
    return json({ staff: result, changed: true });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
