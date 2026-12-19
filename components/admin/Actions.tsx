'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { OrderStatus } from '@/lib/orders';

async function action(path: string, method: 'POST' | 'PATCH', data?: object) {
  const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
  return { ok: response.ok, status: response.status };
}

export function LoginForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await action('/api/admin/login', 'POST', { email: data.get('email'), password: data.get('password') });
      if (result.ok) router.refresh();
      else setError(result.status === 429 ? 'محاولات كتير. جرّب تاني بعد شوية.' : result.status === 401 ? 'الإيميل أو كلمة السر مش صحيحة.' : 'مش قادر أسجّل الدخول دلوقتي.');
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <form className="space-y-4" onSubmit={submit}>
    <label className="block"><span className="label">الإيميل</span><input className="input" dir="ltr" type="email" name="email" autoComplete="username" required /></label>
    <label className="block"><span className="label">كلمة السر</span><input className="input" dir="ltr" type="password" name="password" autoComplete="current-password" required /></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className="btn-primary w-full" disabled={busy}>{busy ? 'جاري الدخول…' : 'دخول'}</button>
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

export function PointOfSale({ inventory, tax }: { inventory: StockRecord[]; tax: number }) {
  const router = useRouter();
  const [item, select] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [payment, setPayment] = useState('Cash');
  const [discount, setDiscount] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const lines = inventory.filter((record) => quantities[record.id]);
  const subtotal = lines.reduce((sum, record) => sum + record.sell * (quantities[record.id] ?? 0), 0);
  const taxable = Math.round((subtotal - Math.round(subtotal * discount) / 100) * 100) / 100;
  const total = taxable + Math.round(taxable * tax) / 100;
  async function save() {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch('/api/admin/sales', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        items: lines.map((line) => ({ id: line.id, qty: quantities[line.id] })), payment, discountPct: discount,
      }) });
      if (!response.ok) { setFeedback(response.status === 409 ? 'المخزون مش كفاية.' : 'الفاتورة ما اتحفظتش.'); return; }
      const data: { invoice: { no: string; total: number } } = await response.json();
      setFeedback(`اتحفظت الفاتورة التجريبية ${data.invoice.no}${payment === 'Credit' ? ' كآجل (غير مدفوعة)' : ''}. الإجمالي: ${data.invoice.total.toFixed(2)} ج.م`);
      setQuantities({});
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }
  return <section className="card space-y-4 p-4">
    <p className="text-sm text-black/60">الفاتورة بتغيّر المخزون التجريبي. مفيش دفع حقيقي.</p>
    <label className="block"><span className="label">الصنف</span><select value={item} onChange={(event) => select(event.target.value)} className="input">
      <option value="">اختار صنف</option>{inventory.filter((record) => record.qty > 0 && record.sell > 0).map((record) => <option key={record.id} value={record.id}>{record.name} · {record.sell} ج.م</option>)}
    </select></label>
    <button className="btn-ghost" disabled={!item || busy} onClick={() => {
      const record = inventory.find((row) => row.id === item);
      if (record) setQuantities({ ...quantities, [item]: Math.min(record.qty, (quantities[item] ?? 0) + 1) });
    }}>أضف للسلة</button>
    {lines.length === 0 && <p className="text-sm text-black/60">السلة فاضية.</p>}
    {lines.map((record) => <div className="flex items-center justify-between rounded-lg bg-brand-50 p-2 text-sm" key={record.id}>
      <span>{record.name} × {quantities[record.id]}</span><button className="btn-ghost" disabled={busy} onClick={() => setQuantities({ ...quantities, [record.id]: Math.max(0, (quantities[record.id] ?? 0) - 1) })}>شيل وحدة</button>
    </div>)}
    <div className="grid gap-3 sm:grid-cols-2"><label><span className="label">الدفع</span>
      <select className="input" value={payment} onChange={(event) => setPayment(event.target.value)}><option value="Cash">كاش</option><option value="Card">بطاقة</option><option value="Wallet">محفظة</option><option value="Credit">آجل</option></select>
    </label><label><span className="label">الخصم (%)</span><input className="input" type="number" min={0} max={100} value={discount} onChange={(event) => setDiscount(Math.min(100, Math.max(0, Number(event.target.value))))} /></label></div>
    <p className="text-sm font-bold">الإجمالي شامل الضريبة: {total.toFixed(2)} ج.م</p>
    <button className="btn-primary" disabled={busy || !lines.length} onClick={() => void save()}>سجّل فاتورة تجريبية</button>
    {feedback && <p className="text-sm" role="status">{feedback}</p>}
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
  return <details className="card p-4"><summary className="cursor-pointer font-semibold text-brand-800">سجّل طلب شراء تجريبي</summary>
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
