import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { adjustStock, inventoryFailure, validateReason } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

/** Records a manual stock count: the quantity is set to `newQty` and the difference
 *  is written to the movement history with the required reason. */
export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'medicine.update')) return fail('forbidden', 403);
  const input = await body(request);
  const medicineId = typeof input.medicineId === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(input.medicineId) ? input.medicineId : null;
  const newQty = input.newQty;
  if (!medicineId || typeof newQty !== 'number' || !Number.isInteger(newQty) || newQty < 0 || newQty > 100000) return fail('bad_fields');
  try {
    const reason = validateReason(input.reason);
    return await transaction(async (client) => {
      const movement = await adjustStock(client, { medicineId, newQty, reason, userId: staff.id });
      if (!movement) return json({ ok: true, changed: false });
      return json({ ok: true, changed: true, movement }, 201);
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
