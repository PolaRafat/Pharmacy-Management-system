import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEnquiryMessage, buildOrderMessage, buildProductMessage, whatsappUrl, withOrderNumber, WHATSAPP_NUMBER } from '../lib/whatsapp.ts';

const order = {
  lines: [
    { name: 'بنادول اكسترا', size: '٢٤ قرص', qty: 2, unitPrice: 78, lineTotal: 156 },
    { name: 'زيرتك ١٠ مجم', size: '١٠ أقراص', qty: 1, unitPrice: 55, lineTotal: 55 },
  ],
  subtotal: 211,
  fee: 0,
  total: 211,
};

test('the message lists every item with quantity, line price, subtotal, delivery and total', () => {
  const text = buildOrderMessage(order);
  assert.match(text, /2 × بنادول اكسترا \(٢٤ قرص\) = 156 ج\.م/);
  assert.match(text, /1 × زيرتك ١٠ مجم \(١٠ أقراص\) = 55 ج\.م/);
  assert.match(text, /المجموع: 211 ج\.م/);
  assert.match(text, /التوصيل: مجاني/);
  assert.match(text, /الإجمالي: 211 ج\.م/);
});

test('a delivery fee is shown when it applies', () => {
  const text = buildOrderMessage({ ...order, subtotal: 100, fee: 25, total: 125 });
  assert.match(text, /التوصيل: 25 ج\.م/);
  assert.match(text, /الإجمالي: 125 ج\.م/);
});

test('customer details are added when they exist and omitted otherwise', () => {
  const withCustomer = buildOrderMessage({ ...order, customer: { name: 'محمد', phone: '01012345678', area: 'المنطقة ١', city: 'أسيوط' } });
  assert.match(withCustomer, /الاسم: محمد/);
  assert.match(withCustomer, /الموبايل: 01012345678/);
  assert.match(withCustomer, /المدينة: أسيوط/);
  assert.match(buildOrderMessage({ ...order, payment: 'كاش عند الاستلام' }), /الدفع: كاش عند الاستلام/);
  const without = buildOrderMessage(order);
  assert.match(without, /بيانات العميل: مش مسجل على الموقع/);
  assert.doesNotMatch(without, /الموبايل:/);
});

test('the link points at the pharmacy number with the message encoded', () => {
  const url = whatsappUrl('طلب جديد');
  assert.ok(url.startsWith(`https://wa.me/${WHATSAPP_NUMBER}?text=`));
  assert.equal(decodeURIComponent(url.split('text=')[1] ?? ''), 'طلب جديد');
  assert.doesNotMatch(WHATSAPP_NUMBER, /[^\d]/);
});

test('the enquiry message works with an empty cart and stays short', () => {
  const text = buildEnquiryMessage();
  assert.match(text, /السلام عليكم/);
  assert.match(text, /نموذج تجريبي/);
  assert.doesNotMatch(text, /المجموع/);
});

test('a product message names the product, its size and its price', () => {
  const text = buildProductMessage({ name: 'زيرتك ١٠ مجم', size: '١٠ أقراص', price: 55 });
  assert.match(text, /1 × زيرتك ١٠ مجم \(١٠ أقراص\) = 55 ج\.م/);
});

test('the recorded order number leads the message', () => {
  const text = withOrderNumber(buildOrderMessage(order), 'ORD-1042');
  assert.equal(text.split('\n')[0], 'طلب رقم ORD-1042');
  assert.match(text, /2 × بنادول اكسترا/);
});
