import { json } from '@/lib/http';
import { endStaffSession } from '@/lib/session';

export async function POST(): Promise<Response> {
  await endStaffSession();
  return json({ ok: true });
}
