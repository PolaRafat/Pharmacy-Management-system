import { fail, json } from '@/lib/http';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { getPurchaseReturn } from '@/lib/suppliers';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'purchase.view')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_return', 400);
  const record = await getPurchaseReturn(id);
  if (!record) return fail('not_found', 404);
  return json(record);
}
