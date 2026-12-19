import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { applyMovements, inventoryFailure, validateReason } from '@/lib/inventory';
import { validateQuantity } from '@/lib/inventory-rules';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

/** Removes stock from a batch as damaged, expired or lost. The batch and its history stay. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'stock.writeoff')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_batch', 400);
  const input = await body(request);
  try {
    const qty = validateQuantity(input.qty);
    const reason = validateReason(input.reason);
    const withdraw = input.withdraw !== false;
    const result = await transaction(async (client) => {
      const { rows } = await client.query<{ id: string; medicine_id: string; available_quantity: number; status: string }>(
        'select id, medicine_id, available_quantity, status from pharmacy.medicine_batches where id = $1 for update', [id],
      );
      const batch = rows[0];
      if (!batch) return { error: 'not_found' as const };
      if (batch.status === 'Withdrawn') return { error: 'inactive' as const };
      if (batch.available_quantity < qty) return { error: 'insufficient_stock' as const, available: batch.available_quantity };
      await applyMovements(client, [{ medicineId: batch.medicine_id, batchId: batch.id, qtyChange: -qty }], {
        type: 'STOCK_CORRECTION', reference: { type: 'adjustment', id: crypto.randomUUID() }, reason, userId: staff.id,
      });
      if (withdraw && batch.available_quantity - qty === 0) {
        await client.query("update pharmacy.medicine_batches set status = 'Withdrawn', updated_at = now() where id = $1", [id]);
      }
      return { ok: true as const, remaining: batch.available_quantity - qty };
    });
    if ('error' in result) {
      if (result.error === 'not_found') return fail('not_found', 404);
      if (result.error === 'inactive') return fail('inactive', 409);
      return fail('insufficient_stock', 409, { items: [{ id, available: result.available }] });
    }
    return json(result);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
