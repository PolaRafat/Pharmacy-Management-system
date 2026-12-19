/* Phase 4 integration tests: reports, staff management and the read-only supplier
   review, against a temporary PGlite database using the project's harness style. */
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
  ('QA cashier','cashier@example.test','Cashier',$1),
  ('QA inventory','inventory@example.test','Inventory',$1),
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
  return { status: response.status, data, text, headers: response.headers };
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
  const login = async (email, pass = password) => {
    const response = await call('/api/admin/login', 'POST', { email, password: pass });
    assert.equal(response.status, 200, `login ${email}: ${JSON.stringify(response.data)}`);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const pharmacist = await login('qa@example.test');
  const cashier = await login('cashier@example.test');
  const owner = await login('owner@example.test');

  const createMedicine = async (name) => {
    const response = await call('/api/admin/medicines', 'POST', { name, qty: 0, min: 0, buy: 10, sell: 40 }, owner);
    assert.equal(response.status, 201);
    return response.data.id;
  };
  const addBatch = async (medicineId, batchNumber, expiryDate, quantity, unitCost) => {
    const response = await call('/api/admin/batches', 'POST', { medicineId, batchNumber, expiryDate, quantity, unitCost, reason: 'QA report batch' }, pharmacist);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data.batch.id;
  };
  const sell = async (items, payment = 'Cash', cookie = pharmacist) =>
    call('/api/admin/sales', 'POST', { items, payment }, cookie);

  const itemId = await createMedicine('QA report item');
  await addBatch(itemId, 'RPT-1', shift(200), 10, 25);

  await step('a cash sale appears in today\'s sales report with its revenue and average', async () => {
    const sale = await sell([{ id: itemId, qty: 3 }]);
    assert.equal(sale.status, 201, JSON.stringify(sale.data));
    const report = await call('/api/admin/reports/sales?range=today', 'GET', undefined, pharmacist);
    assert.equal(report.status, 200);
    assert.equal(report.data.totals.count, 1);
    assert.equal(report.data.totals.revenue, sale.data.invoice.total);
    assert.equal(report.data.totals.cash, sale.data.invoice.total);
    assert.equal(report.data.totals.credit, 0);
    assert.equal(report.data.totals.average, sale.data.invoice.total);
    assert.equal(report.data.rows.length, 1);
    assert.equal(report.data.rows[0].bucket, today);
  });

  await step('profit uses the cost of the batch the sale took', async () => {
    const report = await call('/api/admin/reports/profit?range=today', 'GET', undefined, pharmacist);
    assert.equal(report.status, 200);
    /* 3 units at 25 cost = 75, sold at 40 each plus 14% VAT. */
    assert.equal(report.data.totals.cost, 75);
    assert.equal(report.data.totals.revenue, 136.8);
    assert.equal(report.data.totals.profit, 61.8);
    assert.equal(report.data.totals.unknownCost, 0);
  });

  await step('a credit sale is reported as credit, not as cash', async () => {
    const credit = await sell([{ id: itemId, qty: 1 }], 'Credit');
    assert.equal(credit.status, 201);
    const report = await call('/api/admin/reports/sales?range=today', 'GET', undefined, pharmacist);
    assert.equal(report.data.totals.count, 2);
    assert.equal(report.data.totals.credit, credit.data.invoice.total);
    assert.equal(report.data.totals.cash, 136.8);
  });

  await step('a return reduces net sales and reverses its own cost', async () => {
    const invoiceId = (await db.query("select id from pharmacy.invoices where payment='Cash' order by created_at desc limit 1")).rows[0].id;
    const line = (await db.query('select id::text as id from pharmacy.invoice_items where invoice_id=$1 limit 1', [invoiceId])).rows[0];
    const created = await call('/api/admin/returns', 'POST', {
      invoiceId, reasonCode: 'changed_mind', lines: [{ invoiceItemId: line.id, qty: 1, disposition: 'resellable' }],
    }, pharmacist);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const sales = await call('/api/admin/reports/sales?range=today', 'GET', undefined, pharmacist);
    assert.equal(sales.data.totals.returned, created.data.return.total);
    assert.equal(sales.data.totals.net, 136.8 + 45.6 - created.data.return.total);
    const profit = await call('/api/admin/reports/profit?range=today', 'GET', undefined, pharmacist);
    /* Four units left the shelf at 25 each, and the one that came back took its 25 with it. */
    assert.equal(profit.data.totals.cost, 75);
  });

  await step('a custom range in the past reports nothing', async () => {
    const past = await call(`/api/admin/reports/sales?range=custom&from=${shift(-30)}&to=${shift(-20)}`, 'GET', undefined, pharmacist);
    assert.equal(past.status, 200);
    assert.equal(past.data.totals.count, 0);
    assert.equal(past.data.totals.revenue, 0);
    /* Every day in the range is present, with zeros on the quiet ones. */
    assert.equal(past.data.rows.length, 11);
    assert.equal(past.data.rows.every((row) => row.revenue === 0 && row.count === 0), true);
    const backwards = await call(`/api/admin/reports/sales?range=custom&from=${shift(1)}&to=${shift(-1)}`, 'GET', undefined, pharmacist);
    assert.equal(backwards.status, 400);
    const nonsense = await call('/api/admin/reports/sales?range=custom&from=2026-02-30&to=2026-03-01', 'GET', undefined, pharmacist);
    assert.equal(nonsense.status, 400);
  });

  await step('the sales CSV downloads with a header and the totals row', async () => {
    const csv = await call('/api/admin/reports/sales?range=today&format=csv', 'GET', undefined, pharmacist);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(csv.text, /الفترة/);
    assert.match(csv.text, /الإجمالي/);
  });

  await step('inventory valuation uses batch cost and keeps expired stock apart', async () => {
    const before = await call('/api/admin/reports/inventory?range=today', 'GET', undefined, pharmacist);
    assert.equal(before.status, 200);
    await addBatch(itemId, 'RPT-EXPIRED', shift(-5), 4, 30);
    const after = await call('/api/admin/reports/inventory?range=today', 'GET', undefined, pharmacist);
    /* The expired batch adds its 4 units at 30 to the expired value and nothing to sellable. */
    assert.equal(after.data.valuation.expired, before.data.valuation.expired + 120);
    assert.equal(after.data.expiredUnits, before.data.expiredUnits + 4);
    assert.equal(after.data.valuation.sellable, before.data.valuation.sellable);
    assert.equal(after.data.expired.some((batch) => batch.batchNumber === 'RPT-EXPIRED'), true);
    assert.equal(after.data.expired.some((batch) => batch.batchNumber === 'RPT-1'), false);
    assert.ok(after.data.bestSellers.some((row) => row.id === itemId && row.net > 0));
  });

  await step('a batch with no cost is counted, never valued at zero silently', async () => {
    const free = await createMedicine('QA zero cost item');
    await addBatch(free, 'ZERO-1', shift(100), 2, 0);
    const report = await call('/api/admin/reports/inventory?range=today', 'GET', undefined, pharmacist);
    assert.ok(report.data.valuation.unknownCostBatches >= 1);
  });

  await step('a cashier cannot read the reports', async () => {
    const denied = await call('/api/admin/reports/sales?range=today', 'GET', undefined, cashier);
    assert.equal(denied.status, 403);
    const profit = await call('/api/admin/reports/profit?range=today', 'GET', undefined, cashier);
    assert.equal(profit.status, 403);
    const anonymous = await call('/api/admin/reports/sales?range=today');
    assert.equal(anonymous.status, 401);
  });

  /* ---- staff ---- */
  await step('the owner sees the staff list without any password material', async () => {
    const list = await call('/api/admin/staff', 'GET', undefined, owner);
    assert.equal(list.status, 200);
    assert.ok(list.data.staff.length >= 4);
    const raw = JSON.stringify(list.data);
    assert.equal(raw.includes('password'), false);
    assert.equal(raw.includes('scrypt'), false);
    const first = list.data.staff[0];
    assert.equal(typeof first.sales, 'number');
  });

  await step('a new employee is created and can sign in', async () => {
    const created = await call('/api/admin/staff', 'POST', {
      name: 'QA new cashier', email: 'new.cashier@example.test', role: 'Cashier', password: 'report12345',
    }, owner);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(JSON.stringify(created.data).includes('report12345'), false);
    const session = await call('/api/admin/login', 'POST', { email: 'new.cashier@example.test', password: 'report12345' });
    assert.equal(session.status, 200);
  });

  await step('a duplicate email and a weak password are refused', async () => {
    const duplicate = await call('/api/admin/staff', 'POST', {
      name: 'Copy', email: 'new.cashier@example.test', role: 'Cashier', password: 'report12345',
    }, owner);
    assert.equal(duplicate.status, 409);
    const weak = await call('/api/admin/staff', 'POST', {
      name: 'Weak', email: 'weak@example.test', role: 'Cashier', password: 'short',
    }, owner);
    assert.equal(weak.status, 400);
  });

  await step('a pharmacist cannot manage staff', async () => {
    const list = await call('/api/admin/staff', 'GET', undefined, pharmacist);
    assert.equal(list.status, 403);
    const create = await call('/api/admin/staff', 'POST', {
      name: 'Nope', email: 'nope@example.test', role: 'Owner', password: 'report12345',
    }, pharmacist);
    assert.equal(create.status, 403);
  });

  await step('an owner cannot demote or deactivate their own account', async () => {
    const list = await call('/api/admin/staff', 'GET', undefined, owner);
    const me = list.data.staff.find((person) => person.email === 'owner@example.test');
    const demote = await call(`/api/admin/staff/${me.id}`, 'PATCH', { role: 'Cashier' }, owner);
    assert.equal(demote.status, 403, JSON.stringify(demote.data));
    const stop = await call(`/api/admin/staff/${me.id}`, 'PATCH', { active: false }, owner);
    assert.equal(stop.status, 403);
    const still = (await db.query("select role, active from pharmacy.users where email='owner@example.test'")).rows[0];
    assert.equal(still.role, 'Owner');
    assert.equal(still.active, true);
  });

  await step('a second owner can be demoted only while another owner is active', async () => {
    const second = await call('/api/admin/staff', 'POST', {
      name: 'QA second owner', email: 'owner2@example.test', role: 'Owner', password: 'report12345',
    }, owner);
    assert.equal(second.status, 201);
    const demote = await call(`/api/admin/staff/${second.data.staff.id}`, 'PATCH', { role: 'Pharmacist' }, owner);
    assert.equal(demote.status, 200, JSON.stringify(demote.data));
  });

  await step('deactivating an employee blocks sign-in until they are activated again', async () => {
    const list = await call('/api/admin/staff', 'GET', undefined, owner);
    const target = list.data.staff.find((person) => person.email === 'new.cashier@example.test');
    const stopped = await call(`/api/admin/staff/${target.id}`, 'PATCH', { active: false }, owner);
    assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
    const blocked = await call('/api/admin/login', 'POST', { email: 'new.cashier@example.test', password: 'report12345' });
    assert.equal(blocked.status, 401);
    const started = await call(`/api/admin/staff/${target.id}`, 'PATCH', { active: true }, owner);
    assert.equal(started.status, 200);
    const allowed = await call('/api/admin/login', 'POST', { email: 'new.cashier@example.test', password: 'report12345' });
    assert.equal(allowed.status, 200);
  });

  await step('setting a password replaces the old one and never returns it', async () => {
    const list = await call('/api/admin/staff', 'GET', undefined, owner);
    const target = list.data.staff.find((person) => person.email === 'new.cashier@example.test');
    const changed = await call(`/api/admin/staff/${target.id}/password`, 'POST', { password: 'changed12345' }, owner);
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    assert.equal(JSON.stringify(changed.data).includes('changed12345'), false);
    const old = await call('/api/admin/login', 'POST', { email: 'new.cashier@example.test', password: 'report12345' });
    assert.equal(old.status, 401);
    const fresh = await call('/api/admin/login', 'POST', { email: 'new.cashier@example.test', password: 'changed12345' });
    assert.equal(fresh.status, 200);
  });

  /* ---- supplier review ---- */
  await step('the supplier review calculates from the ledger and writes nothing', async () => {
    const created = await call('/api/admin/purchases', 'POST', {
      supplierId: 's01', items: [{ id: itemId, qty: 5, batchNumber: 'SUP-RPT', expiryDate: shift(150), cost: 20 }],
    }, pharmacist);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const item = (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [created.data.purchase.id])).rows[0];
    const received = await call(`/api/admin/purchases/${created.data.purchase.id}/receipts`, 'POST', {
      reference: 'RPT-DEL-1', lines: [{ purchaseItemId: item.id, qty: 5, batchNumber: 'SUP-RPT', expiryDate: shift(150), unitCost: 20 }],
    }, pharmacist);
    assert.equal(received.status, 201, JSON.stringify(received.data));
    const before = (await db.query("select balance::float as balance from pharmacy.suppliers where id='s01'")).rows[0].balance;
    const review = await call('/api/admin/suppliers/review', 'GET', undefined, pharmacist);
    assert.equal(review.status, 200);
    const row = review.data.suppliers.find((supplier) => supplier.id === 's01');
    assert.equal(row.received, 100);
    assert.equal(row.calculated, before);
    assert.equal(row.difference, 0);
    assert.equal(row.status, 'Matched');
    const after = (await db.query("select balance::float as balance from pharmacy.suppliers where id='s01'")).rows[0].balance;
    assert.equal(after, before);
    const post = await call('/api/admin/suppliers/review', 'POST', {}, pharmacist);
    assert.equal(post.status, 405);
  });

  await step('a drifted balance is flagged for manual review, not corrected', async () => {
    await db.query("update pharmacy.suppliers set balance = balance + 500 where id='s01'");
    const review = await call('/api/admin/suppliers/review', 'GET', undefined, pharmacist);
    const row = review.data.suppliers.find((supplier) => supplier.id === 's01');
    assert.equal(row.difference, 500);
    assert.notEqual(row.status, 'Matched');
    const stored = (await db.query("select balance::float as balance from pharmacy.suppliers where id='s01'")).rows[0].balance;
    assert.equal(stored, row.stored);
  });

  await step('a purchase with no line items is reported as missing historical data', async () => {
    await db.query("insert into pharmacy.purchases (id,no,supplier_id,status,total,paid) values ('qa-head','QA-HEAD','s01','Received',400,0)");
    const review = await call('/api/admin/suppliers/review', 'GET', undefined, pharmacist);
    const row = review.data.suppliers.find((supplier) => supplier.id === 's01');
    assert.equal(row.headerOnly, 1);
    assert.ok(['Missing Historical Data', 'Difference Found'].includes(row.status));
  });

  await step('a cashier cannot read the supplier review', async () => {
    const denied = await call('/api/admin/suppliers/review', 'GET', undefined, cashier);
    assert.equal(denied.status, 403);
  });

  await step('the three new admin screens render for the owner', async () => {
    for (const [view, marker] of [['reports', 'الأرباح'], ['staff', 'إضافة موظف'], ['supplier-review', 'الرصيد المسجّل']]) {
      const page = await call(`/admin?view=${view}`, 'GET', undefined, owner);
      assert.equal(page.status, 200, `${view}: ${page.status}`);
      assert.ok(page.text.includes(marker), `${view} is missing ${marker}`);
    }
    const denied = await call('/admin?view=reports', 'GET', undefined, cashier);
    assert.equal(denied.status, 200);
    assert.equal(denied.text.includes('الأرباح'), false);
  });

  console.log(JSON.stringify({ checks: checks.length, passed: checks }));
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 750));
  await server.stop();
  await db.close();
}
