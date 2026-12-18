import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { query } from './db';
import type { Role, StaffUser } from './roles';
import { DEMO_NAME_AR, DEMO_NAME_EN, maskPhone } from './phone';

export const STAFF_COOKIE = 'pms_session';
export const CUSTOMER_COOKIE = 'shop_session';
const WEEK = 60 * 60 * 24 * 7;

export interface Customer {
  id: string;
  name: string | null;
  name_ar: string | null;
  phone: string | null;
  phone_verified: boolean;
}

function newId(): string {
  return randomBytes(24).toString('hex');
}

export async function currentStaff(): Promise<StaffUser | null> {
  const store = await cookies();
  const sid = store.get(STAFF_COOKIE)?.value;
  if (!sid) return null;
  const rows = await query<StaffUser>(
    `select u.id, u.name, u.name_ar, u.email, u.role
       from pharmacy.sessions s
       join pharmacy.users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now() and u.active`,
    [sid],
  );
  const user = rows[0];
  if (!user) return null;
  return { ...user, role: user.role as Role };
}

export async function currentCustomer(): Promise<Customer | null> {
  const store = await cookies();
  const sid = store.get(CUSTOMER_COOKIE)?.value;
  if (!sid) return null;
  const rows = await query<Customer>(
    `select c.id, c.name, c.name_ar, c.phone, c.phone_verified
       from pharmacy.customer_sessions s
       join pharmacy.customers c on c.id = s.customer_id
      where s.id = $1 and s.expires_at > now()`,
    [sid],
  );
  const customer = rows[0];
  return customer ? { ...customer, name: DEMO_NAME_EN, name_ar: DEMO_NAME_AR,
    phone: customer.phone ? maskPhone(customer.phone) : null } : null;
}

export async function startStaffSession(userId: number): Promise<void> {
  const sid = newId();
  await query(
    `insert into pharmacy.sessions (id, user_id, expires_at) values ($1, $2, now() + interval '7 days')`,
    [sid, userId],
  );
  const store = await cookies();
  store.set(STAFF_COOKIE, sid, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: WEEK,
  });
}

export async function startCustomerSession(customerId: string): Promise<void> {
  const sid = newId();
  await query(
    `insert into pharmacy.customer_sessions (id, customer_id, expires_at) values ($1, $2, now() + interval '7 days')`,
    [sid, customerId],
  );
  const store = await cookies();
  store.set(CUSTOMER_COOKIE, sid, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: WEEK,
  });
}

export async function endStaffSession(): Promise<void> {
  const store = await cookies();
  const sid = store.get(STAFF_COOKIE)?.value;
  if (sid) await query('delete from pharmacy.sessions where id = $1', [sid]);
  store.delete(STAFF_COOKIE);
}

export async function endCustomerSession(): Promise<void> {
  const store = await cookies();
  const sid = store.get(CUSTOMER_COOKIE)?.value;
  if (sid) await query('delete from pharmacy.customer_sessions where id = $1', [sid]);
  store.delete(CUSTOMER_COOKIE);
}
