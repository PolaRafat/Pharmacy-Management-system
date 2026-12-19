/* Integration tests for the stock movement ledger: real route handlers against a
   temporary PGlite database, using the project's existing harness style. */
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import assert from 'node:assert/strict';

const project = fileURLToPath(new URL('../../', import.meta.url));
const httpPort = await new Promise((resolve, reject) => {
  const socket = createServer();
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => { const { port } = socket.address(); socket.close(() => resolve(port)); });
});
const db = await PGlite.create();
for (const file of ['schema.sql', 'seed.sql']) await db.exec(readFileSync(`${project}/db/${file}`, 'utf8'));
const password = randomBytes(16).toString('hex');
const salt = randomBytes(16).toString('hex');
const hash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
await db.query(`insert into pharmacy.users (name,email,role,password_hash) values
  ('QA pharmacist','qa@example.test','Pharmacist',$1),
  ('QA inventory','inventory@example.test','Inventory',$1),
  ('QA cashier','cashier@example.test','Cashier',$1),
  ('QA owner','owner@example.test','Owner',$1)`, [hash]);

const server = new PGLiteSocketServer({ db, maxConnections: 8, port: 0, host: '127.0.0.1' });
await server.start();
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(httpPort)], {
  cwd: project,
  env: { ...process.env, DATABASE_URL: `postgres://postgres@${server.getServerConn()}/postgres`, NEXT_TELEMETRY_DISABLED: '1' },
  stdio: ['ignore', 'ignore', 'pipe'],
});
child.stderr.on('data', (data) => process.stderr.write(data));
const host = `http://127.0.0.1:${httpPort}`;

