import { one } from '@/lib/db';
import { body, clientIp, fail, json } from '@/lib/http';
import { clearFailures, isLocked, noteFailure } from '@/lib/limit';
import { verifyPassword } from '@/lib/password';
import type { StaffUser } from '@/lib/roles';
import { startStaffSession } from '@/lib/session';

export async function POST(request: Request): Promise<Response> {
  const input = await body(request);
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!email || !password || email.length > 254 || password.length > 256) return fail('invalid_credentials');
  const ip = clientIp(request);
  const locks = await Promise.all([isLocked('admin_email', email, 5, 15), isLocked('admin_ip', ip, 10, 15)]);
  const lock = locks.find((value) => value.locked);
  if (lock) return fail('too_many_attempts', 429, { retryMinutes: lock.retryMinutes });
  const user = await one<StaffUser & { active: boolean; password_hash: string | null }>(
    'select id, name, name_ar, role, email, active, password_hash from pharmacy.users where lower(email) = $1', [email],
  );
  if (!user || !user.active || !verifyPassword(password, user.password_hash)) {
    await Promise.all([noteFailure('admin_email', email), noteFailure('admin_ip', ip)]);
    return fail('invalid_credentials', 401);
  }
  await Promise.all([clearFailures('admin_email', email), clearFailures('admin_ip', ip)]);
  await startStaffSession(user.id);
  return json({ ok: true });
}
