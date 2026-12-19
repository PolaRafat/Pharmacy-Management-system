import { fail, json } from '@/lib/http';
import { listMovements, parseMovementFilters } from '@/lib/inventory';
import { currentStaff } from '@/lib/session';

/** Stock movement history. Any signed-in staff member can read it; no customer or
 *  account data is returned, only the staff name that made the change. */
export async function GET(request: Request): Promise<Response> {
  if (!await currentStaff()) return fail('unauthorized', 401);
  const parsed = parseMovementFilters(new URL(request.url).searchParams);
  if (!parsed.ok) return fail(parsed.error, 400);
  return json(await listMovements(parsed.filters));
}
