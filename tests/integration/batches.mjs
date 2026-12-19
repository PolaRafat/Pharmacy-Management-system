/* Phase 2 integration tests: batches, FEFO allocation and expiry, against a
   temporary PGlite database using the project's existing harness style. */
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

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const shift = (days) => {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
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
  const owner = await login('owner@example.test');

  const qty = async (id) => (await db.query('select qty from pharmacy.medicines where id=$1', [id])).rows[0]?.qty ?? null;
  const count = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;
  const batchesOf = async (medicineId, cookie = pharmacist) => {
    const response = await call(`/api/admin/batches?medicineId=${encodeURIComponent(medicineId)}&pageSize=100`, 'GET', undefined, cookie);
    assert.equal(response.status, 200);
    return new Map(response.data.batches.map((batch) => [batch.batchNumber, batch]));
  };
  const createMedicine = async (name) => {
    const response = await call('/api/admin/medicines', 'POST', { name, qty: 0, min: 0, buy: 10, sell: 20 }, owner);
    assert.equal(response.status, 201);
    return response.data.id;
  };
  const addBatch = async (medicineId, batchNumber, expiryDate, quantity, unitCost = 5) => {
    const response = await call('/api/admin/batches', 'POST', {
      medicineId, batchNumber, expiryDate, quantity, unitCost, reason: 'QA opening batch',
    }, pharmacist);
    assert.equal(response.status, 201, `batch ${batchNumber}: ${JSON.stringify(response.data)}`);
    return response.data.batch.id;
  };
  const sell = async (items, cookie = pharmacist, payment = 'Cash') =>
    call('/api/admin/sales', 'POST', { items, payment }, cookie);

  await step('seeded stock has opening batches that add up', async () => {
    const drift = await db.query(`select m.id from pharmacy.medicines m
        left join pharmacy.medicine_batches b on b.medicine_id = m.id
       group by m.id, m.qty having m.qty <> coalesce(sum(b.available_quantity) filter (where b.status <> 'Withdrawn'), 0)`);
    assert.deepEqual(drift.rows, []);
    assert.equal(await count("select count(*)::int as n from pharmacy.medicines m where not exists (select 1 from pharmacy.medicine_batches b where b.medicine_id = m.id)"), 0);
  });

  const fefoId = await createMedicine('QA FEFO item');
  let firstBatch = null;

  await step('a batch is created with its quantity, expiry and movement', async () => {
    firstBatch = await addBatch(fefoId, 'B1', '2027-03-31', 10, 7);
    const batches = await batchesOf(fefoId);
    const batch = batches.get('B1');
    assert.equal(batch.availableQuantity, 10);
    assert.equal(batch.expiryDate, '2027-03-31');
    assert.equal(batch.unitCost, 7);
    assert.equal(await qty(fefoId), 10);
    const detail = await call(`/api/admin/batches/${firstBatch}`, 'GET', undefined, pharmacist);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.batch.batchNumber, 'B1');
    assert.equal(detail.data.movements.length, 1);
    assert.equal(detail.data.movements[0].type, 'OPENING_BALANCE');
    assert.equal(detail.data.movements[0].qtyAfter, 10);
  });

  await step('invalid batch input is refused', async () => {
    const bad = async (payload) => (await call('/api/admin/batches', 'POST', { medicineId: fefoId, reason: 'QA batch', unitCost: 1, ...payload }, pharmacist)).status;
    assert.equal(await bad({ batchNumber: 'X1', expiryDate: '31/03/2027', quantity: 5 }), 400);
    assert.equal(await bad({ batchNumber: 'X2', expiryDate: '2027-02-30', quantity: 5 }), 400);
    assert.equal(await bad({ batchNumber: 'X3', expiryDate: '2027-03-31', quantity: 0 }), 400);
    assert.equal(await bad({ batchNumber: 'X4', expiryDate: '2027-03-31', quantity: -5 }), 400);
    assert.equal(await bad({ batchNumber: '', expiryDate: '2027-03-31', quantity: 5 }), 400);
    assert.equal(await bad({ batchNumber: 'X5', expiryDate: '2027-03-31', quantity: 5, manufactureDate: '2027-04-01' }), 400);
    assert.equal(await qty(fefoId), 10);
  });

  await step('a duplicate batch number is refused for the same medicine only', async () => {
    const duplicate = await call('/api/admin/batches', 'POST', {
      medicineId: fefoId, batchNumber: 'B1', expiryDate: '2027-03-31', quantity: 4, unitCost: 5, reason: 'QA batch',
    }, pharmacist);
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.data));
    assert.equal(duplicate.data.error, 'batch_exists');
    assert.equal(await qty(fefoId), 10);
    const other = await createMedicine('QA other item');
    await addBatch(other, 'B1', '2027-05-31', 2);
    assert.equal((await batchesOf(other)).get('B1').availableQuantity, 2);
  });

  await step('FEFO sells the earliest expiring batch first, across batches', async () => {
    await addBatch(fefoId, 'B2', '2027-06-30', 25);
    await addBatch(fefoId, 'B3', '2027-12-31', 40);
    assert.equal(await qty(fefoId), 75);
    const sale = await sell([{ id: fefoId, qty: 18 }]);
    assert.equal(sale.status, 201);
    const batches = await batchesOf(fefoId);
    assert.deepEqual([batches.get('B1').availableQuantity, batches.get('B2').availableQuantity, batches.get('B3').availableQuantity], [0, 17, 40]);
    assert.equal(await qty(fefoId), 57);
    const movements = await call(`/api/admin/inventory/movements?referenceType=invoice&referenceId=${sale.data.invoice.id}`, 'GET', undefined, pharmacist);
    assert.equal(movements.data.total, 2);
    const byBatch = new Map(movements.data.movements.map((row) => [row.batchNumber, row]));
    assert.deepEqual([byBatch.get('B1').qtyChange, byBatch.get('B2').qtyChange], [-10, -8]);
    assert.equal(byBatch.get('B1').qtyAfter, 0);
    assert.equal(byBatch.get('B2').qtyAfter, 17);
  });

  await step('expired batches are never sold and never allocated', async () => {
    const expiredId = await addBatch(fefoId, 'B0', shift(-1), 5);
    assert.equal(expiredId.length > 0, true);
    const sale = await sell([{ id: fefoId, qty: 18 }]);
    assert.equal(sale.status, 201);
    const batches = await batchesOf(fefoId);
    assert.equal(batches.get('B0').availableQuantity, 5);
    assert.equal(batches.get('B2').availableQuantity, 0);
    assert.equal(batches.get('B3').availableQuantity, 39);
    const movements = await call(`/api/admin/inventory/movements?referenceType=invoice&referenceId=${sale.data.invoice.id}`, 'GET', undefined, pharmacist);
    assert.equal(movements.data.movements.every((row) => row.batchNumber !== 'B0'), true);

    const onlyExpired = await createMedicine('QA expired only');
    await addBatch(onlyExpired, 'E1', shift(-3), 5);
    const refused = await sell([{ id: onlyExpired, qty: 1 }]);
    assert.equal(refused.status, 409);
    assert.equal(refused.data.error, 'insufficient_stock');
    assert.equal(refused.data.items[0].available, 0);
    assert.equal(await qty(onlyExpired), 5);
  });

  await step('insufficient sellable stock fails without partial deduction', async () => {
    const mixed = await createMedicine('QA mixed stock');
    await addBatch(mixed, 'M1', shift(60), 3);
    await addBatch(mixed, 'M2', shift(-10), 10);
    const invoices = await count('select count(*)::int as n from pharmacy.invoices');
    const movements = await count('select count(*)::int as n from pharmacy.stock_movements');
    const refused = await sell([{ id: mixed, qty: 5 }]);
    assert.equal(refused.status, 409);
    const batches = await batchesOf(mixed);
    assert.equal(batches.get('M1').availableQuantity, 3);
    assert.equal(batches.get('M2').availableQuantity, 10);
    assert.equal(await count('select count(*)::int as n from pharmacy.invoices'), invoices);
    assert.equal(await count('select count(*)::int as n from pharmacy.stock_movements'), movements);
  });

  let multiPurchase = null;
  await step('one purchase can hold two batches of the same medicine', async () => {
    const before = await qty('m03');
    const created = await call('/api/admin/purchases', 'POST', {
      supplierId: 's01',
      items: [
        { id: 'm03', qty: 6, batchNumber: 'P-A', expiryDate: shift(120), cost: 48 },
        { id: 'm03', qty: 4, batchNumber: 'P-B', expiryDate: shift(400), cost: 52 },
      ],
    }, inventory);
    assert.equal(created.status, 201);
    multiPurchase = created.data.purchase.id;
    assert.equal(await qty('m03'), before);
    assert.equal((await batchesOf('m03')).has('P-A'), false);
    assert.equal(created.data.purchase.total, 6 * 48 + 4 * 52);

    const received = await call(`/api/admin/purchases?id=${multiPurchase}`, 'PATCH', { action: 'receive' }, inventory);
    assert.equal(received.status, 200);
    assert.equal(await qty('m03'), before + 10);
    const batches = await batchesOf('m03');
    assert.equal(batches.get('P-A').availableQuantity, 6);
    assert.equal(batches.get('P-A').expiryDate, shift(120));
    assert.equal(batches.get('P-A').unitCost, 48);
    assert.equal(batches.get('P-A').supplierName, 'Demo supplier');
    assert.equal(batches.get('P-A').purchaseNo !== null, true);
    assert.equal(batches.get('P-B').availableQuantity, 4);
    const again = await call(`/api/admin/purchases?id=${multiPurchase}`, 'PATCH', { action: 'receive' }, inventory);
    assert.equal(again.status, 409);
    assert.equal(await qty('m03'), before + 10);
    /* Each delivery now points its movements at its own receipt record. */
    assert.equal(await count("select count(*)::int as n from pharmacy.stock_movements m join pharmacy.purchase_receipts r on r.id = m.reference_id where m.movement_type='PURCHASE_RECEIVED' and r.purchase_id=$1", [multiPurchase]), 2);
  });

  await step('a purchase without batch details cannot be received', async () => {
    const created = await call('/api/admin/purchases', 'POST', { supplierId: 's01', items: [{ id: 'm02', qty: 3 }] }, inventory);
    assert.equal(created.status, 201);
    const receive = await call(`/api/admin/purchases?id=${created.data.purchase.id}`, 'PATCH', { action: 'receive' }, inventory);
    assert.equal(receive.status, 400);
    assert.equal(receive.data.error, 'batch_details_required');
    const direct = await call('/api/admin/purchases', 'POST', {
      supplierId: 's01', receive: true, items: [{ id: 'm02', qty: 3 }],
    }, inventory);
    assert.equal(direct.status, 400);
    assert.equal(direct.data.error, 'batch_details_required');
    assert.equal(await qty('m02'), 30);
  });

  const customer = await (async () => {
    const phone = '010' + String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    const response = await call('/api/auth/register', 'POST', { phone, name: 'QA customer', password: 'qa-password-1' });
    assert.equal(response.status, 201);
    return response.headers.get('set-cookie').split(';')[0];
  })();
  let orderId = null;

  await step('accepting an order takes the earliest expiring batch and cancellation returns it', async () => {
    const created = await call('/api/orders', 'POST', { items: [{ id: 'local-3', qty: 3 }], payment: 'cod', address: { line1: 'QA street' } }, customer);
    assert.equal(created.status, 201);
    orderId = created.data.order.id;
    const before = await batchesOf('m03');
    const accepted = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'preparing' }, pharmacist);
    assert.equal(accepted.status, 200);
    const afterAccept = await batchesOf('m03');
    assert.equal(afterAccept.get('P-A').availableQuantity, before.get('P-A').availableQuantity - 3);
    assert.equal(afterAccept.get('P-B').availableQuantity, before.get('P-B').availableQuantity);
    const taken = await call(`/api/admin/inventory/movements?referenceType=order&referenceId=${orderId}`, 'GET', undefined, pharmacist);
    assert.equal(taken.data.total, 1);
    assert.equal(taken.data.movements[0].batchNumber, 'P-A');

    const repeated = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'preparing' }, pharmacist);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.data.stock, 'unchanged');
    assert.equal((await batchesOf('m03')).get('P-A').availableQuantity, before.get('P-A').availableQuantity - 3);

    const cancelled = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'cancelled' }, pharmacist);
    assert.equal(cancelled.status, 200);
    const afterCancel = await batchesOf('m03');
    assert.equal(afterCancel.get('P-A').availableQuantity, before.get('P-A').availableQuantity);
    const restored = await call(`/api/admin/inventory/movements?referenceType=order&referenceId=${orderId}`, 'GET', undefined, pharmacist);
    assert.equal(restored.data.total, 2);
    const back = restored.data.movements.find((row) => row.type === 'ONLINE_ORDER_CANCELLED');
    assert.equal(back.batchNumber, 'P-A');
    assert.equal(back.qtyChange, 3);

    const again = await call(`/api/admin/orders?id=${orderId}`, 'PATCH', { status: 'cancelled' }, pharmacist);
    assert.equal(again.status, 200);
    assert.equal((await batchesOf('m03')).get('P-A').availableQuantity, before.get('P-A').availableQuantity);
  });

  const expiryId = await createMedicine('QA expiry item');
  await step('expiry buckets, filters and the summary are correct', async () => {
    const before = await call('/api/admin/batches/summary', 'GET', undefined, pharmacist);
    assert.equal(before.status, 200);
    await addBatch(expiryId, 'E-OLD', shift(-2), 4, 10);
    await addBatch(expiryId, 'E-20', shift(20), 2, 20);
    await addBatch(expiryId, 'E-50', shift(50), 3, 30);
    await addBatch(expiryId, 'E-80', shift(80), 1, 40);

    const after = (await call('/api/admin/batches/summary', 'GET', undefined, pharmacist)).data;
    assert.equal(after.expiredBatches - before.data.expiredBatches, 1);
    assert.equal(after.expiredUnits - before.data.expiredUnits, 4);
    assert.equal(after.expiredValue - before.data.expiredValue, 40);
    assert.equal(after.d30Batches - before.data.d30Batches, 1);
    assert.equal(after.d60Batches - before.data.d60Batches, 2);
    assert.equal(after.d90Batches - before.data.d90Batches, 3);
    assert.equal(after.totalUnits - before.data.totalUnits, 10);
    assert.equal(after.totalValue - before.data.totalValue, 4 * 10 + 2 * 20 + 3 * 30 + 1 * 40);

    const filter = async (expiry) => {
      const response = await call(`/api/admin/batches?medicineId=${expiryId}&expiry=${expiry}&pageSize=50`, 'GET', undefined, pharmacist);
      assert.equal(response.status, 200);
      return response.data.batches.map((batch) => batch.batchNumber).sort();
    };
    assert.deepEqual(await filter('expired'), ['E-OLD']);
    assert.deepEqual(await filter('d30'), ['E-20']);
    assert.deepEqual(await filter('d60'), ['E-20', 'E-50']);
    assert.deepEqual(await filter('d90'), ['E-20', 'E-50', 'E-80']);
    const unknown = await call('/api/admin/batches?medicineId=m01&expiry=unknown&pageSize=50', 'GET', undefined, pharmacist);
    assert.deepEqual(unknown.data.batches.map((batch) => batch.batchNumber), ['OPENING']);
    const search = await call('/api/admin/batches?search=E-50&pageSize=50', 'GET', undefined, pharmacist);
    assert.deepEqual(search.data.batches.map((batch) => batch.batchNumber), ['E-50']);
    const badFilter = await call('/api/admin/batches?expiry=whenever', 'GET', undefined, pharmacist);
    assert.equal(badFilter.status, 400);
  });

  await step('writing off an expired batch keeps the batch and its history', async () => {
    const batches = await batchesOf(expiryId);
    const batch = batches.get('E-OLD');
    const before = await qty(expiryId);
    const writeOff = await call(`/api/admin/batches/${batch.id}/write-off`, 'POST', { qty: 4, reason: 'منتهي الصلاحية' }, pharmacist);
    assert.equal(writeOff.status, 200);
    assert.equal(writeOff.data.remaining, 0);
    const stored = await db.query('select available_quantity, status from pharmacy.medicine_batches where id=$1', [batch.id]);
    assert.deepEqual(stored.rows[0], { available_quantity: 0, status: 'Withdrawn' });
    assert.equal(await qty(expiryId), before - 4);
    const detail = await call(`/api/admin/batches/${batch.id}`, 'GET', undefined, pharmacist);
    assert.equal(detail.data.movements[0].type, 'STOCK_CORRECTION');
    assert.equal(detail.data.movements[0].qtyChange, -4);
    assert.equal(detail.data.movements[0].reason, 'منتهي الصلاحية');
    const tooMuch = await call(`/api/admin/batches/${batch.id}/write-off`, 'POST', { qty: 1, reason: 'QA batch' }, pharmacist);
    assert.equal(tooMuch.status, 409);
  });

  await step('batch permissions are enforced inside the handlers', async () => {
    const body = { medicineId: expiryId, batchNumber: 'C-1', expiryDate: shift(200), quantity: 1, unitCost: 1, reason: 'QA batch' };
    assert.equal((await call('/api/admin/batches', 'POST', body, cashier)).status, 403);
    assert.equal((await call(`/api/admin/batches/${firstBatch}/write-off`, 'POST', { qty: 1, reason: 'QA batch' }, cashier)).status, 403);
    assert.equal((await call('/api/admin/inventory/adjustments', 'POST', { batchId: firstBatch, newQty: 5, reason: 'QA batch' }, cashier)).status, 403);
    assert.equal((await call('/api/admin/batches')).status, 401);
    assert.equal((await call('/api/admin/batches', 'GET', undefined, cashier)).status, 200);
    const created = await call('/api/admin/batches', 'POST', body, inventory);
    assert.equal(created.status, 201);
  });

  await step('a batch adjustment changes that batch and the medicine total', async () => {
    const before = await batchesOf(expiryId);
    const target = before.get('E-50');
    const medicineBefore = await qty(expiryId);
    const adjusted = await call('/api/admin/inventory/adjustments', 'POST', { batchId: target.id, newQty: 1, reason: 'جرد' }, pharmacist);
    assert.equal(adjusted.status, 201);
    assert.equal(adjusted.data.movement.qtyBefore, 3);
    assert.equal(adjusted.data.movement.qtyAfter, 1);
    assert.equal((await batchesOf(expiryId)).get('E-50').availableQuantity, 1);
    assert.equal(await qty(expiryId), medicineBefore - 2);
    const noReason = await call('/api/admin/inventory/adjustments', 'POST', { batchId: target.id, newQty: 2 }, pharmacist);
    assert.equal(noReason.status, 400);
    assert.equal(noReason.data.error, 'reason_required');
  });

  await step('movement history can be filtered by batch', async () => {
    const batch = (await batchesOf(expiryId)).get('E-50');
    const response = await call(`/api/admin/inventory/movements?batchId=${batch.id}&pageSize=50`, 'GET', undefined, pharmacist);
    assert.equal(response.status, 200);
    assert.ok(response.data.total >= 2);
    assert.equal(response.data.movements.every((row) => row.batchId === batch.id), true);
    assert.equal(response.data.movements.every((row) => row.batchNumber === 'E-50'), true);
  });

  await step('every medicine still equals its batches and its movements', async () => {
    const batchDrift = await db.query(`select m.id from pharmacy.medicines m
        left join pharmacy.medicine_batches b on b.medicine_id = m.id and b.status <> 'Withdrawn'
       group by m.id, m.qty having m.qty <> coalesce(sum(b.available_quantity),0)::int`);
    assert.deepEqual(batchDrift.rows, []);
    const ledgerDrift = await db.query(`select m.id from pharmacy.medicines m
        left join pharmacy.stock_movements s on s.medicine_id = m.id
       group by m.id, m.qty having m.qty <> coalesce(sum(s.qty_change),0)::int`);
    assert.deepEqual(ledgerDrift.rows, []);
    const negative = await db.query('select id from pharmacy.medicine_batches where available_quantity < 0');
    assert.deepEqual(negative.rows, []);
  });

  console.log(JSON.stringify({ checks: checks.length, passed: checks }));
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 750));
  await server.stop();
  await db.close();
}
