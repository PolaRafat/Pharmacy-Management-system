import { randomBytes } from 'node:crypto';
import { body, fail, json } from '@/lib/http';
import { query } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { demoName, hashPhone, maskPhone, normalizePhone } from '@/lib/phone';
import { startCustomerSession } from '@/lib/session';

interface RegisterBody extends Record<string, unknown> {
  phone: string;
  name: string;
  password: string;
}

export async function POST(request: Request): Promise<Response> {
  const input = await body<RegisterBody>(request);
  const phone = normalizePhone(String(input.phone ?? ''));
  const name = String(input.name ?? '').trim();
  const password = String(input.password ?? '');

  if (!/^\+20\d{10}$/.test(phone)) return fail('bad_phone');
  if (name.length < 2) return fail('bad_name');
  if (password.length < 6) return fail('weak_password');

  const key = hashPhone(phone);
  const existing = await query<{ id: string }>(
    'select id from pharmacy.customers where phone_hash = $1 and password_hash is not null',
    [key],
  );
  if (existing.length > 0) {
    return fail('phone_taken', 409, {
      message_ar: 'الرقم ده عليه حساب بالفعل. سجّل دخول بكلمة السر، ولو نسيتها كلّم الصيدلية.',
      message_en: 'That number already has an account. Sign in with its password; if it is lost, call the pharmacy.',
    });
  }

  /* A phone number alone proves nothing, so a new account is always a new record:
     it never adopts a customer row the pharmacy created. Only the masked number
     is stored, with a hash for lookups. */
  const id = 'c' + randomBytes(5).toString('hex');
  const who = demoName();
  await query(
    `insert into pharmacy.customers
       (id, name, name_ar, phone, phone_hash, password_hash, phone_verified, origin)
     values ($1,$2,$3,$4,$5,$6,false,$7)`,
    [id, who.name, who.name_ar, maskPhone(String(input.phone ?? phone)), key, hashPassword(password), 'site'],
  );

  await startCustomerSession(id);
  return json(
    {
      customer: { id, name: who.name, phone: maskPhone(String(input.phone ?? phone)), phone_verified: false },
      needsVerification: true,
    },
    201,
  );
}
