/** Same format as the storefront's money(): keeps this module free of app imports. */
const money = (value: number): string => `${value.toLocaleString('en-US')} ج.م`;

/**
 * Demo-only pharmacy WhatsApp number. It is a placeholder in the Egyptian mobile
 * format, not a real line, and the UI labels it as a demo number wherever it shows.
 * Replace this constant (and the display string) with the pharmacy's own number
 * before this site is used for real orders.
 */
export const WHATSAPP_NUMBER = '201000000000';
export const WHATSAPP_DISPLAY = '0100 000 0000';
export const WHATSAPP_IS_DEMO = true;

export interface WhatsAppLine {
  name: string;
  size?: string | null;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface WhatsAppCustomer {
  name?: string | null;
  phone?: string | null;
  area?: string | null;
  city?: string | null;
  address?: string | null;
}

export interface WhatsAppOrder {
  lines: WhatsAppLine[];
  subtotal: number;
  fee: number;
  total: number;
  customer?: WhatsAppCustomer | null;
  payment?: string | null;
  minOrder?: number;
}

/** The message a customer sends: items, quantities, line prices, totals, then their details. */
export function buildOrderMessage(order: WhatsAppOrder): string {
  const rows = order.lines.map((line) => {
    const size = line.size ? ` (${line.size})` : '';
    return `${line.qty} × ${line.name}${size} = ${money(line.lineTotal)}`;
  });

  const parts: string[] = [];
  parts.push('طلب من موقع صيدلية النموذج');
  if (WHATSAPP_IS_DEMO) parts.push('(نموذج تجريبي، مش طلب حقيقي)');
  parts.push('');
  parts.push(...rows);
  parts.push('');
  parts.push(`المجموع: ${money(order.subtotal)}`);
  parts.push(`التوصيل: ${order.fee === 0 ? 'مجاني' : money(order.fee)}`);
  parts.push(`الإجمالي: ${money(order.total)}`);
  if (order.payment) parts.push(`الدفع: ${order.payment}`);

  const c = order.customer ?? null;
  const details: string[] = [];
  if (c?.name) details.push(`الاسم: ${c.name}`);
  if (c?.phone) details.push(`الموبايل: ${c.phone}`);
  if (c?.area) details.push(`المنطقة: ${c.area}`);
  if (c?.city) details.push(`المدينة: ${c.city}`);
  if (c?.address) details.push(`العنوان: ${c.address}`);


  parts.push('');
  if (details.length > 0) parts.push(...details);
  else parts.push('بيانات العميل: مش مسجل على الموقع');
  return parts.join('\n');
}

/** Puts the recorded order number at the very start of the message the pharmacy reads. */
export function withOrderNumber(text: string, no: string): string {
  return `طلب رقم ${no}\n${text}`;
}

/** A plain enquiry, for a customer who has not built a cart yet. */
export function buildEnquiryMessage(): string {
  const parts = ['السلام عليكم، عايز أستفسر عن طلب من موقع صيدلية النموذج'];
  if (WHATSAPP_IS_DEMO) parts.push('(نموذج تجريبي)');
  return parts.join('\n');
}

/** One product, so the pharmacy knows exactly what the customer is asking about. */
export function buildProductMessage(product: { name: string; size?: string | null; price: number }): string {
  const size = product.size ? ` (${product.size})` : '';
  const parts = ['السلام عليكم، عايز أطلب من موقع صيدلية النموذج'];
  if (WHATSAPP_IS_DEMO) parts.push('(نموذج تجريبي)');
  parts.push('');
  parts.push(`1 × ${product.name}${size} = ${money(product.price)}`);
  return parts.join('\n');
}

/** wa.me link with the message already typed in, so the customer only presses send. */
export function whatsappUrl(text: string, number: string = WHATSAPP_NUMBER): string {
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
