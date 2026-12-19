/* Phase 3 integration tests: sales returns, refunds, supplier payments, supplier
   returns and partial purchase receiving, against a temporary PGlite database
   using the project's existing harness style. */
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
await db.query(`insert into pharmacy.suppliers (id,name,terms,balance) values
  ('sup-qa','QA supplier','30 days',0) on conflict (id) do nothing`);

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
  const batchQty = async (id) => (await db.query('select available_quantity from pharmacy.medicine_batches where id=$1', [id])).rows[0]?.available_quantity ?? null;
  const createMedicine = async (name) => {
    const response = await call('/api/admin/medicines', 'POST', { name, qty: 0, min: 0, buy: 10, sell: 20 }, owner);
    assert.equal(response.status, 201);
    return response.data.id;
  };
  const addBatch = async (medicineId, batchNumber, expiryDate, quantity, unitCost = 5) => {
    const response = await call('/api/admin/batches', 'POST', { medicineId, batchNumber, expiryDate, quantity, unitCost, reason: 'QA opening batch' }, pharmacist);
    assert.equal(response.status, 201, `batch ${batchNumber}: ${JSON.stringify(response.data)}`);
    return response.data.batch.id;
  };
  const sell = async (items, cookie = pharmacist, payment = 'Cash') =>
    call('/api/admin/sales', 'POST', { items, payment }, cookie);
  const invoiceItems = async (invoiceId) =>
    (await db.query('select id::text as id, name, qty from pharmacy.invoice_items where invoice_id=$1 order by id', [invoiceId])).rows;
  const makeReturn = async (invoiceId, lines, cookie = pharmacist, reasonCode = 'changed_mind') =>
    call('/api/admin/returns', 'POST', { invoiceId, reasonCode, lines }, cookie);

  /* One medicine sold across two batches: 10 units of B1 and 2 of B2. */
  const itemId = await createMedicine('QA return item');
  const b1 = await addBatch(itemId, 'R-B1', shift(200), 10, 6);
  const b2 = await addBatch(itemId, 'R-B2', shift(400), 8, 7);
  const sale = await sell([{ id: itemId, qty: 12 }]);
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  const invoiceId = sale.data.invoice.id;
  const [soldLine] = await invoiceItems(invoiceId);

  await step('the sale took 10 units from the first batch and 2 from the second', async () => {
    assert.equal(await batchQty(b1), 0);
    assert.equal(await batchQty(b2), 6);
    assert.equal(await qty(itemId), 6);
  });

  await step('a partial return restores the batch it came from', async () => {
    const response = await makeReturn(invoiceId, [{ invoiceItemId: soldLine.id, qty: 4, disposition: 'resellable' }]);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.return.total, 91.2);
    assert.equal(await batchQty(b1), 4);
    assert.equal(await qty(itemId), 10);
    const allocations = (await db.query('select batch_id, qty from pharmacy.sales_return_allocations where return_item_id=(select id from pharmacy.sales_return_items where return_id=$1)', [response.data.return.id])).rows;
    assert.deepEqual(allocations.map((row) => ({ batchId: row.batch_id, qty: row.qty })), [{ batchId: b1, qty: 4 }]);
  });

  await step('a return can never exceed what was sold', async () => {
    const response = await makeReturn(invoiceId, [{ invoiceItemId: soldLine.id, qty: 9 }]);
    assert.equal(response.status, 409, JSON.stringify(response.data));
    assert.equal(await batchQty(b1), 4);
  });

  await step('returning the same units twice is refused', async () => {
    const rest = await makeReturn(invoiceId, [{ invoiceItemId: soldLine.id, qty: 8, disposition: 'resellable' }]);
    assert.equal(rest.status, 201, JSON.stringify(rest.data));
    const again = await makeReturn(invoiceId, [{ invoiceItemId: soldLine.id, qty: 1 }]);
    assert.equal(again.status, 409, JSON.stringify(again.data));
    assert.equal(await qty(itemId), 18);
  });

  await step('the return detail reports the invoice and its refunds', async () => {
    const list = await call('/api/admin/returns?invoice=' + encodeURIComponent(invoiceId), 'GET', undefined, pharmacist);
    assert.equal(list.status, 200);
    assert.equal(list.data.returns.length, 2);
    const detail = await call(`/api/admin/returns/${list.data.returns[0].id}`, 'GET', undefined, pharmacist);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.return.invoiceNo, sale.data.invoice.no);
    assert.equal(detail.data.lines.length, 1);
    assert.equal(detail.data.lines[0].allocations.length >= 1, true);
  });

  await step('a damaged return is recorded but never returns to sellable stock', async () => {
    const second = await sell([{ id: itemId, qty: 3 }]);
    assert.equal(second.status, 201);
    const before = await qty(itemId);
    const [line] = await invoiceItems(second.data.invoice.id);
    const response = await makeReturn(second.data.invoice.id, [{ invoiceItemId: line.id, qty: 2, disposition: 'damaged' }], pharmacist, 'damaged');
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(await qty(itemId), before);
    const dispositions = (await db.query('select disposition, qty from pharmacy.sales_return_allocations where return_item_id=(select id from pharmacy.sales_return_items where return_id=$1)', [response.data.return.id])).rows;
    assert.deepEqual(dispositions.map((row) => row.disposition), ['damaged']);
    assert.equal(dispositions.reduce((sum, row) => sum + row.qty, 0), 2);
  });

  await step('a batch that expired after the sale keeps the return out of stock', async () => {
    const third = await sell([{ id: itemId, qty: 2 }]);
    assert.equal(third.status, 201);
    const [line] = await invoiceItems(third.data.invoice.id);
    const batchId = (await db.query("select batch_id from pharmacy.stock_movements where reference_type='invoice' and reference_id=$1 and qty_change < 0 order by id limit 1", [third.data.invoice.id])).rows[0].batch_id;
    await db.query('update pharmacy.medicine_batches set expiry_date=$2 where id=$1', [batchId, shift(-3)]);
    const before = await qty(itemId);
    const response = await makeReturn(third.data.invoice.id, [{ invoiceItemId: line.id, qty: 2, disposition: 'resellable' }]);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(await qty(itemId), before);
    const dispositions = (await db.query('select distinct disposition from pharmacy.sales_return_allocations where return_item_id=(select id from pharmacy.sales_return_items where return_id=$1)', [response.data.return.id])).rows.map((row) => row.disposition);
    assert.deepEqual(dispositions, ['expired']);
  });

  await step('a quarantined return stays out of sale until an employee decides', async () => {
    const fourth = await sell([{ id: itemId, qty: 1 }]);
    assert.equal(fourth.status, 201);
    const [line] = await invoiceItems(fourth.data.invoice.id);
    const before = await qty(itemId);
    const response = await makeReturn(fourth.data.invoice.id, [{ invoiceItemId: line.id, qty: 1, disposition: 'quarantined' }], pharmacist, 'quality');
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(await qty(itemId), before);
    const allocation = (await db.query('select a.id::text as id from pharmacy.sales_return_allocations a join pharmacy.sales_return_items i on i.id=a.return_item_id where i.return_id=$1', [response.data.return.id])).rows[0];
    const decided = await call(`/api/admin/returns/${response.data.return.id}/quarantine`, 'POST', { allocationId: allocation.id, decision: 'restocked' }, pharmacist);
    assert.equal(decided.status, 200, JSON.stringify(decided.data));
    assert.equal(await qty(itemId), before + 1);
    const twice = await call(`/api/admin/returns/${response.data.return.id}/quarantine`, 'POST', { allocationId: allocation.id, decision: 'restocked' }, pharmacist);
    assert.equal(twice.status, 409);
    assert.equal(await qty(itemId), before + 1);
  });

  /* ---- refunds ---- */
  const firstReturn = (await db.query('select id, no from pharmacy.sales_returns order by created_at limit 1')).rows[0];
  const firstReturnTotal = Number((await db.query('select sum(line_total)::float as total from pharmacy.sales_return_items where return_id=$1', [firstReturn.id])).rows[0].total);

  await step('a refund is recorded as pending and is not money refunded yet', async () => {
    const response = await call('/api/admin/refunds', 'POST', { returnId: firstReturn.id, amount: firstReturnTotal, method: 'Cash' }, pharmacist);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.refund.status, 'Pending');
    const list = await call('/api/admin/refunds?status=Pending', 'GET', undefined, pharmacist);
    assert.equal(list.status, 200);
    assert.ok(list.data.refunds.some((refund) => refund.no === response.data.refund.no));
    const invoice = (await db.query("select coalesce(sum(amount),0)::float as n from pharmacy.refunds where invoice_id=$1 and status='Completed'", [sale.data.invoice.id])).rows[0];
    assert.equal(Number(invoice.n), 0);
  });

  await step('a pending refund cannot be offered again on the same return', async () => {
    const again = await call('/api/admin/refunds', 'POST', { returnId: firstReturn.id, amount: 1, method: 'Cash' }, pharmacist);
    assert.equal(again.status, 409, JSON.stringify(again.data));
  });

  await step('completing a refund marks it done exactly once', async () => {
    const pending = (await db.query("select id from pharmacy.refunds where return_id=$1 and status='Pending'", [firstReturn.id])).rows[0];
    const done = await call(`/api/admin/refunds/${pending.id}/complete`, 'POST', {}, pharmacist);
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.equal(done.data.refund.status, 'Completed');
    /* A second completion is refused as a bad state, not silently accepted. */
    const twice = await call(`/api/admin/refunds/${pending.id}/complete`, 'POST', {}, pharmacist);
    assert.equal(twice.status, 400, JSON.stringify(twice.data));
    const completed = (await db.query("select coalesce(sum(amount),0)::float as n from pharmacy.refunds where invoice_id=$1 and status='Completed'", [sale.data.invoice.id])).rows[0];
    assert.equal(Number(completed.n), firstReturnTotal);
  });

  await step('a refund can never exceed what was actually paid', async () => {
    const second = (await db.query("select id from pharmacy.sales_returns where id <> $1 order by created_at limit 1", [firstReturn.id])).rows[0];
    const over = await call('/api/admin/refunds', 'POST', { returnId: second.id, amount: 100000, method: 'Cash' }, pharmacist);
    assert.equal(over.status, 409, JSON.stringify(over.data));
  });

  await step('a credit invoice return refunds no cash', async () => {
    const creditSale = await sell([{ id: itemId, qty: 1 }], pharmacist, 'Credit');
    assert.equal(creditSale.status, 201);
    assert.equal(creditSale.data.invoice.status, 'Unpaid');
    const [line] = await invoiceItems(creditSale.data.invoice.id);
    const created = await makeReturn(creditSale.data.invoice.id, [{ invoiceItemId: line.id, qty: 1, disposition: 'resellable' }]);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const refund = await call('/api/admin/refunds', 'POST', { returnId: created.data.return.id, amount: 10, method: 'Cash' }, pharmacist);
    assert.equal(refund.status, 409, JSON.stringify(refund.data));
    assert.equal(refund.data.error, 'nothing_refundable');
    const invoice = (await db.query('select status, total::float from pharmacy.invoices where id=$1', [creditSale.data.invoice.id])).rows[0];
    assert.equal(invoice.status, 'Unpaid');
  });

  await step('a cancelled refund is not counted as money refunded', async () => {
    const third = (await db.query("select r.id, r.invoice_id from pharmacy.sales_returns r where r.id not in (select return_id from pharmacy.refunds) limit 1")).rows[0];
    const created = await call('/api/admin/refunds', 'POST', { returnId: third.id, amount: 1, method: 'Card' }, pharmacist);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const cancelled = await call(`/api/admin/refunds/${created.data.refund.id}/cancel`, 'POST', { status: 'Cancelled' }, pharmacist);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
    assert.equal(cancelled.data.refund.status, 'Cancelled');
    const counted = (await db.query("select coalesce(sum(amount),0)::float as n from pharmacy.refunds where id=$1 and status='Completed'", [created.data.refund.id])).rows[0];
    assert.equal(Number(counted.n), 0);
  });

  /* ---- supplier payments and purchase returns ---- */
  const stockItem = await createMedicine('QA supplier item');
  const buy = async (qty) => {
    const response = await call('/api/admin/purchases', 'POST', {
      supplierId: 'sup-qa',
      items: [{ id: stockItem, qty, batchNumber: `SUP-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, expiryDate: shift(300), cost: 10 }],
      receive: false,
    }, pharmacist);
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data.purchase;
  };

  const partial = await buy(100);
  await step('a purchase can be received in several deliveries', async () => {
    const first = await call(`/api/admin/purchases/${partial.id}/receipts`, 'POST', {
      reference: 'DEL-1',
      lines: [{ purchaseItemId: (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [partial.id])).rows[0].id, qty: 40, batchNumber: 'SUP-A', expiryDate: shift(200), unitCost: 10 }],
    }, pharmacist);
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.equal(first.data.receipt.status, 'Partially received');
    assert.equal(await qty(stockItem), 40);
    const second = await call(`/api/admin/purchases/${partial.id}/receipts`, 'POST', {
      reference: 'DEL-2',
      lines: [{ purchaseItemId: (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [partial.id])).rows[0].id, qty: 35, batchNumber: 'SUP-B', expiryDate: shift(260), unitCost: 10 }],
    }, pharmacist);
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.equal(second.data.receipt.status, 'Partially received');
    assert.equal(await qty(stockItem), 75);
  });

  await step('over-receiving is refused', async () => {
    const item = (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [partial.id])).rows[0];
    const over = await call(`/api/admin/purchases/${partial.id}/receipts`, 'POST', {
      reference: 'DEL-3', lines: [{ purchaseItemId: item.id, qty: 30, batchNumber: 'SUP-C', expiryDate: shift(200) }],
    }, pharmacist);
    assert.equal(over.status, 409, JSON.stringify(over.data));
    assert.equal(await qty(stockItem), 75);
  });

  await step('the same delivery cannot be received twice', async () => {
    const item = (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [partial.id])).rows[0];
    const duplicate = await call(`/api/admin/purchases/${partial.id}/receipts`, 'POST', {
      reference: 'DEL-2', lines: [{ purchaseItemId: item.id, qty: 5, batchNumber: 'SUP-D', expiryDate: shift(200) }],
    }, pharmacist);
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.data));
    assert.equal(await qty(stockItem), 75);
  });

  await step('one delivery can spread an item across two batches', async () => {
    const item = (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [partial.id])).rows[0];
    const rest = await call(`/api/admin/purchases/${partial.id}/receipts`, 'POST', {
      reference: 'DEL-4',
      lines: [
        { purchaseItemId: item.id, qty: 10, batchNumber: 'SUP-E1', expiryDate: shift(210), unitCost: 11 },
        { purchaseItemId: item.id, qty: 15, batchNumber: 'SUP-E2', expiryDate: shift(220), unitCost: 12 },
      ],
    }, pharmacist);
    assert.equal(rest.status, 201, JSON.stringify(rest.data));
    assert.equal(rest.data.receipt.status, 'Received');
    assert.equal(await qty(stockItem), 100);
    const batches = (await db.query('select batch_number, available_quantity from pharmacy.medicine_batches where medicine_id=$1 order by batch_number', [stockItem])).rows;
    assert.equal(batches.find((batch) => batch.batch_number === 'SUP-E1').available_quantity, 10);
    assert.equal(batches.find((batch) => batch.batch_number === 'SUP-E2').available_quantity, 15);
    const purchase = (await db.query('select status, received_quantity from pharmacy.purchases p join pharmacy.purchase_items i on i.purchase_id=p.id where p.id=$1', [partial.id])).rows[0];
    assert.equal(purchase.status, 'Received');
    assert.equal(purchase.received_quantity, 100);
  });

  await step('a received delivery posts the supplier ledger once', async () => {
    const ledger = await call('/api/admin/suppliers/sup-qa/ledger', 'GET', undefined, pharmacist);
    assert.equal(ledger.status, 200);
    const expected = 400 + 350 + 110 + 180;
    assert.equal(ledger.data.balance, expected);
    const cached = (await db.query('select balance::float as balance from pharmacy.suppliers where id=$1', ['sup-qa'])).rows[0];
    assert.equal(Number(cached.balance), expected);
    const purchases = await call('/api/admin/suppliers/sup-qa/payments?pageSize=10', 'GET', undefined, pharmacist);
    assert.equal(purchases.status, 200);
    assert.equal(purchases.data.payments.length, 0);
  });

  await step('a supplier payment reduces what is owed and is recorded once', async () => {
    const paid = await call('/api/admin/suppliers/sup-qa/payments', 'POST', { amount: 500, method: 'Bank transfer', reference: 'TRX-1', purchaseId: partial.id }, pharmacist);
    assert.equal(paid.status, 201, JSON.stringify(paid.data));
    const ledger = await call('/api/admin/suppliers/sup-qa/ledger', 'GET', undefined, pharmacist);
    assert.equal(ledger.data.balance, 1040 - 500);
    const duplicate = await call('/api/admin/suppliers/sup-qa/payments', 'POST', { amount: 10, method: 'Cash', reference: 'TRX-1' }, pharmacist);
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.data));
    const over = await call('/api/admin/suppliers/sup-qa/payments', 'POST', { amount: 99999, method: 'Cash', purchaseId: partial.id }, pharmacist);
    assert.equal(over.status, 409, JSON.stringify(over.data));
  });

  await step('a supplier return takes the stock back out of its batch', async () => {
    const item = (await db.query('select id::text as id from pharmacy.purchase_items where purchase_id=$1', [partial.id])).rows[0];
    const returned = await call('/api/admin/purchase-returns', 'POST', {
      purchaseId: partial.id, reasonCode: 'damaged', lines: [{ purchaseItemId: item.id, qty: 4 }],
    }, pharmacist);
    assert.equal(returned.status, 201, JSON.stringify(returned.data));
    assert.equal(await qty(stockItem), 96);
    const ledger = await call('/api/admin/suppliers/sup-qa/ledger', 'GET', undefined, pharmacist);
    assert.equal(ledger.data.balance, 1040 - 500 - returned.data.return.total);
    const detail = await call(`/api/admin/purchase-returns/${returned.data.return.id}`, 'GET', undefined, pharmacist);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.lines[0].qty, 4);
    const again = await call('/api/admin/purchase-returns', 'POST', {
      purchaseId: partial.id, reasonCode: 'damaged', lines: [{ purchaseItemId: item.id, qty: 200 }],
    }, pharmacist);
    assert.equal(again.status, 409, JSON.stringify(again.data));
    assert.equal(await qty(stockItem), 96);
  });

  await step('roles without money rights cannot approve refunds or pay suppliers', async () => {
    const refund = (await db.query("select id from pharmacy.refunds where status='Pending' limit 1")).rows[0];
    if (refund) {
      const denied = await call(`/api/admin/refunds/${refund.id}/complete`, 'POST', {}, cashier);
      assert.equal(denied.status, 403);
    }
    const payment = await call('/api/admin/suppliers/sup-qa/payments', 'POST', { amount: 1, method: 'Cash' }, inventory);
    assert.equal(payment.status, 403);
    const returnDenied = await call('/api/admin/returns', 'POST', { invoiceId: sale.data.invoice.id, reasonCode: 'other', lines: [] }, inventory);
    assert.equal(returnDenied.status, 403);
  });

  await step('FEFO still sells the earliest expiring batch first', async () => {
    const fefoItem = await createMedicine('QA FEFO return item');
    await addBatch(fefoItem, 'F-LATE', shift(300), 5, 4);
    await addBatch(fefoItem, 'F-SOON', shift(20), 5, 4);
    const sold = await sell([{ id: fefoItem, qty: 5 }]);
    assert.equal(sold.status, 201);
    const taken = (await db.query("select b.batch_number from pharmacy.stock_movements m join pharmacy.medicine_batches b on b.id=m.batch_id where m.reference_type='invoice' and m.reference_id=$1 and m.qty_change<0", [sold.data.invoice.id])).rows.map((row) => row.batch_number);
    assert.deepEqual(taken, ['F-SOON']);
  });

  await step('every number still reconciles after all of it', async () => {
    const stockDrift = await db.query(`select m.id from pharmacy.medicines m
        left join pharmacy.medicine_batches b on b.medicine_id = m.id
       group by m.id, m.qty having m.qty <> coalesce(sum(b.available_quantity), 0)::int`);
    assert.deepEqual(stockDrift.rows, []);
    const movementDrift = await db.query(`select m.id from pharmacy.medicines m
        left join pharmacy.stock_movements s on s.medicine_id = m.id
       group by m.id, m.qty having m.qty <> coalesce(sum(s.qty_change), 0)::int`);
    assert.deepEqual(movementDrift.rows, []);
    const supplierDrift = await db.query(`select s.id from pharmacy.suppliers s
        left join pharmacy.supplier_ledger_entries e on e.supplier_id = s.id
       group by s.id, s.balance having s.balance <> coalesce(sum(e.amount), 0)`);
    assert.deepEqual(supplierDrift.rows, []);
    const receiptDrift = await db.query(`select i.id from pharmacy.purchase_items i
        left join pharmacy.purchase_receipt_items ri on ri.purchase_item_id = i.id
       group by i.id, i.received_quantity having i.received_quantity <> coalesce(sum(ri.qty), 0)`);
    assert.deepEqual(receiptDrift.rows, []);
    const refundDrift = await db.query(`select i.id from pharmacy.invoices i
       where coalesce((select sum(f.amount) from pharmacy.refunds f where f.invoice_id=i.id and f.status='Completed'),0)
           > coalesce((select sum(si.line_total) from pharmacy.sales_return_items si join pharmacy.sales_returns sr on sr.id=si.return_id where sr.invoice_id=i.id),0)`);
    assert.deepEqual(refundDrift.rows, []);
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
