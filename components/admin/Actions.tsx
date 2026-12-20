'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { Alert } from '@/components/admin/ui/Alert';
import { Dialog } from '@/components/admin/ui/Dialog';
import { IconSearch } from '@/components/admin/ui/icons';
import type { OrderStatus } from '@/lib/orders';

async function action(path: string, method: 'POST' | 'PATCH', data?: object) {
  const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
  return { ok: response.ok, status: response.status };
}

/** The published read-only reviewer account: it can open every screen and change nothing. */
export const REVIEWER_EMAIL = 'reviewer@pharmacy.example';
export const REVIEWER_PASSWORD = 'Review-Only-2026';

export function LoginForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await action('/api/admin/login', 'POST', { email, password });
      if (result.ok) router.refresh();
      else setError(result.status === 429 ? 'محاولات كتير. جرّب تاني بعد شوية.' : result.status === 401 ? 'الإيميل أو كلمة السر مش صحيحة.' : 'مش قادر أسجّل الدخول دلوقتي.');
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  async function signInAsReviewer(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      const result = await action('/api/admin/login', 'POST', { email: REVIEWER_EMAIL, password: REVIEWER_PASSWORD });
      if (result.ok) router.refresh();
      else setError('حساب المراجع مش متاح دلوقتي.');
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <form className="space-y-4" onSubmit={submit}>
    <label className="block"><span className="label">الإيميل</span><input className="input" dir="ltr" type="email" name="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label className="block"><span className="label">كلمة السر</span><input className="input" dir="ltr" type="password" name="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className="btn-primary w-full" disabled={busy}>{busy ? 'جاري الدخول…' : 'دخول'}</button>
    <div className="rounded-control border border-dashed border-line bg-black/[0.02] p-3 text-center">
      <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => void signInAsReviewer()} data-testid="reviewer-login">دخول كمراجع (قراءة فقط)</button>
      <p className="mt-2 text-[11px] leading-relaxed text-black/50">حساب منشور للمعاينة، يشوف كل الشاشات ومش بيقدر يغيّر أي بيانات.</p>
      <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-black/60">
        <bdi dir="ltr" className="whitespace-nowrap rounded bg-black/[0.05] px-1.5 py-0.5">{REVIEWER_EMAIL}</bdi>
        <bdi dir="ltr" className="whitespace-nowrap rounded bg-black/[0.05] px-1.5 py-0.5">{REVIEWER_PASSWORD}</bdi>
      </p>
    </div>
  </form>;
}

export function LogoutButton() {
  const router = useRouter();
  const [error, setError] = useState(false);
  return <div><button className="btn-ghost" onClick={async () => {
    try { if ((await action('/api/admin/logout', 'POST')).ok) router.refresh(); else setError(true); }
    catch { setError(true); }
  }}>خروج</button>{error && <p role="alert" className="mt-1 text-xs text-red-700">الخروج ما تمّش. جرّب تاني.</p>}</div>;
}

const next: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  new: { status: 'preparing', label: 'اقبل الطلب' },
  whatsapp: { status: 'preparing', label: 'اقبل الطلب' },
  preparing: { status: 'out', label: 'خارج للتوصيل' },
  out: { status: 'delivered', label: 'تم التسليم' },
};

