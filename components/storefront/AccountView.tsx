'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { money } from '@/components/storefront/ProductCard';

interface Customer { id: string; name: string | null; phone: string | null }
interface OrderSummary { no: string; total: number; status: string; created_at: string; lines: number }

const STATUS_AR: Record<string, string> = { whatsapp: 'طلب واتساب', new: 'جديد', preparing: 'بيتجهز', out: 'مع المندوب', delivered: 'اتسلّم', cancelled: 'اتلغى' };

export function AccountView() {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [checked, setChecked] = useState(false);
  const [mode, setMode] = useState<'register' | 'login'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const me = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!me.ok) throw new Error('me');
      const data: { customer: Customer | null } = await me.json();
      setCustomer(data.customer);
      if (data.customer) {
        const list = await fetch('/api/orders', { cache: 'no-store' });
        if (list.ok) {
          const payload: { orders: OrderSummary[] } = await list.json();
          setOrders(payload.orders);
        }
      } else setOrders([]);
    } catch { setError('مش قادر أحمّل بيانات الحساب. جرّب تاني.'); }
    finally { setChecked(true); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch(mode === 'register' ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, name, password }),
      });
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
      await load();
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true);
    try { await fetch('/api/auth/logout', { method: 'POST' }); setCustomer(null); setOrders([]); }
    finally { setBusy(false); }
  };

  if (!checked) return <p className="text-sm text-black/50">بيحمّل…</p>;

  if (!customer) {
    return (
      <form onSubmit={submit} className="mx-auto max-w-md rounded-card border border-line bg-white p-5">
        <div className="flex gap-1 rounded-control bg-black/[0.04] p-1 text-xs font-semibold">
          <button type="button" onClick={() => setMode('login')} className={`flex-1 rounded-[6px] px-3 py-1.5 ${mode === 'login' ? 'bg-white shadow-card' : 'text-black/50'}`}>دخول</button>
          <button type="button" onClick={() => setMode('register')} className={`flex-1 rounded-[6px] px-3 py-1.5 ${mode === 'register' ? 'bg-white shadow-card' : 'text-black/50'}`}>حساب جديد</button>
        </div>
        {error ? <p className="mt-3 rounded-control bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p> : null}
        <div className="mt-3 space-y-3">
          {mode === 'register' ? <label className="block"><span className="label">الاسم</span><input className="input" value={name} onChange={(event) => setName(event.target.value)} required /></label> : null}
          <label className="block"><span className="label">رقم الموبايل</span><input className="input" dir="ltr" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="01xxxxxxxxx" required /></label>
          <label className="block"><span className="label">كلمة السر</span><input className="input" dir="ltr" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        </div>
        <button type="submit" className="btn-primary mt-4 w-full" disabled={busy}>{busy ? 'لحظة…' : mode === 'login' ? 'دخول' : 'إنشاء حساب'}</button>
        <p className="mt-3 text-[11px] leading-relaxed text-black/45">النموذج بيحفظ رقم مقنّع (أول ٣ وأخر رقمين) ومش بيحفظ العنوان.</p>
      </form>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between rounded-card border border-line bg-white p-4">
        <div>
          <p className="text-sm font-bold">{customer.name ?? ''}</p>
          <p dir="ltr" className="num text-xs text-black/50">{customer.phone ?? ''}</p>
        </div>
        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void signOut()}>خروج</button>
      </div>
      <div className="rounded-card border border-line bg-white">
        <div className="border-b border-line px-4 py-3 text-sm font-bold">طلباتي</div>
        {orders.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-black/55">مفيش طلبات لسه.</p>
            <Link href="/shop" className="btn-primary mt-3 inline-flex">اتسوق دلوقتي</Link>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {orders.map((order) => (
              <li key={order.no}>
                <Link href={`/account/orders/${order.no}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-brand-50/40" data-testid="order-link">
                <div>
                  <p className="num text-sm font-semibold">{order.no}</p>
                  <p className="text-[11px] text-black/45">{new Date(order.created_at).toLocaleDateString('ar-EG')} · {order.lines} صنف</p>
                </div>
                <div className="text-left">
                  <p className="num text-sm font-bold">{money(order.total)}</p>
                  <p className="text-[11px] font-semibold text-brand-700">{STATUS_AR[order.status] ?? order.status}</p>
                </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
