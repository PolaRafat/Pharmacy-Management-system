import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InventoryError,
  allocateFefo,
  daysUntil,
  expiryBucket,
  fefoOrder,
  isSellable,
  normalizeLines,
  parseMovementFilters,
  todayInCairo,
  validateBatchNumber,
  validateDate,
  validateMoney,
  type BatchStock,
} from '../lib/inventory-rules.ts';

const batch = (id: string, expiryDate: string | null, available: number, status = 'Active'): BatchStock =>
  ({ id, medicineId: 'm1', available, expiryDate, status, createdAt: '2026-01-01' });

test('FEFO takes the earliest expiry first and continues into the next batch', () => {
  const stock = [batch('B001', '2027-03-31', 10), batch('B002', '2027-06-30', 25), batch('B003', '2027-12-31', 40)];
  const result = allocateFefo(stock, 18, '2026-12-19');
  assert.deepEqual(result.allocations, [{ batchId: 'B001', qty: 10 }, { batchId: 'B002', qty: 8 }]);
  assert.equal(result.shortage, 0);
});

test('FEFO never touches expired, withdrawn or empty batches', () => {
  const stock = [
    batch('old', '2026-12-18', 50),
    batch('gone', '2027-01-31', 0),
    batch('closed', '2027-02-28', 30, 'Withdrawn'),
    batch('good', '2027-04-30', 5),
  ];
  const result = allocateFefo(stock, 4, '2026-12-19');
  assert.deepEqual(result.allocations, [{ batchId: 'good', qty: 4 }]);
  assert.equal(isSellable(stock[0] as BatchStock, '2026-12-19'), false);
  assert.equal(isSellable(batch('today', '2026-12-19', 1), '2026-12-19'), true);
});

test('FEFO reports a shortage instead of allocating partially', () => {
  const stock = [batch('a', '2027-01-31', 3), batch('expired', '2026-01-01', 100)];
  const result = allocateFefo(stock, 5, '2026-12-19');
  assert.equal(result.shortage, 2);
  assert.deepEqual(result.allocations, [{ batchId: 'a', qty: 3 }]);
  assert.deepEqual(allocateFefo([], 1, '2026-12-19'), { allocations: [], shortage: 1 });
});

test('batches with no expiry are sold last, after dated stock', () => {
  const ordered = fefoOrder([batch('none', null, 5), batch('dated', '2028-01-01', 5)], '2026-12-19');
  assert.deepEqual(ordered.map((row) => row.id), ['dated', 'none']);
});

test('expiry buckets follow the 30/60/90 day windows', () => {
  const today = '2026-12-19';
  assert.equal(expiryBucket('2026-12-18', today), 'expired');
  assert.equal(expiryBucket('2026-12-19', today), 'd30');
  assert.equal(expiryBucket('2027-01-18', today), 'd30');
  assert.equal(expiryBucket('2027-01-19', today), 'd60');
  assert.equal(expiryBucket('2027-02-17', today), 'd60');
  assert.equal(expiryBucket('2027-02-18', today), 'd90');
  assert.equal(expiryBucket('2027-03-19', today), 'd90');
  assert.equal(expiryBucket('2027-03-20', today), 'later');
  assert.equal(expiryBucket(null, today), 'unknown');
  assert.equal(daysUntil('2026-12-20', today), 1);
  assert.equal(daysUntil('2026-12-18', today), -1);
});

test('today is read in the pharmacy timezone, not UTC', () => {
  assert.equal(todayInCairo(new Date('2026-12-19T22:30:00Z')), '2026-12-20');
  assert.equal(todayInCairo(new Date('2026-12-19T10:00:00Z')), '2026-12-19');
});

test('movement lines stay separate per batch and merge only within one batch', () => {
  assert.deepEqual(
    normalizeLines([
      { medicineId: 'm1', batchId: 'b1', qtyChange: 2 },
      { medicineId: 'm1', batchId: 'b1', qtyChange: 3 },
      { medicineId: 'm1', batchId: 'b2', qtyChange: -1 },
      { medicineId: 'm1', qtyChange: 4 },
    ]),
    [
      { medicineId: 'm1', qtyChange: 4, batchId: null },
      { medicineId: 'm1', qtyChange: 5, batchId: 'b1' },
      { medicineId: 'm1', qtyChange: -1, batchId: 'b2' },
    ].sort((a, b) => String(a.batchId ?? '').localeCompare(String(b.batchId ?? ''))),
  );
  assert.deepEqual(normalizeLines([{ medicineId: 'm1', batchId: 'b1', qtyChange: 1 }, { medicineId: 'm1', batchId: 'b1', qtyChange: -1 }]), []);
  assert.throws(() => normalizeLines([{ medicineId: 'm1', batchId: 'bad id', qtyChange: 1 }]), InventoryError);
});

test('batch fields are validated before they reach the database', () => {
  assert.equal(validateBatchNumber(' B-2026/01 '), 'B-2026/01');
  assert.throws(() => validateBatchNumber(''), InventoryError);
  assert.throws(() => validateBatchNumber('x'.repeat(41)), InventoryError);
  assert.throws(() => validateBatchNumber('B#1'), InventoryError);
  assert.equal(validateDate('2027-02-28', 'expiryDate'), '2027-02-28');
  assert.throws(() => validateDate('2027-02-30', 'expiryDate'), InventoryError);
  assert.throws(() => validateDate('31/03/2027', 'expiryDate'), InventoryError);
  assert.throws(() => validateDate(null, 'expiryDate'), InventoryError);
  assert.equal(validateMoney(12.345, 'cost'), 12.35);
  assert.throws(() => validateMoney(-1, 'cost'), InventoryError);
});

test('the movement query accepts a batch filter and rejects a bad one', () => {
  const parsed = parseMovementFilters(new URLSearchParams('batchId=b123&page=2'));
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.deepEqual(parsed.filters, { page: 2, pageSize: 25, batchId: 'b123' });
  assert.equal(parseMovementFilters(new URLSearchParams('batchId=not valid')).ok, false);
});