export function OrderActions({ id, status }: { id: string; status: OrderStatus }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const step = next[status];
  if (!step) return null;
  async function update(target: OrderStatus) {
    setBusy(true);
    setError('');
    try {
      const result = await action(`/api/admin/orders?id=${encodeURIComponent(id)}`, 'PATCH', { status: target });
      if (result.ok) router.refresh();
      else setError(result.status === 409 ? 'الطلب اتغيّر أو المخزون مش كفاية. حدّث الصفحة وحاول تاني.' : 'مش قادر أغيّر حالة الطلب.');
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <div className="min-w-40"><div className="flex flex-wrap gap-1">
    <button className="btn-primary px-2 py-1.5 text-xs" disabled={busy} onClick={() => void update(step.status)}>{step.label}</button>
    <button className="btn-ghost px-2 py-1.5 text-xs" disabled={busy} onClick={() => void update('cancelled')}>إلغاء</button>
  </div>{error && <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}</div>;
}

export interface StockRecord { id: string; name: string; qty: number; min: number; buy: number; sell: number }

export function StockEditor({ record, prices }: { record?: StockRecord; prices: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setFeedback('');
    try {
      const result = await action(`/api/admin/medicines${record ? `?id=${encodeURIComponent(record.id)}` : ''}`, record ? 'PATCH' : 'POST', {
        name: data.get('name'), min: Number(data.get('min')),
        ...(record ? {} : { qty: Number(data.get('qty')) }),
        ...(prices ? { buy: Number(data.get('buy')), sell: Number(data.get('sell')) } : {}),
      });
      setFeedback(result.ok ? 'اتحفظ.' : 'مش قادر أحفظ. راجع البيانات والصلاحيات.');
      if (result.ok) { if (!record) form.reset(); router.refresh(); }
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <details className={record ? 'min-w-32' : 'card p-4'}><summary className="cursor-pointer font-semibold text-brand-800">{record ? 'تعديل' : 'أضف صنف تجريبي'}</summary>
    <form onSubmit={submit} className="mt-3 grid gap-2">
      <label><span className="label">الاسم</span><input className="input" name="name" required maxLength={140} defaultValue={record?.name} /></label>
      {record ? <p className="text-xs text-black/60">الكمية مش بتتغيّر من هنا. استخدم تسوية المخزون تحت عشان تغيّرها بسبب مسجّل.</p>
        : <label><span className="label">الكمية الافتتاحية</span><input className="input" name="qty" required type="number" min={0} max={100000} defaultValue={0} /></label>}
      <label><span className="label">الحد الأدنى</span><input className="input" name="min" required type="number" min={0} max={100000} defaultValue={record?.min ?? 0} /></label>
      {prices && <><label><span className="label">سعر الشراء</span><input className="input" name="buy" required type="number" min={0} step="0.01" defaultValue={record?.buy} /></label>
        <label><span className="label">سعر البيع</span><input className="input" name="sell" required type="number" min={0} step="0.01" defaultValue={record?.sell} /></label></>}
      <button className="btn-primary" disabled={busy}>{busy ? 'جاري الحفظ…' : 'احفظ'}</button>
      {feedback && <p role="status" className="text-xs">{feedback}</p>}
    </form>
  </details>;
}


interface SaleReceipt {
  no: string; at: string; subtotal: number; discount: number; vat: number; total: number; payment: string;
  paid: number | null; change: number | null; lines: { name: string; qty: number; price: number }[];
}

function ReceiptView({ receipt, staffName, pharmacy, tax, paymentLabel, printOnly = false }: {
  receipt: SaleReceipt;
  staffName: string;
  pharmacy: { name: string; phone: string; address: string; license: string };
  tax: number;
  paymentLabel: Record<string, string>;
  printOnly?: boolean;
}) {
  return         <div className={`receipt-print ${printOnly ? 'print-only' : 'rounded-control border border-line'} p-4 text-xs`}>
          <p className="text-center text-sm font-bold">{pharmacy.name}</p>
          <p className="mt-1 text-center text-[11px] text-black/55">{pharmacy.address}{pharmacy.phone ? ` · ${pharmacy.phone}` : ''}</p>
          <p className="text-center text-[10px] text-black/40">فاتورة ضريبية مبسطة{pharmacy.license ? ` · ترخيص ${pharmacy.license}` : ''} · بيانات تجريبية</p>
          <div className="mt-3 space-y-0.5">
            <div className="flex justify-between"><span>رقم الفاتورة</span><bdi dir="ltr">{receipt.no}</bdi></div>
            <div className="flex justify-between"><span>التاريخ</span><bdi dir="ltr">{receipt.at}</bdi></div>
            <div className="flex justify-between"><span>الموظف</span><span>{staffName}</span></div>
          </div>
          <table className="mt-3 w-full text-right">
            <thead>
              <tr className="border-y border-line text-[11px] text-black/55">
                <th scope="col" className="py-1 text-right font-semibold">الصنف</th>
                <th scope="col" className="w-10 py-1 text-center font-semibold">كمية</th>
                <th scope="col" className="w-16 py-1 text-left font-semibold">سعر</th>
                <th scope="col" className="w-16 py-1 text-left font-semibold">إجمالي</th>
              </tr>
            </thead>
            <tbody>{receipt.lines.map((line, index) => <tr key={index} className="border-b border-line/60">
              <td className="py-1 text-right">{line.name}</td>
              <td className="py-1 text-center">{line.qty}</td>
              <td className="num py-1 text-left">{line.price.toFixed(2)}</td>
              <td className="num py-1 text-left">{(line.price * line.qty).toFixed(2)}</td>
            </tr>)}</tbody>
          </table>
          <div className="mt-2 space-y-0.5">
            <div className="flex justify-between"><span>المجموع</span><span className="num">{receipt.subtotal.toFixed(2)} ج.م</span></div>
            {receipt.discount > 0 && <div className="flex justify-between"><span>الخصم</span><span className="num">− {receipt.discount.toFixed(2)} ج.م</span></div>}
            <div className="flex justify-between"><span>الضريبة {tax}%</span><span className="num">{receipt.vat.toFixed(2)} ج.م</span></div>
            <div className="flex justify-between border-t border-line pt-1 text-sm font-bold"><span>الإجمالي</span><span className="num">{receipt.total.toFixed(2)} ج.م</span></div>
            <div className="flex justify-between"><span>الدفع</span><span>{paymentLabel[receipt.payment] ?? receipt.payment}{receipt.payment === 'Credit' ? ' · غير مدفوع' : ''}</span></div>
            {receipt.paid !== null && <div className="flex justify-between"><span>المستلم</span><span className="num">{receipt.paid.toFixed(2)} ج.م</span></div>}
            {receipt.change !== null && <div className="flex justify-between"><span>الباقي للعميل</span><span className="num">{receipt.change < 0 ? `ناقص ${Math.abs(receipt.change).toFixed(2)}` : receipt.change.toFixed(2)} ج.م</span></div>}
          </div>
          <p className="mt-3 text-center text-[10px] text-black/40">شكرًا لتعاملكم معنا · بيانات تجريبية غير حقيقية</p>
        </div>;
}

export function PointOfSale({ inventory, tax, staffName, pharmacy }: {
  inventory: StockRecord[];
  tax: number;
  staffName: string;
  pharmacy: { name: string; phone: string; address: string; license: string };
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [payment, setPayment] = useState('Cash');
  const [discount, setDiscount] = useState(0);
  const [cash, setCash] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [shortages, setShortages] = useState<{ id: string; name: string; available: number; requested: number }[]>([]);
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const sellable = inventory.filter((record) => record.qty > 0 && record.sell > 0);
  const visible = inventory
    .filter((record) => record.sell > 0 && record.name.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 60);
  const lines = inventory.filter((record) => quantities[record.id]);
  const pieces = lines.reduce((sum, record) => sum + (quantities[record.id] ?? 0), 0);
  const subtotal = lines.reduce((sum, record) => sum + record.sell * (quantities[record.id] ?? 0), 0);
  const taxable = Math.round((subtotal - Math.round(subtotal * discount) / 100) * 100) / 100;
  const total = taxable + Math.round(taxable * tax) / 100;
  const change = payment === 'Cash' && cash !== '' ? Math.round((Number(cash) - total) * 100) / 100 : null;

  useEffect(() => { searchRef.current?.focus(); }, []);

  function add(record: StockRecord): void {
    if (record.qty <= 0) return;
    setQuantities((current) => ({ ...current, [record.id]: Math.min(record.qty, (current[record.id] ?? 0) + 1) }));
    setFeedback(null);
  }
  function setQty(record: StockRecord, value: number): void {
    setQuantities((current) => ({ ...current, [record.id]: Math.max(0, Math.min(record.qty, value)) }));
  }
  function remove(record: StockRecord): void {
    setQuantities((current) => {
      const next = { ...current };
      delete next[record.id];
      return next;
    });
  }
  function reset(): void {
    setQuantities({});
    setDiscount(0);
    setCash('');
    setPayment('Cash');
    setShortages([]);
    setQuery('');
    searchRef.current?.focus();
  }

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback(null);
    setShortages([]);
    try {
      const response = await fetch('/api/admin/sales', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: lines.map((line) => ({ id: line.id, qty: quantities[line.id] })),
          payment,
          discountPct: discount,
        }),
      });
      if (!response.ok) {
        const problem: { error?: string; items?: { id: string; name: string; available: number; requested: number }[] } =
          await response.json().catch(() => ({}));
        if (response.status === 409) {
          setShortages(problem.items ?? []);
          setFeedback({ tone: 'danger', text: 'المخزون مش كفاية لبعض الأصناف. عدّل الكميات وجرّب تاني.' });
        } else if (response.status === 403) {
          setFeedback({ tone: 'danger', text: 'الحساب ده مش مسموح له بتسجيل الفواتير.' });
        } else {
          setFeedback({ tone: 'danger', text: 'الفاتورة ما اتحفظتش. راجع البيانات وجرّب تاني.' });
        }
        setConfirming(false);
        return;
      }
      const data: { invoice: { no: string; total: number; status: string } } = await response.json();
      setReceipt({
        no: data.invoice.no,
        at: new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false }).replace(',', ''),
        subtotal,
        discount: Math.round(subtotal * discount) / 100,
        vat: Math.round(taxable * tax) / 100,
        total: data.invoice.total,
        payment,
        paid: payment === 'Cash' && cash !== '' ? Number(cash) : null,
        change: payment === 'Cash' && cash !== '' ? Math.round((Number(cash) - data.invoice.total) * 100) / 100 : null,
        lines: lines.map((line) => ({ name: line.name, qty: quantities[line.id] ?? 0, price: line.sell })),
      });
      setConfirming(false);
      setFeedback({ tone: 'success', text: `اتحفظت الفاتورة ${data.invoice.no}${payment === 'Credit' ? ' كآجل (غير مدفوعة)' : ''}.` });
      reset();
      router.refresh();
    } catch {
      setFeedback({ tone: 'danger', text: 'الاتصال مش متاح. السلة زي ما هي، جرّب تاني.' });
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  const paymentLabel: Record<string, string> = { Cash: 'كاش', Card: 'بطاقة', Wallet: 'محفظة', Credit: 'آجل' };

  return <section className="space-y-3">
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <div className="card overflow-hidden">
        <div className="surface-head flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="section-title">اختار الأصناف</h3>
            <p className="mt-0.5 text-xs text-black/50">{sellable.length} صنف متاح · الأسعار شاملة الضريبة {tax}%</p>
          </div>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">بحث عن صنف</span>
            <input
              ref={searchRef}
              className="input ps-9"
              placeholder="ابحث بالاسم، أو اكتب ثم Enter"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  const first = visible.find((record) => record.qty > 0);
                  if (first) add(first);
                }
                if (event.key === 'Escape') setQuery('');
              }}
              aria-label="بحث عن صنف"
            />
            <span className="pointer-events-none absolute inset-y-0 start-3 grid place-items-center text-black/35"><IconSearch width={16} height={16} /></span>
          </label>
        </div>
        <div className="grid max-h-[42vh] gap-2 overflow-y-auto p-3 sm:max-h-[52vh] sm:grid-cols-2 lg:max-h-[58vh] xl:grid-cols-3">
          {visible.map((record) => {
            const out = record.qty <= 0;
            return <button
              key={record.id}
              type="button"
              data-id={record.id}
              disabled={out}
              onClick={() => add(record)}
              className={`rounded-control border p-3 text-right transition-colors ${out
                ? 'cursor-not-allowed border-line bg-black/[0.02] opacity-60'
                : 'border-line hover:border-brand-300 hover:bg-brand-50/60'}`}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="block text-sm font-semibold leading-tight">{record.name}</span>
                {out && <span className="badge-danger shrink-0">خلص</span>}
              </span>
              <span className="mt-1 flex items-center justify-between text-xs text-black/55">
                <span className="num font-semibold text-ink">{record.sell.toLocaleString('en-EG')} ج.م</span>
                <span className="num">{out ? 'غير متاح' : `متاح ${record.qty}`}</span>
              </span>
            </button>;
          })}
          {!visible.length && <p className="col-span-full py-10 text-center text-sm text-black/50">مفيش صنف مطابق لـ«{query}».</p>}
        </div>
      </div>

      <div className="card lg:sticky lg:top-20">
        <div className="surface-head flex items-center justify-between">
          <h3 className="section-title">السلة</h3>
          <span className="text-xs text-black/50">{pieces} قطعة · {lines.length} صنف</span>
        </div>

        <div className="max-h-[32vh] overflow-y-auto">
          {lines.length > 0 && <table className="w-full text-sm">
            <thead className="bg-[#fafbf9] text-[11px] text-black/50">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-right font-semibold">الصنف</th>
                <th scope="col" className="px-2 py-1.5 text-center font-semibold">الكمية</th>
                <th scope="col" className="px-2 py-1.5 text-left font-semibold">الإجمالي</th>
                <th scope="col" className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.map((record) => <tr key={record.id}>
                <td className="px-3 py-2">
                  <p className="text-sm font-semibold leading-tight">{record.name}</p>
                  <p className="num text-[11px] text-black/50">{record.sell.toLocaleString('en-EG')} ج.م للوحدة · متاح {record.qty}</p>
                </td>
                <td className="px-2 py-2">
                  <div className="flex items-center justify-center gap-1">
                    <button type="button" className="btn-secondary btn-sm px-2" aria-label={`أنقص ${record.name}`} disabled={busy} onClick={() => setQty(record, (quantities[record.id] ?? 0) - 1)}>−</button>
                    <input
                      className="input w-12 px-1 py-1 text-center"
                      dir="ltr"
                      type="number"
                      min={0}
                      max={record.qty}
                      value={quantities[record.id] ?? 0}
                      onChange={(event) => setQty(record, Number(event.target.value))}
                      aria-label={`كمية ${record.name}`}
                    />
                    <button type="button" className="btn-secondary btn-sm px-2" aria-label={`أضف ${record.name}`} disabled={busy || (quantities[record.id] ?? 0) >= record.qty} onClick={() => add(record)}>+</button>
                  </div>
                </td>
                <td className="num px-2 py-2 text-left font-semibold">{((quantities[record.id] ?? 0) * record.sell).toLocaleString('en-EG')}</td>
                <td className="px-2 py-2">
                  <button type="button" className="text-xs text-danger-700 underline" disabled={busy} onClick={() => remove(record)} aria-label={`احذف ${record.name}`}>حذف</button>
                </td>
              </tr>)}
            </tbody>
          </table>}
          {!lines.length && <div className="px-4 py-10 text-center">
            <p className="text-sm font-semibold text-black/55">السلة فاضية</p>
            <p className="mt-1 text-xs text-black/40">دوس على صنف من القائمة، أو ابحث واكتب Enter.</p>
          </div>}
        </div>

        <div className="space-y-3 border-t border-line p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className="label">الدفع</span>
              <select className="input" value={payment} onChange={(event) => setPayment(event.target.value)}>
                <option value="Cash">كاش</option><option value="Card">بطاقة</option><option value="Wallet">محفظة</option><option value="Credit">آجل</option>
              </select>
            </label>
            <label><span className="label">الخصم (%)</span>
              <input className="input" type="number" min={0} max={100} dir="ltr" value={discount} onChange={(event) => setDiscount(Math.min(100, Math.max(0, Number(event.target.value))))} />
            </label>
          </div>
          {payment === 'Cash' && <label><span className="label">المبلغ المستلم (اختياري)</span>
            <input className="input" type="number" min={0} step="0.01" dir="ltr" value={cash} onChange={(event) => setCash(event.target.value)} placeholder={total.toFixed(2)} />
          </label>}

          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-black/55">المجموع</dt><dd className="num">{subtotal.toFixed(2)} ج.م</dd></div>
            {discount > 0 && <div className="flex justify-between"><dt className="text-black/55">الخصم {discount}%</dt><dd className="num text-danger-700">− {(Math.round(subtotal * discount) / 100).toFixed(2)} ج.م</dd></div>}
            <div className="flex justify-between"><dt className="text-black/55">الضريبة {tax}%</dt><dd className="num">{(Math.round(taxable * tax) / 100).toFixed(2)} ج.م</dd></div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>الإجمالي</dt><dd className="num">{total.toFixed(2)} ج.م</dd></div>
            {payment === 'Cash' && change !== null && <div className="flex justify-between">
              <dt className="text-black/55">الباقي للعميل</dt>
              <dd className={`num font-semibold ${change < 0 ? 'text-danger-700' : 'text-brand-800'}`}>
                {change < 0 ? `ناقص ${Math.abs(change).toFixed(2)}` : change.toFixed(2)} ج.م
              </dd>
            </div>}
            {payment === 'Credit' && <div className="rounded-control bg-warning-50 px-3 py-2 text-xs text-warning-800">
              فاتورة آجلة: المبلغ {total.toFixed(2)} ج.م هيتسجّل غير مدفوع على العميل.
            </div>}
          </dl>

          <button className="btn-primary w-full" disabled={busy || !lines.length} onClick={() => { setFeedback(null); setConfirming(true); }}>
            {busy ? 'جاري الحفظ…' : 'مراجعة وإتمام الفاتورة'}
          </button>
          <p className="text-center text-[11px] text-black/40">فاتورة تجريبية: بتغيّر المخزون، ومفيش دفع حقيقي.</p>
          {feedback && !receipt && <Alert tone={feedback.tone}>{feedback.text}</Alert>}
          {shortages.length > 0 && <ul className="space-y-1 rounded-control border border-danger-200 bg-danger-50 px-3 py-2 text-xs text-danger-800">
            {shortages.map((item) => <li key={item.id}>{item.name}: متاح {item.available}، مطلوب {item.requested}</li>)}
          </ul>}
        </div>
      </div>
    </div>

    <Dialog
      open={confirming}
      title="تأكيد الفاتورة"
      onClose={() => { if (!busy) setConfirming(false); }}
      footer={<>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => setConfirming(false)}>رجوع</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>{busy ? 'جاري الحفظ…' : 'تأكيد وإتمام'}</button>
      </>}
    >
      <div className="space-y-3">
        <ul className="divide-y divide-line rounded-control border border-line">
          {lines.map((record) => <li key={record.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="truncate">{record.name} × {quantities[record.id]}</span>
            <span className="num">{((quantities[record.id] ?? 0) * record.sell).toFixed(2)} ج.م</span>
          </li>)}
        </ul>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-black/55">المجموع</dt><dd className="num">{subtotal.toFixed(2)} ج.م</dd></div>
          {discount > 0 && <div className="flex justify-between"><dt className="text-black/55">الخصم</dt><dd className="num">− {(Math.round(subtotal * discount) / 100).toFixed(2)} ج.م</dd></div>}
          <div className="flex justify-between"><dt className="text-black/55">الضريبة</dt><dd className="num">{(Math.round(taxable * tax) / 100).toFixed(2)} ج.م</dd></div>
          <div className="flex justify-between border-t border-line pt-1 font-bold"><dt>الإجمالي</dt><dd className="num">{total.toFixed(2)} ج.م</dd></div>
          <div className="flex justify-between"><dt className="text-black/55">طريقة الدفع</dt><dd>{paymentLabel[payment] ?? payment}</dd></div>
          {payment === 'Credit' && <div className="flex justify-between text-warning-800"><dt>غير مدفوع</dt><dd className="num">{total.toFixed(2)} ج.م</dd></div>}
          {payment === 'Cash' && change !== null && <div className="flex justify-between"><dt className="text-black/55">الباقي للعميل</dt><dd className={`num ${change < 0 ? 'text-danger-700' : ''}`}>{change < 0 ? `ناقص ${Math.abs(change).toFixed(2)}` : change.toFixed(2)} ج.م</dd></div>}
        </dl>
      </div>
    </Dialog>

    <Dialog
      open={receipt !== null}
      title="تمت الفاتورة"
      onClose={() => setReceipt(null)}
      footer={<>
        <button type="button" className="btn-secondary" onClick={() => window.print()}>طباعة الإيصال</button>
        <button type="button" className="btn-primary" onClick={() => setReceipt(null)}>فاتورة جديدة</button>
      </>}
    >
      {receipt && <div className="space-y-3">
        <div className="rounded-control border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          <p className="font-semibold">{feedback?.text ?? `اتحفظت الفاتورة ${receipt.no}.`}</p>
          <p className="mt-1 text-xs">الإجمالي {receipt.total.toFixed(2)} ج.م · {paymentLabel[payment] ?? payment}</p>
        </div>
        <ReceiptView receipt={receipt} staffName={staffName} pharmacy={pharmacy} tax={tax} paymentLabel={paymentLabel} />
      </div>}
    </Dialog>

    {receipt && typeof document !== 'undefined'
      ? createPortal(<ReceiptView receipt={receipt} staffName={staffName} pharmacy={pharmacy} tax={tax} paymentLabel={paymentLabel} printOnly />, document.body)
      : null}
  </section>;
}

