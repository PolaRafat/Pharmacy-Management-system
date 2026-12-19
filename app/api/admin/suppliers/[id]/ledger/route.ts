import { fail, json } from '@/lib/http';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { listLedger } from '@/lib/suppliers';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'supplier.view')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_supplier', 400);
  const search = new URL(request.url).searchParams;
  const page = Math.max(1, Math.min(100000, Number(search.get('page') ?? 1) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(search.get('pageSize') ?? 50) || 50));
  return json(await listLedger(id, page, pageSize));
}
