import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { applyMovements, inventoryFailure } from '@/lib/inventory';
import { parseCart, round2 } from '@/lib/orders';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

/** Purchases that can still be received into stock. */
const RECEIVABLE = ['Pending', 'Partially received'];

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'medicine.create')) return fail('forbidden',403);
  const input = await body(request);
  const cart = parseCart(input.items);
  const supplier = typeof input.supplierId === 'string' && input.supplierId.length < 60 ? input.supplierId : null;
  const received = input.receive === true;
  const expected = typeof input.expected === 'string' && input.expected.length ? input.expected : null;
  if (!cart || !supplier) return fail('bad_fields');
  if (expected && !/^\d{4}-\d{2}-\d{2}$/.test(expected)) return fail('bad_date');
  try {
    return await transaction(async (client) => {
      const { rows: stock } = await client.query<{ id:string; name:string; buy:number }>(
        'select id,name,buy::float from pharmacy.medicines where id=any($1) and active order by id for update',[cart.map((line) => line.id)]);
      const map = new Map(stock.map((row) => [row.id,row]));
      const { rowCount } = await client.query('select id from pharmacy.suppliers where id=$1',[supplier]);
      if (!rowCount || map.size !== cart.length) return fail('not_found',404);
      const costs = cart.flatMap((line) => { const item = map.get(line.id); return item ? [{ ...item, qty: line.qty }] : []; });
      const total = round2(costs.reduce((sum,line) => sum + line.qty * line.buy,0));
      const { rows: [seq] } = await client.query<{n:string}>("select nextval('pharmacy.invoice_no_seq')::text as n");
      if (!seq) throw new Error('Cannot number purchase');
      const id = `po${seq.n}`, no = `PO-${seq.n}`;
      await client.query('insert into pharmacy.purchases (id,no,supplier_id,expected,status,total,received_at,received_by) values ($1,$2,$3,$4,$5,$6,$7,$8)',
        [id,no,supplier,expected,received ? 'Received' : 'Pending',total,received ? new Date() : null,received ? staff.id : null]);
      for (const line of costs) {
        await client.query('insert into pharmacy.purchase_items (purchase_id,medicine_id,name,qty,cost) values ($1,$2,$3,$4,$5)',[id,line.id,line.name,line.qty,line.buy]);
      }
      /* A pending purchase changes no stock. Receiving it, now or later, is the only
         step that adds the quantities and records the movements. */
      if (received) {
        await applyMovements(client, costs.map((line) => ({ medicineId: line.id, qtyChange: line.qty })), {
          type: 'PURCHASE_RECEIVED', reference: { type: 'purchase', id }, reason: `Purchase ${no}`, userId: staff.id,
        });
        await client.query('update pharmacy.suppliers set balance=balance+$2,last_order=current_date where id=$1',[supplier,total]);
      }
      await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('stock',$1,$2)",[`${no} ${received ? 'received' : 'created'}`,`${no} ${received ? 'تم الاستلام' : 'تم الإنشاء'}`]);
      return json({ purchase: { id, no, total, received } },201);
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    if (error && typeof error === 'object' && 'code' in error && (error.code === '22008' || error.code === '22007')) return fail('bad_date');
    throw error;
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'medicine.create')) return fail('forbidden', 403);
  const id = new URL(request.url).searchParams.get('id');
  const input = await body(request);
  if (!id || id.length > 60 || input.action !== 'receive') return fail('bad_request');
  try {
    return await transaction(async (client) => {
      const { rows: [purchase] } = await client.query<{ id:string; no:string; supplier_id:string | null; status:string; total:number }>(
        'select id,no,supplier_id,status,total::float from pharmacy.purchases where id=$1 for update',[id]);
      if (!purchase) return fail('not_found',404);
      if (purchase.status === 'Received') return fail('already_received',409);
      if (!RECEIVABLE.includes(purchase.status)) return fail('invalid_status',409);
      const { rows: items } = await client.query<{ medicine_id:string | null; qty:number }>(
        'select medicine_id, qty from pharmacy.purchase_items where purchase_id=$1 order by medicine_id',[id]);
      const lines = items.flatMap((item) => item.medicine_id ? [{ medicineId: item.medicine_id, qtyChange: item.qty }] : []);
      if (lines.length) {
        await applyMovements(client, lines, {
          type: 'PURCHASE_RECEIVED', reference: { type: 'purchase', id }, reason: `Purchase ${purchase.no}`, userId: staff.id,
        });
      }
      await client.query("update pharmacy.purchases set status='Received', received_at=now(), received_by=$2 where id=$1",[id,staff.id]);
      if (purchase.supplier_id) {
        await client.query('update pharmacy.suppliers set balance=balance+$2,last_order=current_date where id=$1',[purchase.supplier_id,purchase.total]);
      }
      await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('stock',$1,$2)",[`${purchase.no} received`,`${purchase.no} تم الاستلام`]);
      return json({ purchase: { id: purchase.id, no: purchase.no, status: 'Received', total: purchase.total, received: true } });
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
