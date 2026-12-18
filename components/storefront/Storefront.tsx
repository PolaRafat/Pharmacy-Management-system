'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DELIVERY, priceCart } from '@/lib/orders';
import type { Category, DeliveryRules, Product } from '@/lib/types';

interface Props {
  products: Product[];
  categories: Category[];
  delivery: DeliveryRules;
}

interface Customer {
  id: string;
  name: string | null;
  phone: string | null;
}

interface OrderSummary {
  no: string;
  total: number;
  status: string;
  created_at: string;
  lines: number;
}

type Panel = 'none' | 'cart' | 'checkout' | 'account' | 'done';

const money = (value: number): string => `${value.toLocaleString('en-US')} ج.م`;

const STATUS_AR: Record<string, string> = {
  new: 'جديد',
  preparing: 'بيتجهز',
  out: 'مع المندوب',
  delivered: 'اتسلّم',
  cancelled: 'اتلغى',
};

export function Storefront({ products, categories, delivery }: Props) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [panel, setPanel] = useState<Panel>('none');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [lastOrder, setLastOrder] = useState<{ no: string; total: number } | null>(null);
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<'cod' | 'wallet'>('cod');
  const [area, setArea] = useState('المنطقة ١');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');

  const rules = delivery ?? DELIVERY;

  const sessionVersion = useRef(0);
  const loadMe = useCallback(async () => {
    const version = ++sessionVersion.current;
    try {
      const response = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!response.ok) throw new Error('Session lookup failed');
      const data: { customer: Customer | null } = await response.json();
      if (version !== sessionVersion.current) return;
      setCustomer(data.customer);
      if (!data.customer) { setOrders([]); return; }
      const list = await fetch('/api/orders', { cache: 'no-store' });
      if (!list.ok) throw new Error('Order lookup failed');
      const payload: { orders: OrderSummary[] } = await list.json();
      if (version === sessionVersion.current) setOrders(payload.orders);
    } catch {
      if (version === sessionVersion.current) setError('مش قادر أحمّل بيانات الحساب. جرّب تاني.');
    }
  }, []);

  const signOut = async () => {
    ++sessionVersion.current;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Sign-out failed');
      setCustomer(null);
      setOrders([]);
      setAuthMode('login');
    } catch { setError('الخروج ما تمّش. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  const lines = useMemo(
    () => Object.entries(cart).map(([id, qty]) => ({ id, qty })),
    [cart],
  );
  const totals = useMemo(() => priceCart(lines, products, rules), [lines, products, rules]);
  const count = lines.reduce((sum, line) => sum + line.qty, 0);

  const visible = useMemo(() => {
    const needle = query.trim();
    return products.filter((product) => {
      const matchesCategory = category === 'all' || product.cat === category;
      const matchesText = needle.length === 0 || product.name_ar.includes(needle) || (product.brand ?? '').includes(needle);
      return matchesCategory && matchesText;
    });
  }, [products, query, category]);

  const add = (id: string): void => {
    setCart((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
    setError('');
  };
  const changeQty = (id: string, delta: number): void => {
    setCart((current) => {
      const next = { ...current };
      const value = (next[id] ?? 0) + delta;
      if (value <= 0) delete next[id];
      else next[id] = value;
      return next;
    });
  };
  const remove = (id: string): void => {
    setCart((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const submitAuth = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const path = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone, name, password }),
      });
      const data: { error?: string; message_ar?: string } = await response.json();
      if (!response.ok) {
        setError(
          data.error === 'phone_taken'
            ? 'الرقم ده عليه حساب بالفعل، سجّل دخول.'
            : data.error === 'bad_phone'
              ? 'اكتب رقم موبايل مصري صحيح.'
              : data.error === 'weak_password'
                ? 'كلمة السر ٦ حروف على الأقل.'
                : data.error === 'bad_name'
                  ? 'اكتب الاسم.'
                  : 'مش قادر أكمل، جرّب تاني.',
        );
        return;
      }
      setPassword('');
      setPhone('');
      setName('');
      await loadMe();
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  const placeOrder = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: lines,
          payment,
          address: { line1: 'عنوان تجريبي' },
        }),
      });
      const data: { order?: { no: string; total: number }; error?: string; minimum?: number } = await response.json();
      if (!response.ok || !data.order) {
        setError(
          data.error === 'below_minimum'
            ? `الحد الأدنى للطلب ${money(data.minimum ?? rules.minOrder)}.`
            : 'مش قادر أبعت الطلب، جرّب تاني.',
        );
        return;
      }
      setLastOrder({ no: data.order.no, total: data.order.total });
      setCart({});
      setPanel('done');
      await loadMe();
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  const authForm = (
                <div className="space-y-3">
                  <p className="text-xs leading-relaxed text-black/60">
                    دخول برقم الموبايل عشان تتابع طلبك. النموذج بيحفظ رقم مقنّع (أول ٣ وأخر رقمين) ومش بيحفظ العنوان.
                  </p>
                  <label className="block">
                    <span className="label">رقم الموبايل</span>
                    <input className="input" dir="ltr" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="01xxxxxxxxx" />
                  </label>
                  {authMode === 'register' ? (
                    <label className="block">
                      <span className="label">الاسم</span>
                      <input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="اسم تجريبي" />
                    </label>
                  ) : null}
                  <label className="block">
                    <span className="label">كلمة السر</span>
                    <input
                      className="input"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="٦ حروف على الأقل"
                    />
                  </label>
                  <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void submitAuth()}>
                    {busy ? '…' : authMode === 'register' ? 'حساب جديد' : 'دخول'}
                  </button>
                  <button
                    type="button"
                    className="w-full text-center text-xs text-brand-700"
                    onClick={() => { setAuthMode(authMode === 'register' ? 'login' : 'register'); setError(''); }}
                  >
                    {authMode === 'register' ? 'عندي حساب، دخول' : 'معنديش حساب، سجّل جديد'}
                  </button>
                </div>
  );

  return (
    <div className="min-h-screen">
      <div className="bg-ink px-4 py-2 text-center text-xs text-brand-100">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية: النموذج بيحفظ رقم مقنّع ومش بيحفظ العنوان خالص.
      </div>

      <header className="sticky top-0 z-20 border-b border-black/5 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-lg font-bold text-white">+</span>
            <div>
              <p className="text-sm font-bold leading-tight">Pharmacy</p>
              <p className="text-[11px] text-black/50">قالب موقع صيدلية</p>
            </div>
          </div>
          <div className="mx-auto hidden max-w-sm flex-1 md:block">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="input"
              placeholder="دوّر على دوا أو قسم…"
              aria-label="بحث"
            />
          </div>
          <button type="button" className="btn-ghost" onClick={() => setPanel('account')}>
            حسابي
          </button>
          <button type="button" className="btn-primary" onClick={() => setPanel('cart')}>
            السلة {count > 0 ? <span className="rounded-full bg-white/20 px-2 text-xs">{count}</span> : null}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24">
        <section className="grid items-center gap-6 py-8 md:grid-cols-2">
          <div>
            <p className="mb-2 inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">
              مفتوح لحد ٢ بالليل · فرع ٢٤ ساعة
            </p>
            <h1 className="text-3xl font-bold leading-tight md:text-4xl">الدوا يوصلك البيت</h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-black/60">
              تصفّح المنتجات وجرّب السلة وإتمام الطلب. مفيش توصيل أو دفع حقيقي.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href="#products" className="btn-primary">شوف الأقسام</a>
              <button type="button" className="btn-ghost" onClick={() => setPanel('cart')}>السلة</button>
            </div>
          </div>
          <div className="card relative isolate overflow-hidden bg-ink p-5 text-white">
            <Image src="/photos/hero.jpg" alt="" fill sizes="(max-width: 767px) 100vw, 50vw" priority className="-z-20 object-cover" />
            <div className="absolute inset-0 -z-10 bg-ink/85" />
            <p className="text-xs font-semibold text-brand-100">مثال لفرع في النموذج</p>
            <p className="mt-1 text-lg font-bold">فرع ٣ · المنطقة ٣</p>
            <p className="mt-1 text-sm text-brand-100">● شغال ٢٤ ساعة · مفتوح ٢٤ ساعة</p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px] text-black/60">
              <div className="rounded-xl bg-brand-50 px-2 py-3">توصيل ٤٥ دقيقة</div>
              <div className="rounded-xl bg-brand-50 px-2 py-3">دفع عند الاستلام</div>
              <div className="rounded-xl bg-brand-50 px-2 py-3">بيانات تجريبية</div>
            </div>
          </div>
        </section>

        <section id="products" className="pt-4">
          <p className="mb-3 text-xs text-black/60">الصور توضيحية ومش لمنتجات حقيقية.</p>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={category === 'all' ? 'btn-primary' : 'btn-ghost'}
            >
              الكل
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={category === cat.id ? 'btn-primary' : 'btn-ghost'}
              >
                {cat.name_ar}
              </button>
            ))}
          </div>
          <div className="mb-3 md:hidden">
            <input value={query} onChange={(event) => setQuery(event.target.value)} className="input" placeholder="دوّر على دوا…" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {visible.map((product) => (
              <article key={product.id} className="card flex flex-col gap-2 p-4">
                {/^p(?:[1-9]|1[0-9]|2[0-5])$/.test(product.id) && <div className="relative aspect-[2/1] overflow-hidden rounded-xl bg-brand-50">
                  <Image src={`/photos/${product.id}.jpg`} alt="" fill sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw" className="object-cover" />
                </div>}
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold leading-snug">{product.name_ar}</h3>
                  <span
                    className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      product.inStock ? 'bg-brand-50 text-brand-700' : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {product.inStock ? 'متوفر' : 'خلص'}
                  </span>
                </div>
                <p className="text-[11px] text-black/50">
                  {product.brand ?? 'بدون ماركة'} · {product.size ?? ''}
                </p>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="text-sm font-bold">{money(product.price)}</span>
                  <button
                    type="button"
                    className="btn-ghost px-3 py-1.5 text-xs"
                    onClick={() => add(product.id)}
                    disabled={!product.inStock}
                  >
                    أضف
                  </button>
                </div>
              </article>
            ))}
            {visible.length === 0 ? (
              <p className="col-span-full rounded-2xl bg-white p-8 text-center text-sm text-black/50">
                مفيش نتايج للبحث ده. جرّب كلمة تانية أو اختار قسم مختلف.
              </p>
            ) : null}
          </div>
        </section>
      </main>

      {panel !== 'none' ? (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold">
                {panel === 'cart' ? 'السلة' : panel === 'checkout' ? 'إتمام الشراء' : panel === 'account' ? 'حسابي' : 'تم استلام طلبك'}
              </h2>
              <button type="button" className="btn-ghost px-3 py-1" onClick={() => setPanel('none')}>اقفل</button>
            </div>

            {error ? <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}

            {panel === 'cart' ? (
              <div className="space-y-3">
                {totals.lines.length === 0 ? (
                  <p className="rounded-xl bg-black/5 p-6 text-center text-sm text-black/50">السلة فاضية. ضيف دوا الأول.</p>
                ) : (
                  totals.lines.map((line) => (
                    <div key={line.product.id} className="flex items-center justify-between gap-2 rounded-xl border border-black/5 p-3">
                      <div>
                        <p className="text-sm font-semibold">{line.product.name_ar}</p>
                        <p className="text-[11px] text-black/50">{money(line.product.price)} × {line.qty}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" className="btn-ghost px-2 py-1" onClick={() => changeQty(line.product.id, -1)}>−</button>
                        <span className="w-6 text-center text-sm">{line.qty}</span>
                        <button type="button" className="btn-ghost px-2 py-1" onClick={() => changeQty(line.product.id, 1)}>+</button>
                        <button type="button" className="px-2 text-xs text-red-600" onClick={() => remove(line.product.id)}>شيل</button>
                      </div>
                    </div>
                  ))
                )}

                <label className="block">
                  <span className="label">منطقة التوصيل</span>
                  <select className="input" value={area} onChange={(event) => setArea(event.target.value)}>
                    <option value="المنطقة ١">المنطقة ١ · ٣٠ دقيقة · ٢٥ ج.م</option>
                    <option value="المنطقة ٢">المنطقة ٢ · ٤٠ دقيقة · ٢٥ ج.م</option>
                    <option value="المنطقة ٣">المنطقة ٣ · ٤٥ دقيقة · ٢٥ ج.م</option>
                  </select>
                </label>

                <dl className="space-y-1 rounded-xl bg-black/[0.03] p-3 text-sm">
                  <div className="flex justify-between"><dt>المجموع</dt><dd>{money(totals.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt>التوصيل</dt><dd>{totals.fee === 0 ? 'مجاني' : money(totals.fee)}</dd></div>
                  <div className="flex justify-between font-bold"><dt>الإجمالي</dt><dd>{money(totals.total)}</dd></div>
                </dl>

                {totals.belowMin ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    الحد الأدنى للطلب {money(rules.minOrder)}.
                  </p>
                ) : null}

                <button
                  type="button"
                  className="btn-primary w-full"
                  disabled={totals.lines.length === 0 || totals.belowMin}
                  onClick={() => setPanel('checkout')}
                >
                  كمّل الطلب
                </button>
              </div>
            ) : null}

            {panel === 'checkout' ? (
              customer ? (
                <div className="space-y-3">
                  <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800">
                    داخل كـ {customer.name ?? ''} · <span dir="ltr">{customer.phone ?? ''}</span>
                  </p>
                  <label className="block">
                    <span className="label">العنوان</span>
                    <input className="input" defaultValue="عنوان تجريبي" readOnly />
                  </label>
                  <p className="text-[11px] text-black/50">
                    النموذج مش بيحفظ العنوان. اللي بيتحفظ مكان ثابت، والرقم بيتحفظ مقنّع.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="label">المنطقة</span>
                      <input className="input" value={area} readOnly />
                    </label>
                    <label className="block">
                      <span className="label">المدينة</span>
                      <input className="input" value="أسيوط" readOnly />
                    </label>
                  </div>
                  <label className="block"><span className="label">طريقة الدفع التجريبية</span><select className="input" value={payment} onChange={(event) => setPayment(event.target.value === 'wallet' ? 'wallet' : 'cod')}><option value="cod">كاش عند الاستلام</option><option value="wallet">محفظة إلكترونية</option></select></label>
                  <dl className="space-y-1 rounded-xl bg-black/[0.03] p-3 text-sm">
                    <div className="flex justify-between"><dt>المجموع</dt><dd>{money(totals.subtotal)}</dd></div>
                    <div className="flex justify-between"><dt>التوصيل</dt><dd>{totals.fee === 0 ? 'مجاني' : money(totals.fee)}</dd></div>
                    <div className="flex justify-between font-bold"><dt>الإجمالي</dt><dd>{money(totals.total)}</dd></div>
                  </dl>
                  <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void placeOrder()}>
                    {busy ? 'بيبعت…' : 'أكّد الطلب'}
                  </button>
                  <p className="text-center text-[11px] text-black/50">طريقة الدفع للعرض فقط. مفيش دفع حقيقي.</p>
                </div>
              ) : (
                authForm
              )
            ) : null}

            {panel === 'account' ? (
              customer ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    {customer.name ?? ''} · <span dir="ltr">{customer.phone ?? ''}</span>
                  </p>
                  <h3 className="text-xs font-semibold text-black/50">طلباتي</h3>
                  {orders.length === 0 ? (
                    <p className="rounded-xl bg-black/5 p-4 text-center text-xs text-black/50">مفيش طلبات لسه.</p>
                  ) : (
                    orders.map((order) => (
                      <div key={order.no} className="flex items-center justify-between rounded-xl border border-black/5 p-3 text-sm">
                        <div>
                          <p className="font-semibold">{order.no}</p>
                          <p className="text-[11px] text-black/50">{new Date(order.created_at).toLocaleDateString('ar-EG')}</p>
                        </div>
                        <div className="text-left">
                          <p className="font-semibold">{money(order.total)}</p>
                          <p className="text-[11px] text-brand-700">{STATUS_AR[order.status] ?? order.status}</p>
                        </div>
                      </div>
                    ))
                  )}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    disabled={busy}
                    onClick={() => void signOut()}
                  >
                    خروج
                  </button>
                </div>
              ) : (
                authForm
              )
            ) : null}

            {panel === 'done' && lastOrder ? (
              <div className="space-y-3 text-center">
                <span aria-hidden="true" className="mx-auto grid size-12 place-items-center rounded-full bg-brand-50 text-brand-700">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
                </span>
                <p className="text-sm">وصلنا طلبك</p>
                <p className="text-sm text-black/60">
                  رقم الطلب <strong>{lastOrder.no}</strong> · الإجمالي <strong>{money(lastOrder.total)}</strong>
                </p>
                <p className="text-xs text-black/50">ده طلب تجريبي. مفيش اتصال أو توصيل أو دفع حقيقي.</p>
                <button type="button" className="btn-primary w-full" onClick={() => setPanel('account')}>
                  تابع طلباتك
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <footer className="border-t border-black/5 bg-white py-8 text-center text-xs text-black/50">
        نموذج تعليمي · البيانات تجريبية · لا يوجد دفع أونلاين
      </footer>
    </div>
  );
}
