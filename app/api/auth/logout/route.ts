import { json } from '@/lib/http';
import { endCustomerSession } from '@/lib/session';

export async function POST(): Promise<Response> {
  await endCustomerSession();
  return json({ ok: true });
}
