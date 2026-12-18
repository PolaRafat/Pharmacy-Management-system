import { createHash } from 'node:crypto';

/** Use the legacy canonical format so existing phone hashes still match. */
export function normalizePhone(value: string): string {
  const digits = value.replace(/[^\d+]/g, '');
  if (/^\+?20\d{10}$/.test(digits)) return '+' + digits.replace(/^\+?20/, '20');
  if (/^0\d{10}$/.test(digits)) return '+20' + digits.slice(1);
  if (/^1\d{9}$/.test(digits)) return '+20' + digits;
  return digits;
}

/** The demo keeps a masked number only: first three digits and the last two. */
export function maskPhone(value: string): string {
  if (/^\d{3}\*{4,9}\d{2}$/.test(value)) return String(value);
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length < 6) return '010*****00';
  const head = digits.slice(0, 3);
  const tail = digits.slice(-2);
  return head + '*'.repeat(Math.max(4, digits.length - 5)) + tail;
}

/** Sign-in looks the account up by this hash, so the full number is never stored. */
export function hashPhone(value: string): string {
  return createHash('sha256').update(normalizePhone(value)).digest('hex');
}

export const DEMO_ADDRESS = 'عنوان تجريبي (النموذج مش بيحفظ عنوان)';
export const DEMO_NAME_AR = 'عميل تجريبي';
export const DEMO_NAME_EN = 'Demo customer';

/** Never keep a visitor-supplied name in the public demo. */
export function demoName(): { name: string; name_ar: string } {
  return { name: DEMO_NAME_EN, name_ar: DEMO_NAME_AR };
}
