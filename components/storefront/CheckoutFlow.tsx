'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { money } from '@/components/storefront/ProductCard';
import { useCart } from '@/components/storefront/cart-store';
import { WhatsAppOrderButton } from '@/components/storefront/WhatsAppOrderButton';
import { priceCart } from '@/lib/orders';
import { buildOrderMessage } from '@/lib/whatsapp';
import type { DeliveryRules, Product } from '@/lib/types';

interface Customer { id: string; name: string | null; phone: string | null }

export function CheckoutFlow({ products, rules }: { products: Product[]; rules: DeliveryRules }) {
  const { items, clear, ready } = useCart();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [checked, setChecked] = useState(false);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [payment, setPayment] = useState<'cod' | 'wallet'>('cod');
  const [area, setArea] = useState('المنطقة ١');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ no: string; total: number } | null>(null);

  const lines = useMemo(() => Object.entries(items).map(([id, qty]) => ({ id, qty })), [items]);
  const totals = useMemo(() => priceCart(lines, products, rules), [lines, products, rules]);
  const waText = useMemo(() => buildOrderMessage({
    lines: totals.lines.map((line) => ({ name: line.product.name_ar, size: line.product.size, qty: line.qty, unitPrice: line.product.price, lineTotal: line.lineTotal })),
    subtotal: totals.subtotal,
    fee: totals.fee,
    total: totals.total,
    customer: customer ? { name: customer.name, phone: customer.phone, area, city: 'أسيوط' } : null,
    payment: payment === 'wallet' ? 'محفظة إلكترونية (للعرض)' : 'كاش عند الاستلام',
    minOrder: rules.minOrder,
  }), [totals, customer, area, payment, rules.minOrder]);

  const loadMe = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!response.ok) throw new Error('me');
      const data: { customer: Customer | null } = await response.json();
      setCustomer(data.customer);
    } catch { setError('مش قادر أحمّل بيانات الحساب. جرّب تاني.'); }
    finally { setChecked(true); }
  }, []);

  useEffect(() => { void loadMe(); }, [loadMe]);

  const submitAuth = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const path = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, name, password }) });
      const data: { error?: string } = await response.json();
      if (!response.ok) {
        setError(
          data.error === 'phone_taken' ? 'الرقم ده عليه حساب بالفعل، سجّل دخول.'
            : data.error === 'bad_phone' ? 'اكتب رقم موبايل مصري صحيح.'
              : data.error === 'weak_password' ? 'كلمة السر ٦ حروف على الأقل.'
                : data.error === 'bad_name' ? 'اكتب الاسم.'
                  : data.error === 'bad_credentials' ? 'الرقم أو كلمة السر غلط.'
                    : 'مش قادر أكمل، جرّب تاني.',
        );
        return;
      }
      setPassword('');
      await loadMe();
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  const place = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: lines, payment, address: { line1: 'عنوان تجريبي' } }),
      });
      const data: { order?: { no: string; total: number }; error?: string; minimum?: number } = await response.json();
      if (!response.ok || !data.order) {
        setError(data.error === 'below_minimum' ? `الحد الأدنى للطلب ${money(data.minimum ?? rules.minOrder)}.` : 'مش قادر أبعت الطلب، جرّب تاني.');
        return;
      }
      setDone({ no: data.order.no, total: data.order.total });
      clear();
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  if (!ready || !checked) return <p className="text-sm text-black/50">بيحمّل…</p>;

  if (done) {
    return (
      <div className="mx-auto max-w-md rounded-card border border-line bg-white p-6 text-center">
        <span aria-hidden="true" className="mx-auto grid size-12 place-items-center rounded-full bg-brand-50 text-brand-700">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
        </span>
        <p className="mt-3 text-base font-bold">وصلنا طلبك</p>
        <p className="mt-1 text-sm text-black/60">رقم الطلب <strong>{done.no}</strong> · الإجمالي <strong>{money(done.total)}</strong></p>
        <p className="mt-2 text-xs text-black/45">ده طلب تجريبي. مفيش توصيل أو دفع حقيقي.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link href="/account" className="btn-primary">تابع طلباتك</Link>
          <Link href="/shop" className="btn-secondary">اتسوق تاني</Link>
        </div>
      </div>
    );
  }

  if (totals.lines.length === 0) {
    return (
      <div className="rounded-card border border-line bg-white p-10 text-center">
        <p className="text-sm font-semibold text-black/70">السلة فاضية</p>
        <Link href="/shop" className="btn-primary mt-4 inline-flex">اتسوق دلوقتي</Link>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8">
      <div className="space-y-4">
        {error ? <p className="rounded-control bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p> : null}

        {!customer ? (
          <form onSubmit={submitAuth} className="rounded-card border border-line bg-white p-4 sm:p-5">
            <div className="flex gap-1 rounded-control bg-black/[0.04] p-1 text-xs font-semibold">
              <button type="button" onClick={() => setMode('register')} className={`flex-1 rounded-[6px] px-3 py-1.5 ${mode === 'register' ? 'bg-white shadow-card' : 'text-black/50'}`}>حساب جديد</button>
              <button type="button" onClick={() => setMode('login')} className={`flex-1 rounded-[6px] px-3 py-1.5 ${mode === 'login' ? 'bg-white shadow-card' : 'text-black/50'}`}>عندي حساب</button>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-black/50">
              الطلب محتاج حساب. النموذج بيحفظ رقم مقنّع (أول ٣ وأخر رقمين) ومش بيحفظ العنوان خالص.
            </p>
            <div className="mt-3 space-y-3">
              {mode === 'register' ? (
                <label className="block"><span className="label">الاسم</span>
                  <input className="input" value={name} onChange={(event) => setName(event.target.value)} required />
                </label>
              ) : null}
              <label className="block"><span className="label">رقم الموبايل</span>
                <input className="input" dir="ltr" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="01xxxxxxxxx" required />
              </label>
              <label className="block"><span className="label">كلمة السر</span>
                <input className="input" dir="ltr" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
              </label>
            </div>
            <button type="submit" className="btn-primary mt-4 w-full" disabled={busy}>{busy ? 'لحظة…' : mode === 'register' ? 'كمّل كضيف بحساب جديد' : 'دخول وكمّل'}</button>
          </form>
        ) : (
          <div className="rounded-card border border-line bg-white p-4 sm:p-5">
            <p className="rounded-control bg-brand-50 px-3 py-2 text-xs text-brand-800">
              داخل كـ {customer.name ?? ''} · <span dir="ltr">{customer.phone ?? ''}</span>
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2"><span className="label">العنوان</span>
                <input className="input" defaultValue="عنوان تجريبي" readOnly />
              </label>
              <label className="block"><span className="label">المنطقة</span>
                <select className="input" value={area} onChange={(event) => setArea(event.target.value)}>
                  <option value="المنطقة ١">المنطقة ١</option>
                  <option value="المنطقة ٢">المنطقة ٢</option>
                  <option value="المنطقة ٣">المنطقة ٣</option>
                </select>
              </label>
              <label className="block"><span className="label">المدينة</span>
                <input className="input" value="أسيوط" readOnly />
              </label>
              <label className="block sm:col-span-2"><span className="label">طريقة الدفع</span>
                <select className="input" value={payment} onChange={(event) => setPayment(event.target.value === 'wallet' ? 'wallet' : 'cod')}>
                  <option value="cod">كاش عند الاستلام</option>
                  <option value="wallet">محفظة إلكترونية (للعرض)</option>
                </select>
              </label>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-black/45">النموذج مش بيحفظ العنوان. اللي بيتحفظ مكان ثابت، والرقم بيتحفظ مقنّع.</p>
            <button type="button" className="btn-primary mt-4 w-full" disabled={busy || totals.belowMin} onClick={() => void place()}>
              {busy ? 'بيبعت…' : 'أكّد الطلب'}
            </button>
            <p className="mt-2 text-center text-[11px] text-black/45">طريقة الدفع للعرض فقط. مفيش دفع حقيقي.</p>
            <div className="mt-3 border-t border-line pt-3">
              <WhatsAppOrderButton text={waText} disabled={totals.belowMin} />
              <p className="mt-1 text-center text-[11px] text-black/40">بيتفتح واتساب والرسالة جاهزة، وانت اللي بتضغط إرسال.</p>
            </div>
          </div>
        )}
      </div>

      <aside className="rounded-card border border-line bg-white p-4 lg:sticky lg:top-24">
        <p className="text-sm font-bold">الطلب</p>
        <ul className="mt-3 space-y-2 text-xs">
          {totals.lines.map((line) => (
            <li key={line.product.id} className="flex justify-between gap-2">
              <span className="truncate text-black/70">{line.product.name_ar} × {line.qty}</span>
              <span className="num shrink-0">{money(line.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
          <div className="flex justify-between"><dt className="text-black/55">المجموع</dt><dd className="num">{money(totals.subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-black/55">التوصيل</dt><dd className="num">{totals.fee === 0 ? 'مجاني' : money(totals.fee)}</dd></div>
          <div className="flex justify-between text-base font-bold"><dt>الإجمالي</dt><dd className="num">{money(totals.total)}</dd></div>
        </dl>
        {totals.belowMin ? <p className="mt-3 rounded-control bg-warning-50 px-3 py-2 text-[11px] text-warning-800">الحد الأدنى للطلب {money(rules.minOrder)}.</p> : null}
        <Link href="/cart" className="mt-3 block text-center text-xs font-semibold text-brand-800 hover:underline">رجوع للسلة</Link>
      </aside>
    </div>
  );
}
