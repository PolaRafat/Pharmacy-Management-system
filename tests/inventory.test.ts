import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InventoryError,
  adjustmentDelta,
  inventoryFailure,
  normalizeLines,
  parseMovementFilters,
  validateChange,
  validateQuantity,
  validateReason,
} from '../lib/inventory-rules.ts';

const code = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof InventoryError);
    return error.code;
  }
  return 'none';
};

test('quantities must be whole, positive and within the allowed range', () => {
  assert.equal(validateQuantity(1), 1);
  assert.equal(validateQuantity(100000), 100000);
  assert.equal(code(() => validateQuantity(0)), 'bad_quantity');
  assert.equal(code(() => validateQuantity(-4)), 'bad_quantity');
  assert.equal(code(() => validateQuantity(1.5)), 'bad_quantity');
  assert.equal(code(() => validateQuantity(100001)), 'bad_quantity');
  assert.equal(code(() => validateQuantity('5')), 'bad_quantity');
});

test('movement changes are signed and never zero', () => {
  assert.equal(validateChange(-7), -7);
  assert.equal(validateChange(7), 7);
  assert.equal(code(() => validateChange(0)), 'bad_quantity');
  assert.equal(code(() => validateChange(2.5)), 'bad_quantity');
  assert.equal(code(() => validateChange(100001)), 'bad_quantity');
});

test('a manual adjustment is the difference from the counted quantity', () => {
  assert.equal(adjustmentDelta(10, 7), -3);
  assert.equal(adjustmentDelta(10, 10), 0);
  assert.equal(adjustmentDelta(0, 4), 4);
  assert.equal(code(() => adjustmentDelta(10, -1)), 'bad_quantity');
  assert.equal(code(() => adjustmentDelta(10, 1.5)), 'bad_quantity');
});

test('an adjustment needs a real reason', () => {
  assert.equal(validateReason('  جرد شهري  '), 'جرد شهري');
  assert.equal(code(() => validateReason('')), 'reason_required');
  assert.equal(code(() => validateReason('ab')), 'reason_required');
  assert.equal(code(() => validateReason(undefined)), 'reason_required');
  assert.equal(code(() => validateReason('x'.repeat(201))), 'reason_required');
});

test('movement lines merge duplicates, cancel out and stay ordered', () => {
  assert.deepEqual(normalizeLines([{ medicineId: 'm2', qtyChange: 2 }, { medicineId: 'm1', qtyChange: 1 }]),
    [{ medicineId: 'm1', qtyChange: 1, batchId: null }, { medicineId: 'm2', qtyChange: 2, batchId: null }]);
  assert.deepEqual(normalizeLines([{ medicineId: 'm1', qtyChange: 2 }, { medicineId: 'm1', qtyChange: 3 }]),
    [{ medicineId: 'm1', qtyChange: 5, batchId: null }]);
  assert.deepEqual(normalizeLines([{ medicineId: 'm1', qtyChange: 1 }, { medicineId: 'm1', qtyChange: -1 }]), []);
  assert.equal(code(() => normalizeLines([{ medicineId: 'bad id', qtyChange: 1 }])), 'bad_quantity');
  assert.equal(code(() => normalizeLines([{ medicineId: 'm1', qtyChange: 0 }])), 'bad_quantity');
});

test('movement history filters default safely and reject anything unexpected', () => {
  const defaults = parseMovementFilters(new URLSearchParams());
  assert.deepEqual(defaults, { ok: true, filters: { page: 1, pageSize: 25 } });

  const filtered = parseMovementFilters(new URLSearchParams(
    'page=2&pageSize=10&medicineId=m01&type=POS_SALE,MANUAL_ADJUSTMENT&from=2026-12-01&to=2026-12-19&referenceType=invoice&referenceId=inv1001',
  ));
  assert.deepEqual(filtered, {
    ok: true,
    filters: {
      page: 2, pageSize: 10, medicineId: 'm01', types: ['POS_SALE', 'MANUAL_ADJUSTMENT'],
      from: '2026-12-01', to: '2026-12-19', referenceType: 'invoice', referenceId: 'inv1001',
    },
  });

  const rejects = (query: string): void => {
    const parsed = parseMovementFilters(new URLSearchParams(query));
    assert.equal(parsed.ok, false, query);
  };
  rejects('page=0');
  rejects('page=abc');
  rejects('pageSize=101');
  rejects('pageSize=0');
  rejects('medicineId=bad id');
  rejects('type=NOT_A_TYPE');
  rejects('from=2026-13-40');
  rejects('from=2026-12-19&to=2026-12-01');
  rejects('referenceType=whatever');
  rejects('referenceId=has space');
});

test('service errors map to API responses', () => {
  assert.deepEqual(inventoryFailure(new InventoryError('bad_quantity', 'x')), { error: 'bad_quantity', status: 400 });
  assert.deepEqual(inventoryFailure(new InventoryError('reason_required', 'x')), { error: 'reason_required', status: 400 });
  assert.deepEqual(inventoryFailure(new InventoryError('not_found', 'x')), { error: 'not_found', status: 404 });
  assert.deepEqual(inventoryFailure(new InventoryError('duplicate_movement', 'x')), { error: 'duplicate_movement', status: 409 });
  assert.deepEqual(
    inventoryFailure(new InventoryError('insufficient_stock', 'x', [{ id: 'm1', name: 'A', available: 1, requested: 2 }])),
    { error: 'insufficient_stock', status: 409, extra: { items: [{ id: 'm1', name: 'A', available: 1, requested: 2 }] } },
  );
  assert.equal(inventoryFailure(new Error('boom')), null);
});
