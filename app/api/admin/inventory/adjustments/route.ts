import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { adjustStock, inventoryFailure, validateReason } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

/**
 * Records a manual stock count. With a `batchId` it sets that batch's quantity; without
 * one it sets the medicine total, adding an adjustment batch when stock grows and
 * writing the difference off the earliest expiring batches when it shrinks. The reason
 * is required and the difference is always written to the movement history.
 */
export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'medicine.update')) return fail('forbidden', 403);
  const input = await body(request);
  const idPattern = /^[a-zA-Z0-9_-]{1,60}$/;
  const batchId = typeof input.batchId === 'string' && idPattern.test(input.batchId) ? input.batchId : null;
  const medicineId = typeof input.medicineId === 'string' && idPattern.test(input.medicineId) ? input.medicineId : null;
  const newQty = input.newQty;
  if ((!batchId && !medicineId) || typeof newQty !== 'number' || !Number.isInteger(newQty) || newQty < 0 || newQty > 100000) {
    return fail('bad_fields');
  }
  try {
    const reason = validateReason(input.reason);
    return await transaction(async (client) => {
      const movements = await adjustStock(client, {
        medicineId: medicineId ?? undefined,
        batchId: batchId ?? undefined,
        newQty,
        reason,
        userId: staff.id,
      });
      if (!movements || !movements.length) return json({ ok: true, changed: false });
      return json({ ok: true, changed: true, movement: movements[0], movements }, 201);
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
