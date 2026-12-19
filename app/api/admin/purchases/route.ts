import { transaction } from '@/lib/db';
import { body, fail, json } from '@/lib/http';
import { inventoryFailure } from '@/lib/inventory';
import { receiveLine } from '@/lib/batches';
import { isDate, validateBatchNumber, validateDate, validateMoney, validateOptionalDate } from '@/lib/inventory-rules';
import { round2 } from '@/lib/orders';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

/** Purchases that can still be received into stock. */
const RECEIVABLE = ['Pending', 'Partially received'];

interface PurchaseLine {
  medicineId: string;
  qty: number;
  batchNumber: string | null;
  expiryDate: string | null;
  manufactureDate: string | null;
  cost: number | null;
}

/** Parses purchase lines, which may repeat a medicine when it arrives in several batches. */
function parseLines(input: unknown): PurchaseLine[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 100) return null;
  const merged = new Map<string, PurchaseLine>();
  for (const value of input) {
    if (!value || typeof value !== 'object') return null;
    const line = value as Record<string, unknown>;
    if (typeof line.id !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(line.id)) return null;
    if (typeof line.qty !== 'number' || !Number.isSafeInteger(line.qty) || line.qty < 1 || line.qty > 999) return null;
    let batchNumber: string | null = null;
    let expiryDate: string | null = null;
    let manufactureDate: string | null = null;
    let cost: number | null = null;
    try {
      batchNumber = line.batchNumber === undefined || line.batchNumber === null || line.batchNumber === ''
        ? null : validateBatchNumber(line.batchNumber);
      expiryDate = line.expiryDate === undefined || line.expiryDate === null || line.expiryDate === ''
        ? null : validateDate(line.expiryDate, 'expiryDate');
      manufactureDate = validateOptionalDate(line.manufactureDate ?? null, 'manufactureDate');
      cost = line.cost === undefined || line.cost === null || line.cost === ''
        ? null : validateMoney(line.cost, 'cost');
    } catch {
      return null;
    }
    const key = `${line.id}|${batchNumber ?? ''}`;
    const existing = merged.get(key);
    if (existing) {
      if (existing.cost !== cost || existing.expiryDate !== expiryDate) return null;
      existing.qty += line.qty;
      if (existing.qty > 999) return null;
    } else {
      merged.set(key, { medicineId: line.id, qty: line.qty, batchNumber, expiryDate, manufactureDate, cost });
    }
  }
  return [...merged.values()];
}

