import { pool } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { parseCart, round2 } from '@/lib/orders';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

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
  const db = await pool().connect();
  try {
    await db.query('begin');
    const { rows: stock } = await db.query<{ id:string; name:string; buy:number }>(
      'select id,name,buy::float from pharmacy.medicines where id=any($1) and active order by id for update',[cart.map((line) => line.id)]);
    const map = new Map(stock.map((row) => [row.id,row]));
    const { rowCount } = await db.query('select id from pharmacy.suppliers where id=$1',[supplier]);
    if (!rowCount || map.size !== cart.length) { await db.query('rollback'); return fail('not_found',404); }
    const costs = cart.flatMap((line) => { const item = map.get(line.id); return item ? [{ ...item, qty: line.qty }] : []; });
    const total = round2(costs.reduce((sum,line) => sum + line.qty * line.buy,0));
    const { rows: [seq] } = await db.query<{n:string}>("select nextval('pharmacy.invoice_no_seq')::text as n");
    if (!seq) throw new Error('Cannot number purchase');
    const id = `po${seq.n}`, no = `PO-${seq.n}`;
    await db.query('insert into pharmacy.purchases (id,no,supplier_id,expected,status,total) values ($1,$2,$3,$4,$5,$6)',
      [id,no,supplier,expected,received ? 'Received' : 'Pending',total]);
    for (const line of costs) {
      await db.query('insert into pharmacy.purchase_items (purchase_id,medicine_id,name,qty,cost) values ($1,$2,$3,$4,$5)',[id,line.id,line.name,line.qty,line.buy]);
      if (received) await db.query('update pharmacy.medicines set qty=qty+$2, updated_at=now() where id=$1',[line.id,line.qty]);
    }
    if (received) await db.query('update pharmacy.suppliers set balance=balance+$2,last_order=current_date where id=$1',[supplier,total]);
    await db.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('stock',$1,$2)",[`${no} ${received ? 'received' : 'created'}`,`${no} ${received ? 'تم الاستلام' : 'تم الإنشاء'}`]);
    await db.query('commit');
    return json({ purchase: { no, total, received } },201);
  } catch (error) {
    await db.query('rollback').catch(() => undefined);
    if (error && typeof error === 'object' && 'code' in error && (error.code === '22008' || error.code === '22007')) return fail('bad_date');
    throw error;
  } finally { db.release(); }
}
