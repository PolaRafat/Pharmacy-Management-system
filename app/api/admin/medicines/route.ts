import { randomBytes } from 'node:crypto';
import { query } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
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
  if (!id || !name || name.length > 140 || typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0 || qty > 100000 || typeof min !== 'number' || !Number.isInteger(min) || min < 0 || min > 100000) return fail('bad_fields');
  if (price && (typeof buy !== 'number' || typeof sell !== 'number' || !Number.isFinite(buy) || !Number.isFinite(sell) || buy < 0 || sell < buy || sell > 1000000)) return fail('bad_price');
  const rows = create
    ? await query<{id:string}>('insert into pharmacy.medicines (id,name,qty,min,buy,sell) values ($1,$2,$3,$4,$5,$6) returning id', [id,name,qty,min,price ? buy : 0,price ? sell : 0])
    : price
      ? await query<{id:string}>('update pharmacy.medicines set name=$2, qty=$3, min=$4, buy=$5, sell=$6, updated_at=now() where id=$1 and active returning id', [id,name,qty,min,buy,sell])
      : await query<{id:string}>('update pharmacy.medicines set name=$2, qty=$3, min=$4, updated_at=now() where id=$1 and active returning id', [id,name,qty,min]);
  if (!rows.length) return fail('not_found',404);
  return json(rows[0],create ? 201 : 200);
}
export async function POST(request: Request) { return save(request, true); }
export async function PATCH(request: Request) { return save(request, false); }
