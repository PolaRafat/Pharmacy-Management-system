import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { createReturn, listReturns, type ReturnFilters, type ReturnLineInput } from '@/lib/returns';
import { isDate } from '@/lib/inventory-rules';

const REFUND_FILTERS = new Set(['pending', 'completed', 'none']);

function identifier(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value) ? value : null;
}

function positive(params: URLSearchParams, name: string, fallback: number, max: number): number | null {
  const raw = params.get(name);
  if (raw === null || raw === '') return fallback;
  if (!/^\d{1,7}$/.test(raw)) return null;
  const value = Number(raw);
  return value >= 1 && value <= max ? value : null;
}

/** Parses the return lines, keeping the batch allocation the client sent. */
function parseLines(input: unknown): ReturnLineInput[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 100) return null;
  const lines: ReturnLineInput[] = [];
  for (const value of input) {
    if (!value || typeof value !== 'object') return null;
    const line = value as Record<string, unknown>;
    const invoiceItemId = identifier(line.invoiceItemId);
    if (!invoiceItemId) return null;
    if (typeof line.qty !== 'number' || !Number.isSafeInteger(line.qty) || line.qty < 1) return null;
    const parsed: ReturnLineInput = { invoiceItemId, qty: line.qty };
    if (typeof line.disposition === 'string') parsed.disposition = line.disposition as ReturnLineInput['disposition'];
    if (typeof line.reasonCode === 'string') parsed.reasonCode = line.reasonCode;
    if (typeof line.note === 'string' || line.note === null) parsed.note = line.note;
    if (line.allocations !== undefined) {
      if (!Array.isArray(line.allocations) || line.allocations.length > 50) return null;
      const allocations: NonNullable<ReturnLineInput['allocations']> = [];
      for (const entry of line.allocations) {
        if (!entry || typeof entry !== 'object') return null;
        const allocation = entry as Record<string, unknown>;
        const batchId = identifier(allocation.batchId);
        if (!batchId) return null;
        if (typeof allocation.qty !== 'number' || !Number.isSafeInteger(allocation.qty) || allocation.qty < 1) return null;
        allocations.push({
          batchId, qty: allocation.qty,
          ...(typeof allocation.disposition === 'string' ? { disposition: allocation.disposition as NonNullable<ReturnLineInput['allocations']>[number]['disposition'] } : {}),
        });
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
  if (!can(staff, 'return.view')) return fail('forbidden', 403);
  const params = new URL(request.url).searchParams;
  const page = positive(params, 'page', 1, 100000);
  const pageSize = positive(params, 'pageSize', 25, 100);
  if (page === null || pageSize === null) return fail('bad_query', 400);
  const filters: ReturnFilters = { page, pageSize };
  const search = params.get('q')?.trim();
  if (search) {
    if (search.length > 60) return fail('bad_query', 400);
    filters.search = search;
  }
  const invoice = params.get('invoice');
  if (invoice) {
    const invoiceId = identifier(invoice);
    if (!invoiceId) return fail('bad_query', 400);
    filters.invoiceId = invoiceId;
  }
  const from = params.get('from');
  const to = params.get('to');
  if (from) { if (!isDate(from)) return fail('bad_date', 400); filters.from = from; }
  if (to) { if (!isDate(to)) return fail('bad_date', 400); filters.to = to; }
  const refund = params.get('refund');
  if (refund) {
    if (!REFUND_FILTERS.has(refund)) return fail('bad_query', 400);
    filters.refund = refund as ReturnFilters['refund'];
  }
  return json(await listReturns(filters));
}

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'return.create')) return fail('forbidden', 403);
  const input = await body(request);
  const invoiceId = identifier(input.invoiceId);
  const lines = parseLines(input.lines);
  if (!invoiceId || !lines) return fail('bad_fields');
  if (typeof input.reasonCode !== 'string') return fail('bad_fields');
  try {
    const result = await transaction((client) => createReturn(client, {
      invoiceId,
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
