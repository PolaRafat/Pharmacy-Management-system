import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { listReceipts, receivePurchase, type ReceiptLineInput } from '@/lib/receiving';

function identifier(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value) ? value : null;
}

function parseLines(input: unknown): ReceiptLineInput[] | null {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > 100) return null;
  const lines: ReceiptLineInput[] = [];
  for (const value of input) {
    if (!value || typeof value !== 'object') return null;
    const line = value as Record<string, unknown>;
    const purchaseItemId = identifier(line.purchaseItemId);
    if (!purchaseItemId) return null;
    if (typeof line.qty !== 'number' || !Number.isSafeInteger(line.qty) || line.qty < 1) return null;
    if (typeof line.batchNumber !== 'string' || typeof line.expiryDate !== 'string') return null;
    lines.push({
      purchaseItemId,
      qty: line.qty,
      batchNumber: line.batchNumber,
      expiryDate: line.expiryDate,
      manufactureDate: typeof line.manufactureDate === 'string' ? line.manufactureDate : null,
      unitCost: typeof line.unitCost === 'number' ? line.unitCost : null,
    });
  }
  return lines;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'purchase.view')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_purchase', 400);
  return json({ receipts: await listReceipts(id) });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'purchase.receive')) return fail('forbidden', 403);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('bad_purchase', 400);
  const input = await body(request);
  const lines = parseLines(input.lines);
  if (lines === null) return fail('bad_fields');
  try {
    const receipt = await transaction((client) => receivePurchase(client, {
      purchaseId: id,
      reference: typeof input.reference === 'string' ? input.reference : null,
      note: typeof input.note === 'string' || input.note === null ? (input.note as string | null) : null,
      lines,
      userId: staff.id,
    }));
    return json({ receipt }, 201);
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    if (error && typeof error === 'object' && 'code' in error && (error.code === '22008' || error.code === '22007')) return fail('bad_date', 400);
    throw error;
  }
}
