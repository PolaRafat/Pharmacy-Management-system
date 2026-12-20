import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCart, planTransition, priceCart, shortages, stockNeeds } from '../lib/orders.ts';
import { hashPhone, maskPhone } from '../lib/phone.ts';

const item = { id: 'p1', name_ar: 'Sample item', brand: null, size: null, form: null, cat: null, price: 78, tags: null, medicine_id: 'm1', stock: 20, inStock: true, rating: null, ratingCount: null, compareAt: null, createdAt: '2026-12-01T00:00:00Z' };
test('minimum and free delivery are computed from the subtotal', () => {
  assert.equal(priceCart([{ id: item.id, qty: 1 }], [item]).belowMin, true);
  assert.equal(priceCart([{ id: item.id, qty: 2 }], [item]).total, 181);
  assert.equal(priceCart([{ id: item.id, qty: 7 }], [item]).fee, 0);
});
test('accept moves stock exactly once; cancel restores only moved stock', () => {
  assert.deepEqual(planTransition('new', 'preparing', false), { allowed: true, moveStock: true, restoreStock: false });
  assert.equal(planTransition('preparing', 'preparing', true).moveStock, false);
  assert.equal(planTransition('preparing', 'cancelled', true).restoreStock, true);
  assert.equal(planTransition('new', 'cancelled', false).restoreStock, false);
  assert.equal(planTransition('new', 'delivered', false).allowed, false);
  assert.equal(planTransition('cancelled', 'preparing', false).allowed, false);
});
test('stock needs aggregate variants and reject unavailable quantities', () => {
  const needs = stockNeeds([{ medicine_id: 'm1', qty: 2 }, { medicine_id: 'm1', qty: 3 }, { medicine_id: null, qty: 99 }]);
  assert.deepEqual(needs, [{ medicineId: 'm1', qty: 5 }]);
  assert.deepEqual(shortages(needs, new Map([['m1', { name: 'Sample', qty: 4 }]])), [{ id: 'm1', name: 'Sample', requested: 5, available: 4 }]);
  assert.deepEqual(shortages(needs, new Map([['m1', { name: 'Sample', qty: 5 }]])), []);
});
test('existing canonical phone hashes still work and masking is idempotent', () => {
  const number = '010' + '0'.repeat(8);
  assert.equal(hashPhone(number), hashPhone('+20' + number.slice(1)));
  assert.equal(maskPhone(number), '010******00');
  assert.equal(maskPhone(maskPhone(number)), maskPhone(number));
  assert.equal(maskPhone(number + '*'), maskPhone(number));
});

test('cart merges quantities and rejects fractional, empty or out-of-range quantities', () => {
  assert.deepEqual(parseCart([{ id: 'p1', qty: 1 }, { id: 'p1', qty: 2 }]), [{ id: 'p1', qty: 3 }]);
  assert.equal(parseCart([{ id: 'p1', qty: 1.5 }]), null);
  assert.equal(parseCart([{ id: 'p1', qty: 900 }, { id: 'p1', qty: 100 }]), null);
  assert.equal(parseCart([null]), null);
});

test('a whatsapp order is accepted like a new one and moves stock once', () => {
  const accept = planTransition('whatsapp', 'preparing', false);
  assert.equal(accept.allowed, true);
  assert.equal(accept.moveStock, true);
  assert.equal(planTransition('whatsapp', 'preparing', true).moveStock, false);
  assert.equal(planTransition('whatsapp', 'delivered', false).allowed, false);
  assert.equal(planTransition('whatsapp', 'cancelled', false).allowed, true);
  assert.equal(planTransition('whatsapp', 'cancelled', true).restoreStock, true);
});
