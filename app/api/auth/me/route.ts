import { json } from '@/lib/http';
import { query } from '@/lib/db';
import { currentCustomer } from '@/lib/session';

export async function GET(): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return json({ customer: null, addresses: [] });
  const addresses = await query(
    `select id, label, line1, area, city, phone, is_default
       from pharmacy.customer_addresses
      where customer_id = $1
      order by is_default desc, created_at`,
    [customer.id],
  );
  return json({ customer, addresses });
}