const call = async (path, method = 'GET', payload, cookie) => {
  const response = await fetch(host + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { status: response.status, data, headers: response.headers };
};

const checks = [];
const step = async (name, run) => {
  await run();
  checks.push(name);
  console.log(`ok - ${name}`);
};

try {
  for (let i = 0; i < 60; i += 1) {
    if (await call('/api/auth/me').then((r) => r.ok || r.status === 401).catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const login = async (email) => {
    const response = await call('/api/admin/login', 'POST', { email, password });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const pharmacist = await login('qa@example.test');
  const inventory = await login('inventory@example.test');
  const cashier = await login('cashier@example.test');

  const qty = async (id) => (await db.query('select qty from pharmacy.medicines where id=$1', [id])).rows[0].qty;
  const count = async (sql) => (await db.query(sql)).rows[0].n;
  const movementRows = async (query, cookie = pharmacist) => {
    const response = await call(`/api/admin/inventory/movements?${query}`, 'GET', undefined, cookie);
    assert.equal(response.status, 200, `movements ${query}`);
    return response.data;
  };
  const balance = async () => (await db.query("select balance::float as b from pharmacy.suppliers where id='s01'")).rows[0].b;

  const opening = await count("select count(*)::int as n from pharmacy.stock_movements where movement_type='OPENING_BALANCE'");
  assert.equal(opening, 3, 'the seed opens the ledger for its three medicines');

  await step('POS sale records one movement per medicine and moves stock', async () => {
    const sale = await call('/api/admin/sales', 'POST', { items: [{ id: 'm01', qty: 2 }, { id: 'm03', qty: 1 }], payment: 'Cash' }, pharmacist);
    assert.equal(sale.status, 201);
    assert.equal(sale.data.invoice.status, 'Paid');
    assert.equal(await qty('m01'), 118);
    assert.equal(await qty('m03'), 19);
    const page = await movementRows(`referenceType=invoice&referenceId=${sale.data.invoice.id}`);
    assert.equal(page.total, 2);
    const byMedicine = new Map(page.movements.map((row) => [row.medicineId, row]));
    assert.deepEqual(
      { type: byMedicine.get('m01').type, before: byMedicine.get('m01').qtyBefore, after: byMedicine.get('m01').qtyAfter, change: byMedicine.get('m01').qtyChange },
      { type: 'POS_SALE', before: 120, after: 118, change: -2 },
    );
    assert.equal(byMedicine.get('m03').qtyAfter, 19);
    assert.equal(byMedicine.get('m01').staffName, 'QA pharmacist');
    const stored = await db.query("select status from pharmacy.invoices where id=$1", [sale.data.invoice.id]);
    assert.equal(stored.rows[0].status, 'Paid');
  });

  await step('a credit sale is written as unpaid, never paid', async () => {
    const sale = await call('/api/admin/sales', 'POST', { items: [{ id: 'm01', qty: 1 }], payment: 'Credit' }, pharmacist);
    assert.equal(sale.status, 201);
    assert.equal(sale.data.invoice.status, 'Unpaid');
    const stored = await db.query('select status, payment from pharmacy.invoices where id=$1', [sale.data.invoice.id]);
    assert.deepEqual(stored.rows[0], { status: 'Unpaid', payment: 'Credit' });
  });

  await step('insufficient stock is refused and nothing is written', async () => {
    const invoices = await count('select count(*)::int as n from pharmacy.invoices');
    const movements = await count('select count(*)::int as n from pharmacy.stock_movements');
    const before = await qty('m03');
    const sale = await call('/api/admin/sales', 'POST', { items: [{ id: 'm03', qty: 500 }], payment: 'Cash' }, pharmacist);
    assert.equal(sale.status, 409);
    assert.equal(sale.data.error, 'insufficient_stock');
    assert.equal(sale.data.items[0].available, before);
    assert.equal(await qty('m03'), before);
    assert.equal(await count('select count(*)::int as n from pharmacy.invoices'), invoices);
    assert.equal(await count('select count(*)::int as n from pharmacy.stock_movements'), movements);
  });

  await step('stock cannot go negative or take a fractional quantity', async () => {
    assert.equal((await call('/api/admin/inventory/adjustments', 'POST', { medicineId: 'm01', newQty: -1, reason: 'QA' }, pharmacist)).status, 400);
    assert.equal((await call('/api/admin/inventory/adjustments', 'POST', { medicineId: 'm01', newQty: 1.5, reason: 'QA' }, pharmacist)).status, 400);
    assert.equal((await call('/api/admin/medicines?id=m01', 'PATCH', { name: 'Demo pain relief', min: 8, qty: -5 }, pharmacist)).status, 400);
    assert.equal(await qty('m01'), 117);
  });

  await step('a manual adjustment needs a reason and records it', async () => {
    const movements = await count('select count(*)::int as n from pharmacy.stock_movements');
    const noReason = await call('/api/admin/inventory/adjustments', 'POST', { medicineId: 'm01', newQty: 130 }, pharmacist);
    assert.equal(noReason.status, 400);
    assert.equal(noReason.data.error, 'reason_required');
    assert.equal(await qty('m01'), 117);
    assert.equal(await count('select count(*)::int as n from pharmacy.stock_movements'), movements);

    const adjusted = await call('/api/admin/inventory/adjustments', 'POST', { medicineId: 'm01', newQty: 130, reason: 'جرد شهري' }, pharmacist);
    assert.equal(adjusted.status, 201);
    assert.equal(adjusted.data.changed, true);
    /* The increase goes into a new adjustment batch, so the movement records that
       batch going from 0 to the difference while the medicine reaches 130. */
    assert.equal(adjusted.data.movement.qtyBefore, 0);
    assert.equal(adjusted.data.movement.qtyAfter, 13);
    assert.equal(adjusted.data.movement.batchId !== null, true);
    assert.equal(await qty('m01'), 130);
    const page = await movementRows('type=MANUAL_ADJUSTMENT&medicineId=m01');
    assert.equal(page.total, 1);
    assert.equal(page.movements[0].reason, 'جرد شهري');
    assert.equal(page.movements[0].staffName, 'QA pharmacist');
  });

  await step('editing a medicine never changes stock silently', async () => {
    const movements = await count('select count(*)::int as n from pharmacy.stock_movements');
    const rejected = await call('/api/admin/medicines?id=m01', 'PATCH', { name: 'Should not apply', min: 8, qty: 128 }, pharmacist);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.error, 'reason_required');
    const unchanged = (await db.query('select name, qty from pharmacy.medicines where id=$1', ['m01'])).rows[0];
    assert.deepEqual(unchanged, { name: 'Demo pain relief', qty: 130 });

    const info = await call('/api/admin/medicines?id=m01', 'PATCH', { name: 'Demo pain relief updated', min: 9 }, pharmacist);
    assert.equal(info.status, 200);
    assert.equal(await qty('m01'), 130);
    assert.equal(await count('select count(*)::int as n from pharmacy.stock_movements'), movements);

    const counted = await call('/api/admin/medicines?id=m01', 'PATCH', { name: 'Demo pain relief updated', min: 9, qty: 128, reason: 'فرق جرد' }, pharmacist);
    assert.equal(counted.status, 200);
    assert.equal(await qty('m01'), 128);
    const page = await movementRows('type=MANUAL_ADJUSTMENT&medicineId=m01');
    assert.equal(page.total, 2);
  });

  let purchaseId = null;
  await step('a pending purchase changes no stock', async () => {
    const created = await call('/api/admin/purchases', 'POST', { items: [{ id: 'm02', qty: 5, batchNumber: 'B-02', expiryDate: '2027-12-31' }], supplierId: 's01' }, inventory);
    assert.equal(created.status, 201);
    assert.equal(created.data.purchase.received, false);
    purchaseId = created.data.purchase.id;
    assert.equal(await qty('m02'), 30);
    assert.equal(await balance(), 0);
    assert.equal(await count("select count(*)::int as n from pharmacy.stock_movements where movement_type='PURCHASE_RECEIVED'"), 0);
    const stored = await db.query('select status from pharmacy.purchases where id=$1', [purchaseId]);
    assert.equal(stored.rows[0].status, 'Pending');
  });

  await step('receiving a pending purchase adds stock once and records who received it', async () => {
    const received = await call(`/api/admin/purchases?id=${purchaseId}`, 'PATCH', { action: 'receive' }, inventory);
    assert.equal(received.status, 200);
    assert.equal(received.data.purchase.status, 'Received');
    assert.equal(await qty('m02'), 35);
    assert.equal(await balance(), 400);
    const page = await movementRows(`type=PURCHASE_RECEIVED&referenceType=purchase&referenceId=${purchaseId}`);
    assert.equal(page.total, 1);
    /* The movement is on the new batch, which starts empty. */
    assert.equal(page.movements[0].qtyBefore, 0);
    assert.equal(page.movements[0].qtyAfter, 5);
    assert.equal(page.movements[0].batchNumber, 'B-02');
    const stored = await db.query('select status, received_by, received_at is not null as stamped from pharmacy.purchases where id=$1', [purchaseId]);
    assert.equal(stored.rows[0].status, 'Received');
    assert.equal(stored.rows[0].stamped, true);
    assert.ok(stored.rows[0].received_by);
  });

  await step('receiving the same purchase twice is refused', async () => {
    const again = await call(`/api/admin/purchases?id=${purchaseId}`, 'PATCH', { action: 'receive' }, inventory);
    assert.equal(again.status, 409);
    assert.equal(again.data.error, 'already_received');
    assert.equal(await qty('m02'), 35);
    assert.equal(await balance(), 400);
    assert.equal(await count("select count(*)::int as n from pharmacy.stock_movements where movement_type='PURCHASE_RECEIVED'"), 1);
  });

  await step('a purchase created as received still adds stock and records it', async () => {
    const created = await call('/api/admin/purchases', 'POST', { items: [{ id: 'm02', qty: 2, batchNumber: 'B-02', expiryDate: '2027-12-31' }], supplierId: 's01', receive: true }, inventory);
    assert.equal(created.status, 201);
    assert.equal(await qty('m02'), 37);
    assert.equal(await balance(), 560);
    const page = await movementRows(`referenceType=purchase&referenceId=${created.data.purchase.id}`);
    assert.equal(page.total, 1);
    assert.equal(page.movements[0].type, 'PURCHASE_RECEIVED');
    assert.equal(page.movements[0].qtyBefore, 5);
    assert.equal(page.movements[0].qtyAfter, 7);
  });

  const register = async () => {
    const phone = '010' + String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    const response = await call('/api/auth/register', 'POST', { phone, name: 'QA customer', password: 'qa-password-1' });
    assert.equal(response.status, 201);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const customer = await register();
  let orderId = null;

  await step('accepting an online order records the movement', async () => {
    const created = await call('/api/orders', 'POST', { items: [{ id: 'local-1', qty: 2 }], payment: 'cod', address: { line1: 'QA street' } }, customer);
    assert.equal(created.status, 201);
    orderId = created.data.order.id;
    assert.equal(await qty('m01'), 128);
    const accepted = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'preparing' }, pharmacist);
    assert.equal(accepted.status, 200);
    assert.equal(accepted.data.stock, 'moved');
    assert.equal(await qty('m01'), 126);
    const page = await movementRows(`type=ONLINE_ORDER_ACCEPTED&referenceType=order&referenceId=${orderId}`);
    assert.equal(page.total, 1);
    assert.equal(page.movements[0].qtyChange, -2);
    assert.equal(page.movements[0].qtyAfter, page.movements[0].qtyBefore - 2);
    assert.equal(page.movements[0].batchId !== null, true);
    assert.equal(page.movements[0].staffName, 'QA pharmacist');
  });

  await step('cancelling restores exactly the deducted quantity, once', async () => {
    const cancelled = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'cancelled' }, pharmacist);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.stock, 'restored');
    assert.equal(await qty('m01'), 128);
    const page = await movementRows(`referenceType=order&referenceId=${orderId}`);
    assert.equal(page.total, 2);
    const restored = page.movements.find((row) => row.type === 'ONLINE_ORDER_CANCELLED');
    const taken = page.movements.find((row) => row.type === 'ONLINE_ORDER_ACCEPTED');
    assert.equal(restored.qtyChange, 2);
    assert.equal(restored.qtyAfter, restored.qtyBefore + 2);
    assert.equal(restored.batchId, taken.batchId);
    const again = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'cancelled' }, pharmacist);
    assert.equal(again.status, 200);
    assert.equal(again.data.stock, 'unchanged');
    assert.equal(await qty('m01'), 128);
    assert.equal((await movementRows(`referenceType=order&referenceId=${orderId}`)).total, 2);
  });

  await step('an order accepted before batches existed still restores its lines', async () => {
    /* The old code took stock out without recording it. After the migration such a
       medicine has one opening batch holding what is left, and the order has no
       movements, so cancelling it restores from its order lines into that batch. */
    await db.query("insert into pharmacy.medicines (id,name,cat,buy,sell,qty,min) values ('m04','Demo legacy item','skin',10,20,7,2)");
    await db.query(`insert into pharmacy.medicine_batches (id,medicine_id,batch_number,expiry_date,initial_quantity,available_quantity,unit_cost,selling_price,status)
      values ('obm04','m04','OPENING','2027-01-31',7,7,10,20,'Active')`);
    await db.query(`insert into pharmacy.stock_movements (medicine_id,movement_type,qty_change,qty_before,qty_after,reference_type,reference_id,reason)
      values ('m04','OPENING_BALANCE',7,0,7,'migration','seed','Synthetic opening balance for local development')`);
    await db.query(`insert into pharmacy.orders (id,no,customer_name,total,payment,status,stock_moved)
      values ('legacy1','ORD-9001','Legacy',60,'cod','preparing',true)`);
    await db.query("insert into pharmacy.order_items (order_id,product_id,medicine_id,name,price,qty,line_total) values ('legacy1',null,'m04','Demo legacy item',20,3,60)");
    assert.equal(await qty('m04'), 7);
    const cancelled = await call('/api/admin/orders?id=legacy1', 'PATCH', { status: 'cancelled' }, pharmacist);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.stock, 'restored');
    assert.equal(await qty('m04'), 10);
    const page = await movementRows('referenceType=order&referenceId=legacy1');
    assert.equal(page.total, 1);
    assert.equal(page.movements[0].type, 'ONLINE_ORDER_CANCELLED');
    assert.equal(page.movements[0].qtyChange, 3);
    assert.equal(page.movements[0].batchId, 'obm04');
  });

  await step('a failed movement insert rolls the whole sale back', async () => {
    const invoices = await count('select count(*)::int as n from pharmacy.invoices');
    const movements = await count('select count(*)::int as n from pharmacy.stock_movements');
    await db.exec(`create function pharmacy.qa_fail_movement() returns trigger language plpgsql as $$
      begin if new.medicine_id = 'm03' then raise exception 'QA forced movement failure'; end if; return new; end $$;
      create trigger qa_fail_movement before insert on pharmacy.stock_movements for each row execute function pharmacy.qa_fail_movement();`);
    try {
      const sale = await call('/api/admin/sales', 'POST', { items: [{ id: 'm01', qty: 1 }, { id: 'm03', qty: 1 }], payment: 'Cash' }, pharmacist);
      assert.equal(sale.status, 500);
    } finally {
      await db.exec('drop trigger if exists qa_fail_movement on pharmacy.stock_movements; drop function if exists pharmacy.qa_fail_movement();');
    }
    assert.equal(await qty('m01'), 128);
    assert.equal(await qty('m03'), 19);
    assert.equal(await count('select count(*)::int as n from pharmacy.invoices'), invoices);
    assert.equal(await count('select count(*)::int as n from pharmacy.stock_movements'), movements);
  });

  await step('one failing line aborts a multi-medicine sale', async () => {
    const before = [await qty('m01'), await qty('m03')];
    const sale = await call('/api/admin/sales', 'POST', { items: [{ id: 'm01', qty: 1 }, { id: 'm03', qty: 999 }], payment: 'Cash' }, pharmacist);
    assert.equal(sale.status, 409);
    assert.deepEqual([await qty('m01'), await qty('m03')], before);
  });

  await step('roles are enforced inside the handlers', async () => {
    assert.equal((await call('/api/admin/inventory/adjustments', 'POST', { medicineId: 'm01', newQty: 10, reason: 'QA' }, cashier)).status, 403);
    assert.equal((await call('/api/admin/sales', 'POST', { items: [{ id: 'm01', qty: 1 }], payment: 'Cash' }, inventory)).status, 403);
    assert.equal((await call('/api/admin/orders?id=' + orderId, 'PATCH', { status: 'preparing' }, inventory)).status, 403);
    assert.equal((await call('/api/admin/purchases', 'POST', { items: [{ id: 'm01', qty: 1 }], supplierId: 's01' }, cashier)).status, 403);
    assert.equal((await call(`/api/admin/purchases?id=${purchaseId}`, 'PATCH', { action: 'receive' }, cashier)).status, 403);
    assert.equal((await call('/api/admin/medicines?id=m01', 'PATCH', { name: 'QA', min: 1, qty: 10, reason: 'QA' }, cashier)).status, 403);
    assert.equal((await call('/api/admin/inventory/movements')).status, 401);
    assert.equal((await call('/api/admin/inventory/movements', 'GET', undefined, cashier)).status, 200);
    assert.equal((await call('/api/admin/inventory/movements', 'GET', undefined, inventory)).status, 200);
  });

  await step('the movement history filters and pages', async () => {
    const first = await movementRows('type=POS_SALE&pageSize=1');
    assert.equal(first.movements.length, 1);
    assert.equal(first.pageSize, 1);
    assert.ok(first.total >= 2);
    assert.ok(first.pages >= 2);
    const second = await movementRows('type=POS_SALE&pageSize=1&page=2');
    assert.notEqual(second.movements[0].id, first.movements[0].id);

    const medicine = await movementRows('medicineId=m01&pageSize=100');
    assert.ok(medicine.total >= 3);
    assert.ok(medicine.movements.every((row) => row.medicineId === 'm01'));

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    const dated = await movementRows(`from=${today}&to=${today}&pageSize=100`);
    assert.equal(dated.total, (await movementRows('pageSize=100')).total);
    const older = await movementRows('to=2026-01-01&pageSize=100');
    assert.equal(older.total, 0);

    assert.equal((await call('/api/admin/inventory/movements?pageSize=500', 'GET', undefined, pharmacist)).status, 400);
    assert.equal((await call('/api/admin/inventory/movements?from=2026-12-19&to=2026-12-01', 'GET', undefined, pharmacist)).status, 400);
    assert.equal((await call('/api/admin/inventory/movements?type=NOPE', 'GET', undefined, pharmacist)).status, 400);
  });

  await step('every medicine quantity equals the sum of its movements and its batches', async () => {
    const drift = await db.query(`select m.id, m.qty, coalesce(sum(s.qty_change),0)::int as moved
        from pharmacy.medicines m left join pharmacy.stock_movements s on s.medicine_id = m.id
       group by m.id, m.qty having m.qty <> coalesce(sum(s.qty_change),0)::int order by m.id`);
    assert.deepEqual(drift.rows, []);
    const batchDrift = await db.query(`select m.id, m.qty, coalesce(sum(b.available_quantity),0)::int as batched
        from pharmacy.medicines m left join pharmacy.medicine_batches b on b.medicine_id = m.id and b.status <> 'Withdrawn'
       group by m.id, m.qty having m.qty <> coalesce(sum(b.available_quantity),0)::int order by m.id`);
    assert.deepEqual(batchDrift.rows, []);
    const orphaned = await db.query(`select count(*)::int as n from pharmacy.stock_movements s
       where s.reference_type = 'invoice' and not exists (select 1 from pharmacy.invoices i where i.id = s.reference_id)`);
    assert.equal(orphaned.rows[0].n, 0);
  });

  console.log(JSON.stringify({ checks: checks.length, passed: checks, stockM01: await qty('m01'), stockM02: await qty('m02'), stockM03: await qty('m03') }));
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 750));
  await server.stop();
  await db.close();
}
