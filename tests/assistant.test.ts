import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, enforce, latinDigits, normalizeArabic, tokenize } from '../lib/assistant/guardrails.ts';
import { mockProvider } from '../lib/assistant/mock.ts';
import { SAFE_REPLY, type ProductFact } from '../lib/assistant/types.ts';

const otc: ProductFact = { id: 'p1', name: 'بنادول اكسترا', brand: 'جلاكسو', size: '٢٤ قرص', price: 78, inStock: true, prescription: false, indications: 'صداع مسكن', category: 'مسكنات' };
const rx: ProductFact = { id: 'p20', name: 'أوجمنتين ١ جم', brand: 'جلاكسو', size: '١٤ قرص', price: 145, inStock: true, prescription: true, indications: 'مضاد حيوي', category: 'مضادات حيوية' };

test('arabic normalisation folds hamza, taa marbuta and arabic digits', () => {
  assert.equal(normalizeArabic('أوجمنتين ١ جم'), 'اوجمنتين 1 جم');
  assert.deepEqual(tokenize('كام سعر Brufen؟'), ['كام', 'سعر', 'brufen']);
});

test('a symptom question is routed to the pharmacist before any answer', () => {
  const result = classify('عندكم حاجة للصداع؟', [otc]);
  assert.equal(result.symptom, true);
  assert.equal(result.handoffOnly, true);
});

test('a dosage or diagnosis request is never answered', () => {
  assert.equal(classify('اخد كام قرص في اليوم؟', [otc]).handoffOnly, true);
  assert.equal(classify('عندي ايه؟ ده التهاب؟', [otc]).handoffOnly, true);
});

test('naming a prescription-only item counts as prescription', () => {
  const result = classify('عندكم أوجمنتين؟', [rx]);
  assert.equal(result.prescription, true);
  assert.equal(result.handoffOnly, true);
});

test('hair loss and skin complaints go to the pharmacist too', () => {
  assert.equal(classify('عندي تساقط في الشعر', [otc]).handoffOnly, true);
  assert.equal(classify('عايز حاجة للتساقط', [otc]).handoffOnly, true);
  assert.equal(classify('عندكم شامبو للشعر؟', [otc]).handoffOnly, false);
});

test('a plain price question is not a handoff', () => {
  const result = classify('كام سعر بنادول؟', [otc]);
  assert.equal(result.handoffOnly, false);
});

test('enforce drops a prescription product even when the provider returned it', () => {
  const reply = { text: 'عندنا أوجمنتين ١ جم بـ 145 ج.م', productIds: ['p20', 'p1'], handoff: 'none' as const };
  const safe = enforce(reply, [otc, rx], classify('كام سعر بنادول؟', [otc]));
  assert.equal(safe.text, SAFE_REPLY);
  assert.deepEqual(safe.productIds, ['p1']);
  assert.equal(safe.handoff, 'whatsapp');
});

test('enforce rejects a dose-shaped sentence', () => {
  const reply = { text: 'خد قرص 500 مجم كل 8 ساعات', productIds: ['p1'], handoff: 'none' as const };
  const safe = enforce(reply, [otc], classify('كام سعر بنادول؟', [otc]));
  assert.equal(safe.text, SAFE_REPLY);
});

test('a clean catalogue answer passes through untouched', () => {
  const reply = { text: 'بنادول اكسترا بـ 78 ج.م ومتوفر.', productIds: ['p1'], handoff: 'none' as const };
  const safe = enforce(reply, [otc], classify('كام سعر بنادول؟', [otc]));
  assert.equal(safe.text, reply.text);
  assert.deepEqual(safe.productIds, ['p1']);
  assert.equal(safe.handoff, 'none');
});

test('arabic-indic digits in a reply become latin digits, like the site prices', () => {
  assert.equal(latinDigits('سعره ٧٨٠ ج.م'), 'سعره 780 ج.م');
  const reply = { text: 'سعره ٧٨ ج.م', productIds: ['p1'], handoff: 'none' as const };
  assert.equal(enforce(reply, [otc], classify('كام سعر بنادول؟', [otc])).text, 'سعره 78 ج.م');
});

test('the mock provider answers a price question from the retrieved rows', async () => {
  const reply = await mockProvider.reply({ message: 'كام سعر بنادول؟', history: [], products: [otc], handoffOnly: false });
  assert.match(reply.text, /78/);
  assert.deepEqual(reply.productIds, ['p1']);
  assert.equal(reply.handoff, 'none');
});

test('the mock provider refuses a medical question', async () => {
  const reply = await mockProvider.reply({ message: 'عندكم حاجة للصداع؟', history: [], products: [otc], handoffOnly: true });
  assert.equal(reply.text, SAFE_REPLY);
  assert.equal(reply.handoff, 'whatsapp');
});

test('the mock provider never surfaces a prescription product', async () => {
  const reply = await mockProvider.reply({ message: 'كام سعر أوجمنتين؟', history: [], products: [rx, otc], handoffOnly: false });
  assert.doesNotMatch(reply.text, /أوجمنتين/);
  assert.ok(!reply.productIds.includes('p20'));
});
