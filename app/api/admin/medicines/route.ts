import { randomBytes } from 'node:crypto';
import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { adjustStock, applyMovements, insertBatch, inventoryFailure, validateReason } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

async function save(request: Request, create: boolean): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, create ? 'medicine.create' : 'medicine.update')) return fail('forbidden', 403);
  const fields = await body(request);
  const id = create ? `m${randomBytes(6).toString('hex')}` : new URL(request.url).searchParams.get('id');
  const name = typeof fields.name === 'string' ? fields.name.trim() : '';
  const qty = fields.qty;
  const min = fields.min;
  const price = can(staff, 'medicine.price');
  const { buy, sell } = fields;
  if (!id || !name || name.length > 140 || typeof min !== 'number' || !Number.isInteger(min) || min < 0 || min > 100000) return fail('bad_fields');
  if (price && (typeof buy !== 'number' || typeof sell !== 'number' || !Number.isFinite(buy) || !Number.isFinite(sell) || buy < 0 || sell < buy || sell > 1000000)) return fail('bad_price');
  /* Creating a medicine may set an opening quantity. Editing one may not: product
     information and stock are separate, and a quantity change needs a reason. */
  if (create && (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0 || qty > 100000)) return fail('bad_fields');
  if (!create && qty !== undefined && (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0 || qty > 100000)) return fail('bad_fields');
  try {
    return await transaction(async (client) => {
      if (create) {
        await client.query('insert into pharmacy.medicines (id,name,qty,min,buy,sell) values ($1,$2,0,$3,$4,$5)',
          [id, name, min, price ? buy : 0, price ? sell : 0]);
        if ((qty as number) > 0) {
          /* The opening quantity lives in an opening batch, so batch stock and the
             medicine total start equal. */
          const batchId = await insertBatch(client, {
            medicineId: id,
            batchNumber: 'OPENING',
            expiryDate: null,
            manufactureDate: null,
            initialQuantity: qty as number,
            unitCost: price ? (buy as number) : 0,
            sellingPrice: price ? (sell as number) : null,
          });
          await applyMovements(client, [{ medicineId: id, batchId, qtyChange: qty as number }], {
            type: 'OPENING_BALANCE', reference: { type: 'medicine', id: batchId }, reason: 'Opening balance for a new medicine', userId: staff.id,
          });
        }
        return json({ id, qty }, 201);
      }
      const { rows } = await client.query<{ qty: number }>('select qty from pharmacy.medicines where id=$1 and active for update', [id]);
      const current = rows[0];
      if (!current) return fail('not_found', 404);
      const nextQty = typeof qty === 'number' && qty !== current.qty ? qty : null;
      /* Checked before the information update, so a rejected adjustment leaves the
         medicine untouched. */
      const reason = nextQty === null ? null : validateReason(fields.reason);
      await client.query(
        price
          ? 'update pharmacy.medicines set name=$2, min=$3, buy=$4, sell=$5, updated_at=now() where id=$1 and active'
          : 'update pharmacy.medicines set name=$2, min=$3, updated_at=now() where id=$1 and active',
        price ? [id, name, min, buy, sell] : [id, name, min],
      );
      if (nextQty === null || reason === null) return json({ id, qty: current.qty });
      await adjustStock(client, { medicineId: id, newQty: nextQty, reason, userId: staff.id });
      const { rows: [after] } = await client.query<{ qty: number }>('select qty from pharmacy.medicines where id = $1', [id]);
      return json({ id, qty: after?.qty ?? nextQty });
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
export async function POST(request: Request) { return save(request, true); }
export async function PATCH(request: Request) { return save(request, false); }
