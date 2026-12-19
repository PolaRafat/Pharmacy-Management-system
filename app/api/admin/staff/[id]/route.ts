import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { updateStaff, validateEmail, validateName, validateRole } from '@/lib/staff';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'staff.manage')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id)) return fail('bad_staff', 400);
  const input = await body(request);
  try {
    const name = input.name === undefined ? undefined : validateName(input.name);
    const email = input.email === undefined ? undefined : validateEmail(input.email);
    const role = input.role === undefined ? undefined : validateRole(input.role);
    const active = input.active === undefined ? undefined : input.active === true;
    const nameAr = input.nameAr === undefined ? undefined : (typeof input.nameAr === 'string' && input.nameAr.trim() ? input.nameAr.trim().slice(0, 80) : null);
    const updated = await transaction((client) => updateStaff(client, {
      id: Number(id), name, nameAr, email, role, active, actorId: staff.id, actorRole: staff.role,
    }));
    return json({ staff: updated });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