export function PurchaseForm({ suppliers, items }: { suppliers: { id:string; name:string }[]; items: { id:string; name:string; buy:number }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [lines, setLines] = useState([0]);
  const [nextKey, setNextKey] = useState(1);
  if (!suppliers.length || !items.length) return <p className="card p-4 text-sm text-black/60">لازم يبقى فيه مورد وصنف على الأقل عشان تسجّل طلب شراء.</p>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/admin/purchases', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({
        supplierId: data.get('supplier'), expected: data.get('expected'), receive: data.get('receive') === 'on',
        items: lines.map((line) => ({
          id: data.get(`item-${line}`), qty: Number(data.get(`qty-${line}`)),
          batchNumber: data.get(`batch-${line}`), expiryDate: data.get(`exp-${line}`),
          manufactureDate: data.get(`mfg-${line}`) || undefined,
          cost: data.get(`cost-${line}`) === '' ? undefined : Number(data.get(`cost-${line}`)),
        })),
      }) });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setMessage(problem.error === 'batch_details_required' ? 'كل صنف محتاج رقم دفعة وتاريخ صلاحية عشان ينفع تستلمه.'
          : 'مش قادر أسجّل طلب الشراء. راجع البيانات.');
        return;
      }
      const {purchase}: {purchase:{no:string; received:boolean}} = await response.json();
      setMessage(`اتسجّل ${purchase.no}${purchase.received ? ' واتضافت الكميات للمخزون.' : ' كطلب قيد الانتظار.'}`);
      setLines([0]); form.reset(); router.refresh();
    } catch { setMessage('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <details className="disclosure"><summary>سجّل طلب شراء تجريبي</summary>
    <form onSubmit={submit} className="mt-4 space-y-3">
      <p className="text-sm text-black/60">الطلب داخلي للتجربة. مش بيبعت رسالة للمورد ومفيش دفع حقيقي. رقم الدفعة وتاريخ الصلاحية مطلوبين عشان تقدر تستلم الطلب بعدين.</p>
      <div className="grid gap-3 sm:grid-cols-2"><label><span className="label">المورد</span><select className="input" name="supplier" required>
        <option value="">اختار المورد</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
      </select></label><label><span className="label">موعد الاستلام المتوقع (اختياري)</span><input className="input" name="expected" type="date" /></label></div>
      {lines.map((line) => <div className="grid items-end gap-2 sm:grid-cols-3" key={line}>
        <label><span className="label">الصنف</span><select className="input" name={`item-${line}`} required><option value="">اختار صنف</option>{items.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label><span className="label">الكمية</span><input className="input" name={`qty-${line}`} type="number" min={1} max={999} defaultValue={1} required /></label>
        <label><span className="label">رقم الدفعة</span><input className="input" name={`batch-${line}`} dir="ltr" maxLength={40} placeholder="B-2026-01" /></label>
        <label><span className="label">تاريخ الصلاحية</span><input className="input" name={`exp-${line}`} type="date" dir="ltr" /></label>
        <label><span className="label">تاريخ التصنيع (اختياري)</span><input className="input" name={`mfg-${line}`} type="date" dir="ltr" /></label>
        <label><span className="label">سعر الشراء للوحدة (اختياري)</span><input className="input" name={`cost-${line}`} type="number" min={0} step="0.01" dir="ltr" placeholder="سعر الصنف المسجّل" /></label>
        <div className="sm:col-span-3"><button type="button" className="btn-ghost" disabled={lines.length === 1} onClick={() => setLines(lines.filter((key) => key !== line))}>شيل الصنف</button></div>
      </div>)}
      <button type="button" className="btn-ghost" disabled={lines.length >= 20} onClick={() => { setLines([...lines,nextKey]); setNextKey(nextKey+1); }}>أضف صنف تاني</button>
      <label className="block text-sm"><input type="checkbox" name="receive" className="me-2" /> استلم الأصناف وأضف الكميات للمخزون دلوقتي</label>
      <button className="btn-primary" disabled={busy}>{busy ? 'جاري التسجيل…' : 'احفظ طلب الشراء'}</button>
      {message && <p role="status" className="text-sm">{message}</p>}
    </form>
  </details>;
}

export function ReceivePurchase({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function receive(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/purchases?id=${encodeURIComponent(id)}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'receive' }),
      });
      if (response.ok) { router.refresh(); return; }
      const problem: { error?: string } = await response.json().catch(() => ({}));
      setError(problem.error === 'already_received' ? 'الطلب ده اتستلم قبل كده.'
        : problem.error === 'invalid_status' ? 'حالة الطلب مش بتسمح بالاستلام.'
        : 'مش قادر أستلم الطلب دلوقتي.');
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <div className="min-w-24">
    <button type="button" className="btn-primary px-2 py-1.5 text-xs" disabled={busy} onClick={() => void receive()}>
      {busy ? 'جاري…' : 'استلام'}
    </button>
    {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
  </div>;
}

export function SignInDetails({ email }: { email: string }) {
  const router = useRouter();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const messages: Record<string,string> = {
    wrong_password:'كلمة السر الحالية مش صحيحة.', weak_password:'كلمة السر الجديدة لازم فيها ٨ حروف على الأقل، مع حرف ورقم.',
    bad_email:'الإيميل مش صحيح.', nothing_to_change:'مفيش تغيير.', email_taken:'الإيميل مستخدم لحساب تاني.',
  };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get('next') !== data.get('again')) { setFeedback('كلمتا السر الجديدتان مختلفتان.'); return; }
    setBusy(true); setFeedback('');
    try {
      const response = await fetch('/api/admin/change-password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:data.get('email'),current:data.get('current'),next:data.get('next')})});
      if (!response.ok) { const problem: {error?:string} = await response.json(); setFeedback(messages[problem.error ?? ''] ?? 'مش قادر أحفظ التغيير دلوقتي.'); return; }
      form.reset(); router.refresh(); setFeedback('اتحفظ. الجلسات التانية اتقفلت.');
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="card max-w-xl space-y-4 p-5">
    <p className="text-sm text-black/60">غيّر بيانات دخول حسابك فقط. حفظ التغيير هيقفل جلساتك التانية.</p>
    <label className="block"><span className="label">الإيميل</span><input className="input" name="email" type="email" dir="ltr" defaultValue={email} autoComplete="username" /></label>
    <label className="block"><span className="label">كلمة السر الحالية</span><input className="input" type="password" name="current" required autoComplete="current-password" /></label>
    <label className="block"><span className="label">كلمة سر جديدة (اختياري)</span><input className="input" type="password" name="next" autoComplete="new-password" /></label>
    <label className="block"><span className="label">تأكيد كلمة السر الجديدة</span><input className="input" type="password" name="again" autoComplete="new-password" /></label>
    <button className="btn-primary" disabled={busy}>{busy ? 'جاري الحفظ…' : 'احفظ'}</button>
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </form>;
}
