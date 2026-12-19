import { expirySummary } from '@/lib/batches';
import { fail, json } from '@/lib/http';
import { currentStaff } from '@/lib/session';

export async function GET(): Promise<Response> {
  if (!await currentStaff()) return fail('unauthorized', 401);
  return json(await expirySummary());
}
