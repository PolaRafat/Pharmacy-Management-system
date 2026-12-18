import { cookies } from 'next/headers';
import { pool } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { hashPassword, verifyPassword } from '@/lib/password';
import { STAFF_COOKIE, currentStaff } from '@/lib/session';

export async function POST(request: Request): Promise<Response> {
  const user = await currentStaff();
  if (!user) return fail('unauthorized', 401);
  if (user.role !== 'Owner') return fail('forbidden', 403);
  const input = await body(request);
  const current = typeof input.current === 'string' ? input.current : '';
  const next = typeof input.next === 'string' && input.next ? input.next : null;
  const email = typeof input.email === 'string' && input.email.trim() ? input.email.trim().toLowerCase() : null;
  if (!current || current.length > 256) return fail('wrong_password', 403);
  if (next && (next.length < 8 || next.length > 256 || !/\p{L}/u.test(next) || !/\d/.test(next))) return fail('weak_password');
  if (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email))) return fail('bad_email');
  if (!email && !next) return fail('nothing_to_change');
  const sid = (await cookies()).get(STAFF_COOKIE)?.value;
  const client = await pool().connect();
  try {
    await client.query('begin');
    const { rows: [saved] } = await client.query<{ email: string; password_hash: string }>(
      'select email, password_hash from pharmacy.users where id=$1 and active for update', [user.id],
    );
    if (!saved || !verifyPassword(current, saved.password_hash)) { await client.query('rollback'); return fail('wrong_password', 403); }
    if ((!email || email === saved.email.toLowerCase()) && (!next || next === current)) { await client.query('rollback'); return fail('nothing_to_change'); }
    await client.query('update pharmacy.users set email=coalesce($2,email), password_hash=coalesce($3,password_hash) where id=$1',
      [user.id,email,next && next !== current ? hashPassword(next) : null]);
    await client.query('delete from pharmacy.sessions where user_id=$1 and id<>$2',[user.id,sid ?? '']);
    await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('security','Sign-in details updated','تم تحديث بيانات الدخول')");
    await client.query('commit');
    return json({ ok: true });
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') return fail('email_taken',409);
    throw error;
  } finally { client.release(); }
}
