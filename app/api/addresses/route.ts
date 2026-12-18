import { randomBytes } from 'node:crypto';
import { body, fail, json } from '@/lib/http';
import { query } from '@/lib/db';
import { DEMO_ADDRESS, maskPhone } from '@/lib/phone';
import { currentCustomer } from '@/lib/session';

interface AddressBody extends Record<string, unknown> {
  label: string;
  line1: string;
  area: string;
  city: string;
  phone: string;
}

export async function GET(): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);
  const rows = await query(
    `select id, label, line1, area, city, phone, is_default
       from pharmacy.customer_addresses
      where customer_id = $1
      order by is_default desc, created_at`,
    [customer.id],
  );
  return json({ addresses: rows });
}

export async function POST(request: Request): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);

  const input = await body<AddressBody>(request);
  if (!String(input.line1 ?? '').trim()) return fail('address_required');

  /* The demo stores a fixed placeholder instead of whatever was typed. */
  const id = 'ad' + randomBytes(5).toString('hex');
  const existing = await query<{ n: number }>(
    'select count(*)::int as n from pharmacy.customer_addresses where customer_id = $1',
    [customer.id],
  );
  const isDefault = (existing[0]?.n ?? 0) === 0;

  await query(
    `insert into pharmacy.customer_addresses
       (id, customer_id, label, line1, area, city, phone, notes, is_default)
     values ($1,$2,$3,$4,null,$5,$6,null,$7)`,
    [id, customer.id, 'عنوان تجريبي', DEMO_ADDRESS, 'أسيوط', maskPhone(customer.phone ?? ''), isDefault],
  );
  return json({ address: { id, line1: DEMO_ADDRESS, city: 'أسيوط', is_default: isDefault } }, 201);
}
