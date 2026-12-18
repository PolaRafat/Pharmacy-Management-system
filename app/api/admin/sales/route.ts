import { pool } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { parseCart, round2, shortages } from '@/lib/orders';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'sale.create')) return fail('forbidden', 403);
  const fields = await body(request);
  const cart = parseCart(fields.items);
  if (!cart) return fail('bad_cart');
  const payment = ['Cash', 'Card', 'Wallet', 'Credit'].find((method) => method === fields.payment) ?? 'Cash';
  const discountRate = typeof fields.discountPct === 'number' && Number.isFinite(fields.discountPct)
    ? Math.min(100, Math.max(0, fields.discountPct)) : 0;
  const client = await pool().connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<{id:string; name:string; sell:number; qty:number}>(
      'select id, name, sell::float, qty from pharmacy.medicines where id = any($1) and active order by id for update', [cart.map((item) => item.id)],
    );
    const items = new Map(rows.map((row) => [row.id,row]));
    const short = shortages(cart.map((line) => ({ medicineId: line.id, qty: line.qty })), items);
    if (short.length) { await client.query('rollback'); return fail('insufficient_stock', 409, { items: short }); }
    const lines = cart.flatMap((line) => {
      const item = items.get(line.id);
      return item ? [{ ...line, name: item.name, price: item.sell, total: round2(item.sell * line.qty) }] : [];
    });
    const { rows: [settings] } = await client.query<{ tax: number }>("select coalesce((value->>'taxRate')::float, 14) as tax from pharmacy.settings where key = 'pharmacy'");
    const subtotal = round2(lines.reduce((sum, line) => sum + line.total, 0));
    const discount = round2(subtotal * discountRate / 100);
    const vat = round2((subtotal - discount) * (settings?.tax ?? 14) / 100);
    const total = round2(subtotal - discount + vat);
    const { rows: [seq] } = await client.query<{ n: string }>("select nextval('pharmacy.invoice_no_seq')::text as n");
    if (!seq) throw new Error('Cannot number invoice');
    const id = `inv${seq.n}`, no = `INV-${seq.n}`;
    await client.query(`insert into pharmacy.invoices (id,no,user_id,payment,status,subtotal,discount,vat,total)
      values ($1,$2,$3,$4,'Paid',$5,$6,$7,$8)`, [id,no,staff.id,payment,subtotal,discount,vat,total]);
    for (const line of lines) {
      await client.query('insert into pharmacy.invoice_items (invoice_id,medicine_id,name,qty,price,line_total) values ($1,$2,$3,$4,$5,$6)',
        [id,line.id,line.name,line.qty,line.price,line.total]);
      await client.query('update pharmacy.medicines set qty=qty-$2, updated_at=now() where id=$1', [line.id,line.qty]);
    }
    await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('sale',$1,$2)", [`Sale ${no}`, `فاتورة ${no}`]);
    await client.query('commit');
    return json({ invoice: { id, no, subtotal, discount, vat, total } }, 201);
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally { client.release(); }
}