export async function POST(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'medicine.create')) return fail('forbidden',403);
  const input = await body(request);
  const lines = parseLines(input.items);
  const supplier = typeof input.supplierId === 'string' && input.supplierId.length < 60 ? input.supplierId : null;
  const received = input.receive === true;
  const expected = typeof input.expected === 'string' && input.expected.length ? input.expected : null;
  if (!lines || !supplier) return fail('bad_fields');
  if (expected && !isDate(expected)) return fail('bad_date');
  /* A pending order may be written before the lot arrives, but receiving needs the
     batch number and expiry of every line. */
  if (received && lines.some((line) => !line.batchNumber || !line.expiryDate)) {
    return fail('batch_details_required', 400, { items: lines.filter((line) => !line.batchNumber || !line.expiryDate).map((line) => line.medicineId) });
  }
  try {
    return await transaction(async (client) => {
      const { rows: stock } = await client.query<{ id:string; name:string; buy:number }>(
        'select id,name,buy::float from pharmacy.medicines where id=any($1) and active order by id for update',[lines.map((line) => line.medicineId)]);
      const map = new Map(stock.map((row) => [row.id,row]));
      const { rowCount } = await client.query('select id from pharmacy.suppliers where id=$1',[supplier]);
      if (!rowCount || lines.some((line) => !map.has(line.medicineId))) return fail('not_found',404);
      const costs = lines.map((line) => ({ ...line, name: (map.get(line.medicineId) as { name: string }).name, unitCost: line.cost ?? (map.get(line.medicineId) as { buy: number }).buy }));
      const total = round2(costs.reduce((sum,line) => sum + line.qty * line.unitCost,0));
      const { rows: [seq] } = await client.query<{n:string}>("select nextval('pharmacy.invoice_no_seq')::text as n");
      if (!seq) throw new Error('Cannot number purchase');
      const id = `po${seq.n}`, no = `PO-${seq.n}`;
      await client.query('insert into pharmacy.purchases (id,no,supplier_id,expected,status,total,received_at,received_by) values ($1,$2,$3,$4,$5,$6,$7,$8)',
        [id,no,supplier,expected,received ? 'Received' : 'Pending',total,received ? new Date() : null,received ? staff.id : null]);
      for (const line of costs) {
        await client.query(`insert into pharmacy.purchase_items
            (purchase_id,medicine_id,name,qty,cost,batch_number,expiry_date,manufacture_date)
          values ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [id,line.medicineId,line.name,line.qty,line.unitCost,line.batchNumber,line.expiryDate,line.manufactureDate]);
      }
      /* A pending purchase changes no stock. Receiving it, now or later, is the only
         step that creates the batches, adds the quantities and records the movements. */
      if (received) {
        for (const line of costs) {
          await receiveLine(client, {
            medicineId: line.medicineId,
            qty: line.qty,
            batchNumber: line.batchNumber as string,
            expiryDate: line.expiryDate as string,
            manufactureDate: line.manufactureDate,
            unitCost: line.unitCost,
            sellingPrice: null,
            supplierId: supplier,
            purchaseId: id,
          }, { type: 'PURCHASE_RECEIVED', reference: { type: 'purchase', id }, reason: `Purchase ${no}`, userId: staff.id });
        }
        await client.query('update pharmacy.suppliers set balance=balance+$2,last_order=current_date where id=$1',[supplier,total]);
      }
      await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('stock',$1,$2)",[`${no} ${received ? 'received' : 'created'}`,`${no} ${received ? 'تم الاستلام' : 'تم الإنشاء'}`]);
      return json({ purchase: { id, no, total, received } },201);
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    if (error && typeof error === 'object' && 'code' in error && (error.code === '22008' || error.code === '22007')) return fail('bad_date');
    throw error;
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'medicine.create')) return fail('forbidden', 403);
  const id = new URL(request.url).searchParams.get('id');
  const input = await body(request);
  if (!id || id.length > 60 || input.action !== 'receive') return fail('bad_request');
  try {
    return await transaction(async (client) => {
      const { rows: [purchase] } = await client.query<{ id:string; no:string; supplier_id:string | null; status:string; total:number }>(
        'select id,no,supplier_id,status,total::float from pharmacy.purchases where id=$1 for update',[id]);
      if (!purchase) return fail('not_found',404);
      if (purchase.status === 'Received') return fail('already_received',409);
      if (!RECEIVABLE.includes(purchase.status)) return fail('invalid_status',409);
      const { rows: items } = await client.query<{
        id: string; medicine_id:string | null; qty:number; cost:number; batch_number:string | null;
        expiry_date:string | null; manufacture_date:string | null;
      }>(`select id::text as id, medicine_id, qty, cost::float as cost, batch_number,
             expiry_date::text as expiry_date, manufacture_date::text as manufacture_date
            from pharmacy.purchase_items where purchase_id=$1 order by id`,[id]);
      const incomplete = items.filter((item) => !item.medicine_id || !item.batch_number || !item.expiry_date);
      if (incomplete.length) {
        return fail('batch_details_required', 400, { items: incomplete.map((item) => item.id) });
      }
      for (const item of items) {
        await receiveLine(client, {
          medicineId: item.medicine_id as string,
          qty: item.qty,
          batchNumber: item.batch_number as string,
          expiryDate: item.expiry_date as string,
          manufactureDate: item.manufacture_date,
          unitCost: item.cost,
          sellingPrice: null,
          supplierId: purchase.supplier_id,
          purchaseId: id,
        }, { type: 'PURCHASE_RECEIVED', reference: { type: 'purchase', id }, reason: `Purchase ${purchase.no}`, userId: staff.id });
      }
      await client.query("update pharmacy.purchases set status='Received', received_at=now(), received_by=$2 where id=$1",[id,staff.id]);
      if (purchase.supplier_id) {
        await client.query('update pharmacy.suppliers set balance=balance+$2,last_order=current_date where id=$1',[purchase.supplier_id,purchase.total]);
      }
      await client.query("insert into pharmacy.activity (kind,text_en,text_ar) values ('stock',$1,$2)",[`${purchase.no} received`,`${purchase.no} تم الاستلام`]);
      return json({ purchase: { id: purchase.id, no: purchase.no, status: 'Received', total: purchase.total, received: true } });
    });
  } catch (error) {
    const failure = inventoryFailure(error);
    if (failure) return fail(failure.error, failure.status, failure.extra ?? {});
    throw error;
  }
}
