import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DISPOSITIONS,
  REFUND_METHODS,
  REFUND_STATUSES,
  SALES_RETURN_REASONS,
  SUPPLIER_PAYMENT_METHODS,
  allocateReturn,
  invoiceState,
  lineReturnValue,
  outstandingBalance,
  refundableAmount,
  round2,
  supplierBalance,
  validateAmount,
  validateDisposition,
  validateNote,
  validateReasonCode,
} from '../lib/returns-rules.ts';
import { InventoryError } from '../lib/inventory-rules.ts';

test('a returned line carries its share of the invoice discount and VAT', () => {
  /* 2 of 4 units off a 200.00 line on an invoice billed 200.00 that totalled 228.00. */
  assert.equal(lineReturnValue(200, 2, 4, 200, 228), 114);
  /* A single-unit line comes back at the full paid price. */
  assert.equal(lineReturnValue(57, 1, 1, 200, 228), 64.98);
  /* Without a discount or VAT the line share is the plain proportion. */
  assert.equal(lineReturnValue(100, 1, 4, 100, 100), 25);
  /* Rounding stays at two decimals. */
  assert.equal(round2(lineReturnValue(10, 1, 3, 10, 10)), 3.33);
});

test('a return value outside the sold quantity is refused', () => {
  assert.throws(() => lineReturnValue(100, 5, 4, 100, 100), (error: unknown) => error instanceof InventoryError && error.code === 'bad_quantity');
  assert.throws(() => lineReturnValue(100, 0, 4, 100, 100), (error: unknown) => error instanceof InventoryError && error.code === 'bad_quantity');
  assert.throws(() => lineReturnValue(100, 1, 0, 100, 100), (error: unknown) => error instanceof InventoryError && error.code === 'bad_quantity');
});

test('allocations follow the batches the sale took from, in order', () => {
  const batches = [{ batchId: 'A', remaining: 10 }, { batchId: 'B', remaining: 8 }];
  assert.deepEqual(allocateReturn(batches, 6), [{ batchId: 'A', qty: 6 }]);
  assert.deepEqual(allocateReturn(batches, 12), [{ batchId: 'A', qty: 10 }, { batchId: 'B', qty: 2 }]);
  assert.deepEqual(allocateReturn(batches, 18), [{ batchId: 'A', qty: 10 }, { batchId: 'B', qty: 8 }]);
  /* A batch that is already fully returned is skipped, not taken negative. */
  assert.deepEqual(allocateReturn([{ batchId: 'A', remaining: 0 }, { batchId: 'B', remaining: 5 }], 5), [{ batchId: 'B', qty: 5 }]);
});

test('allocating more than the sale consumed is refused', () => {
  assert.throws(() => allocateReturn([{ batchId: 'A', remaining: 3 }], 4), (error: unknown) => error instanceof InventoryError && error.code === 'exceeds');
  assert.throws(() => allocateReturn([{ batchId: 'A', remaining: 3 }], 0), (error: unknown) => error instanceof InventoryError && error.code === 'bad_quantity');
  assert.throws(() => allocateReturn([{ batchId: 'A', remaining: 3 }], 1.5), (error: unknown) => error instanceof InventoryError && error.code === 'bad_quantity');
});

test('the invoice state separates paid, unpaid and returned money', () => {
  assert.equal(invoiceState({ total: 100, paid: 100, returned: 0 }), 'Fully Paid');
  assert.equal(invoiceState({ total: 100, paid: 40, returned: 0 }), 'Partially Paid');
  assert.equal(invoiceState({ total: 100, paid: 0, returned: 0 }), 'Unpaid');
  assert.equal(invoiceState({ total: 100, paid: 100, returned: 30 }), 'Partially Refunded');
  assert.equal(invoiceState({ total: 100, paid: 100, returned: 100 }), 'Fully Refunded');
  /* A fully returned invoice reads as refunded even when nothing was ever collected. */
  assert.equal(invoiceState({ total: 100, paid: 0, returned: 100 }), 'Fully Refunded');
});

