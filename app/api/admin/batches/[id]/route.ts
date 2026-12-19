import { getBatch } from '@/lib/batches';
import { fail, json } from '@/lib/http';
import { listMovements } from '@/lib/inventory';
import { currentStaff } from '@/lib/session';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!await currentStaff()) return fail('unauthorized', 401);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_batch', 400);
  const batch = await getBatch(id);
  if (!batch) return fail('not_found', 404);
  const movements = await listMovements({ batchId: id, page: 1, pageSize: 50 });
  return json({ batch, movements: movements.movements, total: movements.total });
}
