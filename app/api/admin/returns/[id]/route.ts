import { fail, json } from '@/lib/http';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { getReturn } from '@/lib/returns';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'return.view')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_return', 400);
  const record = await getReturn(id);
  if (!record) return fail('not_found', 404);
  return json(record);
}
