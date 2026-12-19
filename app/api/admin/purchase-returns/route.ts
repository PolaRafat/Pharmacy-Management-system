import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { createPurchaseReturn, listPurchaseReturns, type PurchaseReturnLine } from '@/lib/suppliers';

function identifier(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value) ? value : null;
}

function parseLines(input: unknown): PurchaseReturnLine[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 100) return null;
  const lines: PurchaseReturnLine[] = [];
  for (const value of input) {
    if (!value || typeof value !== 'object') return null;
    const line = value as Record<string, unknown>;
    const purchaseItemId = identifier(line.purchaseItemId);
    if (!purchaseItemId) return null;
    if (typeof line.qty !== 'number' || !Number.isSafeInteger(line.qty) || line.qty < 1) return null;
    const parsed: PurchaseReturnLine = { purchaseItemId, qty: line.qty };
    if (line.allocations !== undefined) {
      if (!Array.isArray(line.allocations) || line.allocations.length > 50) return null;
      const allocations: NonNullable<PurchaseReturnLine['allocations']> = [];
      for (const entry of line.allocations) {
        if (!entry || typeof entry !== 'object') return null;
        const allocation = entry as Record<string, unknown>;
        const batchId = identifier(allocation.batchId);
        if (!batchId) return null;
        if (typeof allocation.qty !== 'number' || !Number.isSafeInteger(allocation.qty) || allocation.qty < 1) return null;
        allocations.push({ batchId, qty: allocation.qty });
      }
      if (!allocations.length) return null;
      parsed.allocations = allocations;
    }
    lines.push(parsed);
  }
  return lines;
}

export async function GET(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'purchase.view')) return fail('forbidden', 403);
  const search = new URL(request.url).searchParams;
  const page = Math.max(1, Math.min(100000, Number(search.get('page') ?? 1) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(search.get('pageSize') ?? 50) || 50));
  return json(await listPurchaseReturns(page, pageSize));
}

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'purchase.return.create')) return fail('forbidden', 403);
  const input = await body(request);
  const purchaseId = identifier(input.purchaseId);
  const lines = parseLines(input.lines);
  if (!purchaseId || !lines || typeof input.reasonCode !== 'string') return fail('bad_fields');
  try {
    const result = await transaction((client) => createPurchaseReturn(client, {
      purchaseId,
      reasonCode: input.reasonCode as string,
      notes: typeof input.notes === 'string' || input.notes === null ? (input.notes as string | null) : null,
      lines,
      userId: staff.id,
    }));
    return json({ return: result }, 201);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
