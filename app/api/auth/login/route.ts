import { body, clientIp, fail, json } from '@/lib/http';
import { query } from '@/lib/db';
import { clearFailures, isLocked, noteFailure } from '@/lib/limit';
import { verifyPassword } from '@/lib/password';
import { DEMO_NAME_EN, hashPhone, maskPhone } from '@/lib/phone';
import { startCustomerSession } from '@/lib/session';

interface LoginBody extends Record<string, unknown> {
  phone: string;
  password: string;
}

export async function POST(request: Request): Promise<Response> {
  const input = await body<LoginBody>(request);
  const ip = clientIp(request);
  const lock = await isLocked('customer-login', ip, 10, 15);
  if (lock.locked) return fail('locked', 429, { retryMinutes: lock.retryMinutes });

  const key = hashPhone(String(input.phone ?? ''));
  const rows = await query<{ id: string; name: string | null; phone: string | null; password_hash: string | null }>(
    `select id, name, phone, password_hash
       from pharmacy.customers
      where phone_hash = $1 and password_hash is not null
      order by created_at desc
      limit 1`,
    [key],
  );
  const customer = rows[0];
  if (!customer || !verifyPassword(String(input.password ?? ''), customer.password_hash)) {
    await noteFailure('customer-login', ip);
    return fail('invalid_credentials', 401);
  }

  await clearFailures('customer-login', ip);
  await startCustomerSession(customer.id);
  return json({ customer: { id: customer.id, name: DEMO_NAME_EN, phone: customer.phone ? maskPhone(customer.phone) : null } });
}
