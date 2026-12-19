import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { createStaff, listStaff, validateEmail, validateName, validatePassword, validateRole } from '@/lib/staff';

export async function GET(): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'staff.manage')) return fail('forbidden', 403);
  return json({ staff: await listStaff() });
}

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'staff.manage')) return fail('forbidden', 403);
  const input = await body(request);
  try {
    const name = validateName(input.name);
    const email = validateEmail(input.email);
    const role = validateRole(input.role);
    const password = validatePassword(input.password);
    const nameAr = typeof input.nameAr === 'string' && input.nameAr.trim() ? input.nameAr.trim().slice(0, 80) : null;
    const created = await transaction((client) => createStaff(client, { name, nameAr, email, role, password }));
    return json({ staff: created }, 201);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