test('the outstanding balance is billed minus received minus returned', () => {
  assert.equal(outstandingBalance({ total: 100, paid: 100, returned: 0 }), 0);
  assert.equal(outstandingBalance({ total: 100, paid: 40, returned: 0 }), 60);
  assert.equal(outstandingBalance({ total: 100, paid: 0, returned: 30 }), 70);
  /* A credit invoice that is fully returned owes nothing and refunds nothing. */
  assert.equal(outstandingBalance({ total: 100, paid: 0, returned: 100 }), 0);
  assert.equal(outstandingBalance({ total: 100, paid: 120, returned: 0 }), 0);
});

test('the refundable amount never exceeds what the customer actually paid', () => {
  assert.equal(refundableAmount({ returned: 30, refunded: 0, pending: 0, paid: 100 }), 30);
  /* A credit invoice was never paid, so a return refunds no cash. */
  assert.equal(refundableAmount({ returned: 30, refunded: 0, pending: 0, paid: 0 }), 0);
  assert.equal(refundableAmount({ returned: 30, refunded: 10, pending: 0, paid: 100 }), 20);
  /* A pending refund is money spoken for, so it is not offered twice. */
  assert.equal(refundableAmount({ returned: 30, refunded: 10, pending: 15, paid: 100 }), 5);
  assert.equal(refundableAmount({ returned: 30, refunded: 30, pending: 0, paid: 100 }), 0);
  assert.equal(refundableAmount({ returned: 30, refunded: 0, pending: 30, paid: 100 }), 0);
});

test('the supplier balance is the ledger sum, positive meaning owed to the supplier', () => {
  assert.equal(supplierBalance([]), 0);
  assert.equal(supplierBalance([{ amount: 100 }, { amount: -40 }, { amount: -10.5 }]), 49.5);
  assert.equal(supplierBalance([{ amount: 10.005 }]), 10.01);
  /* An overpaid supplier sits in credit, which reads negative. */
  assert.equal(supplierBalance([{ amount: 50 }, { amount: -80 }]), -30);
});

test('amounts must be positive and under one million', () => {
  assert.equal(validateAmount(12.345), 12.35);
  assert.throws(() => validateAmount(0), (error: unknown) => error instanceof InventoryError && error.code === 'bad_amount');
  assert.throws(() => validateAmount(-1), (error: unknown) => error instanceof InventoryError && error.code === 'bad_amount');
  assert.throws(() => validateAmount(Number.NaN), (error: unknown) => error instanceof InventoryError && error.code === 'bad_amount');
  assert.throws(() => validateAmount(2_000_000), (error: unknown) => error instanceof InventoryError && error.code === 'bad_amount');
  assert.throws(() => validateAmount('10'), (error: unknown) => error instanceof InventoryError && error.code === 'bad_amount');
});

test('reasons, dispositions and notes are validated against their lists', () => {
  assert.equal(validateReasonCode('damaged', SALES_RETURN_REASONS), 'damaged');
  assert.throws(() => validateReasonCode('bored', SALES_RETURN_REASONS), (error: unknown) => error instanceof InventoryError && error.code === 'bad_reason');
  assert.equal(validateDisposition(DISPOSITIONS[3]), 'quarantined');
  assert.throws(() => validateDisposition('sellable'), (error: unknown) => error instanceof InventoryError && error.code === 'bad_reason');
  assert.equal(validateNote('  '), null);
  assert.equal(validateNote(null), null);
  assert.equal(validateNote(' short note '), 'short note');
  assert.throws(() => validateNote('x'.repeat(501)), (error: unknown) => error instanceof InventoryError && error.code === 'bad_reason');
  assert.deepEqual([...REFUND_METHODS], ['Cash', 'Card', 'Wallet']);
  assert.deepEqual([...REFUND_STATUSES], ['Pending', 'Completed', 'Failed', 'Cancelled']);
  assert.deepEqual([...SUPPLIER_PAYMENT_METHODS], ['Cash', 'Bank transfer', 'Card', 'Other']);
});
