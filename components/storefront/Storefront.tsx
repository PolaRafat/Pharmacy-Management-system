'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DELIVERY, priceCart } from '@/lib/orders';
import type { Category, DeliveryRules, Product } from '@/lib/types';

interface Props {
  products: Product[];
  categories: Category[];
  delivery: DeliveryRules;
  pharmacy: { name: string; branch: string; phone: string; email: string; address: string; license: string };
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

export function Storefront({ products, categories, delivery, pharmacy }: Props) {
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

  const CAT_LABEL: Record<string, string> = {
    otc: 'أدوية بدون وصفة',
    supply: 'مستلزمات طبية',
    vit: 'فيتامينات ومكملات',
  };
  const catTiles = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of products) {
      if (product.cat) counts.set(product.cat, (counts.get(product.cat) ?? 0) + 1);
    }
    const known = categories
      .filter((cat) => counts.has(cat.id))
      .map((cat) => ({ id: cat.id, label: cat.name_ar, count: counts.get(cat.id) ?? 0 }));
    const extra = [...counts.keys()]
      .filter((id) => !categories.some((cat) => cat.id === id))
      .map((id) => ({ id, label: CAT_LABEL[id] ?? id, count: counts.get(id) ?? 0 }));
    return [...known, ...extra].sort((a, b) => b.count - a.count);
  }, [products, categories]);
  const inStock = products.filter((product) => product.inStock);
  const featured = inStock.slice(0, 8);
  const cartSubtotal = totals.subtotal;

  const searchBox = (extra: string) => (
    <label className={`relative block ${extra}`}>
      <span className="sr-only">بحث في المنتجات</span>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="input h-11 pe-10 text-sm"
        placeholder="دوّر على دوا أو قسم…"
        aria-label="بحث في المنتجات"
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-black/35">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></svg>
      </span>
    </label>
  );

  return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية: النموذج بيحفظ رقم مقنّع ومش بيحفظ العنوان خالص.
      </div>

      <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
        <div className="sf-container flex items-center gap-3 py-3">
          <a href="#top" className="flex shrink-0 items-center gap-2.5">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-control bg-brand-600 text-white">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 21s7-4.6 7-10a7 7 0 1 0-14 0c0 5.4 7 10 7 10Z" /><path d="M12 8v6M9 11h6" />
              </svg>
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-bold">{pharmacy.name}</span>
              <span className="block text-[11px] text-black/50">{pharmacy.branch || 'صيدلية'}</span>
            </span>
          </a>

          <nav aria-label="التنقل الرئيسي" className="mx-auto hidden items-center gap-1 lg:flex">
            <a className="rounded-control px-3 py-2 text-sm font-semibold text-black/70 transition hover:bg-brand-50 hover:text-brand-800" href="#categories">الأقسام</a>
            <a className="rounded-control px-3 py-2 text-sm font-semibold text-black/70 transition hover:bg-brand-50 hover:text-brand-800" href="#products">كل المنتجات</a>
            <button type="button" className="rounded-control px-3 py-2 text-sm font-semibold text-black/70 transition hover:bg-brand-50 hover:text-brand-800" onClick={() => setPanel('account')}>طلباتي</button>
            <a className="rounded-control px-3 py-2 text-sm font-semibold text-black/70 transition hover:bg-brand-50 hover:text-brand-800" href="#contact">تواصل معانا</a>
          </nav>

          <div className="ms-auto hidden w-full max-w-xs md:block lg:ms-0">{searchBox('')}</div>

          <button type="button" className="btn-secondary btn-sm ms-auto gap-1.5 lg:ms-0" onClick={() => setPanel('account')} aria-label="حسابي">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
            <span className="hidden sm:inline">{customer ? 'حسابي' : 'دخول'}</span>
          </button>

          <button type="button" className="btn-primary btn-sm gap-2" onClick={() => setPanel('cart')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h2l2.2 10.2a2 2 0 0 0 2 1.6h7.2a2 2 0 0 0 2-1.6L21 8H7" /><circle cx="10.5" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" /></svg>
            <span>السلة</span>
            {count > 0 ? <span className="rounded-full bg-white/25 px-1.5 text-[11px] leading-5">{count}</span> : null}
            {cartSubtotal > 0 ? <span className="hidden text-[11px] font-normal text-white/90 sm:inline">{money(cartSubtotal)}</span> : null}
          </button>
        </div>
        <div className="sf-container pb-3 md:hidden">{searchBox('')}</div>
      </header>

      <main id="top">
        <section className="sf-container pt-8 sm:pt-12">
          <div className="grid items-center gap-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12">
            <div>
              <span className="sf-eyebrow">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-500" />
                توصيل في أسيوط خلال {rules.minutes} دقيقة
              </span>
              <h1 className="sf-h1 mt-4">
                الدوا اللي محتاجه
                <span className="block text-brand-700">يوصلك لحد البيت</span>
              </h1>
              <p className="sf-lead mt-4 max-w-lg">
                اطلب من كتالوج الصيدلية أونلاين بنفس أسعار الفرع، واختار الدفع عند الاستلام.
                {' '}النموذج تجريبي: مفيش توصيل ولا دفع حقيقي، والبيانات كلها للعرض.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a href="#products" className="btn-primary px-5 py-2.5">اتسوق دلوقتي</a>
                <a href="#categories" className="btn-secondary px-5 py-2.5">شوف الأقسام</a>
              </div>
              <dl className="mt-8 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-5">
                <div>
                  <dt className="text-[11px] text-black/50">أصناف متوفرة</dt>
                  <dd className="num mt-1 text-lg font-bold">{inStock.length}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-black/50">التوصيل</dt>
                  <dd className="mt-1 text-lg font-bold">{money(rules.fee)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-black/50">الحد الأدنى</dt>
                  <dd className="mt-1 text-lg font-bold">{money(rules.minOrder)}</dd>
                </div>
              </dl>
            </div>

            <div className="relative">
              <div className="relative aspect-[5/4] max-h-[300px] overflow-hidden rounded-card border border-line bg-brand-50 sm:aspect-[16/10] sm:max-h-[360px] lg:aspect-[5/4] lg:max-h-none">
                <Image src="/photos/hero.jpg" alt="صيدلية — صورة توضيحية" fill priority sizes="(max-width: 1023px) 100vw, 48vw" className="object-cover" />
              </div>
              <div className="absolute -bottom-4 start-4 rounded-card border border-line bg-white px-4 py-3 shadow-card">
                <p className="text-[11px] text-black/50">متاح للطلب دلوقتي</p>
                <p className="num mt-0.5 text-base font-bold">{inStock.length} صنف في {catTiles.length} أقسام</p>
              </div>
            </div>
          </div>
        </section>

        <section id="categories" className="sf-section">
          <div className="sf-section-head">
            <div>
              <h2 className="sf-h2">اتفرج على الأقسام</h2>
              <p className="mt-1 text-sm text-black/55">الأقسام اللي فيها أصناف معروضة فعلاً في الكتالوج.</p>
            </div>
            <a href="#products" className="text-sm font-semibold text-brand-800 hover:underline">كل المنتجات ←</a>
          </div>
          <div className="sf-scroll-x -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
            {catTiles.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => { setCategory(cat.id); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
                className="sf-tile w-[44%] shrink-0 snap-start text-right sm:w-auto"
              >
                <span className="relative block aspect-[4/3] bg-brand-50">
                  <Image src={`/photos/cat-${cat.id}.jpg`} alt="" fill sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 20vw" className="object-cover" />
                </span>
                <span className="block px-3 py-2.5">
                  <span className="block text-sm font-bold leading-tight">{cat.label}</span>
                  <span className="num mt-0.5 block text-[11px] text-black/50">{cat.count} صنف</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="bg-page">
          <div className="sf-container py-10 sm:py-12">
            <div className="sf-section-head">
              <div>
                <h2 className="sf-h2">متوفر دلوقتي</h2>
                <p className="mt-1 text-sm text-black/55">أصناف موجودة في الفرع ومتاحة للطلب.</p>
              </div>
              <a href="#products" className="text-sm font-semibold text-brand-800 hover:underline">شوف الكل ←</a>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {featured.map((product) => (
                <article key={product.id} className="sf-card">
                  <div className="relative aspect-square bg-brand-50">
                    <Image src={`/photos/${product.id}.jpg`} alt="" fill sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 25vw" className="object-cover" />
                  </div>
                  <div className="flex flex-1 flex-col p-3">
                    <h3 className="text-sm font-bold leading-snug">{product.name_ar}</h3>
                    <p className="mt-1 text-[11px] text-black/50">{product.brand ?? 'بدون ماركة'}{product.size ? ` · ${product.size}` : ''}</p>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                      <span className="num text-sm font-bold">{money(product.price)}</span>
                      <button type="button" className="btn-primary btn-sm" onClick={() => add(product.id)}>أضف للسلة</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="sf-container py-10 sm:py-12">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: `توصيل خلال ${rules.minutes} دقيقة`, body: `داخل أسيوط، ${money(rules.fee)}، ومجاني فوق ${money(rules.freeOver)}.` },
              { title: 'الحد الأدنى للطلب', body: `${money(rules.minOrder)} قبل التوصيل.` },
              { title: 'الدفع عند الاستلام', body: 'كاش عند الباب، أو محفظة إلكترونية للعرض.' },
              { title: 'استفسار أو مساعدة', body: pharmacy.phone || pharmacy.email || 'بيانات التواصل في الفوتر.' },
            ].map((item) => (
              <div key={item.title} className="rounded-card border border-line bg-white p-4">
                <p className="text-sm font-bold">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-black/55">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="products" className="sf-container scroll-mt-24 pb-16 pt-2">
          <div className="sf-section-head">
            <div>
              <h2 className="sf-h2">كل المنتجات</h2>
              <p className="mt-1 text-sm text-black/55">الصور توضيحية ومش لمنتجات حقيقية. الأسعار زي ما هي في الفرع.</p>
            </div>
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`sf-chip ${category === 'all' ? 'sf-chip-on' : ''}`}
            >
              الكل
            </button>
            {catTiles.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`sf-chip ${category === cat.id ? 'sf-chip-on' : ''}`}
              >
                {cat.label}
                <span className="num text-[10px] opacity-70">{cat.count}</span>
              </button>
            ))}
          </div>
          <div className="mb-3 md:hidden">
            <input value={query} onChange={(event) => setQuery(event.target.value)} className="input" placeholder="دوّر على دوا…" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {visible.map((product) => (
              <article key={product.id} className="sf-card p-3">
                {/^p(?:[1-9]|1[0-9]|2[0-5])$/.test(product.id) && <div className="relative aspect-square overflow-hidden rounded-control bg-brand-50">
                  <Image src={`/photos/${product.id}.jpg`} alt="" fill sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw" className="object-cover" />
                </div>}
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold leading-snug">{product.name_ar}</h3>
                  <span
                    className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      product.inStock ? 'bg-brand-50 text-brand-700' : 'bg-danger-50 text-danger-700'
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

      <footer id="contact" className="border-t border-line bg-page">
        <div className="sf-container grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span aria-hidden="true" className="grid size-9 place-items-center rounded-control bg-brand-600 text-white">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-4.6 7-10a7 7 0 1 0-14 0c0 5.4 7 10 7 10Z" /><path d="M12 8v6M9 11h6" /></svg>
              </span>
              <div>
                <p className="text-sm font-bold">{pharmacy.name}</p>
                <p className="text-[11px] text-black/50">{pharmacy.branch}</p>
              </div>
            </div>
            <p dir="ltr" className="mt-3 text-right text-xs leading-relaxed text-black/55">{pharmacy.address}</p>
            {pharmacy.license ? <p className="mt-1 text-[11px] text-black/40">ترخيص {pharmacy.license}</p> : null}
          </div>

          <div>
            <p className="text-xs font-bold text-black/70">الموقع</p>
            <ul className="mt-3 space-y-2 text-xs text-black/55">
              <li><a className="hover:text-brand-800" href="#categories">الأقسام</a></li>
              <li><a className="hover:text-brand-800" href="#products">كل المنتجات</a></li>
              <li><button type="button" className="hover:text-brand-800" onClick={() => setPanel('account')}>طلباتي</button></li>
              <li><button type="button" className="hover:text-brand-800" onClick={() => setPanel('cart')}>السلة</button></li>
            </ul>
          </div>

          <div>
            <p className="text-xs font-bold text-black/70">تواصل معانا</p>
            <ul className="mt-3 space-y-2 text-xs text-black/55">
              {pharmacy.phone ? <li>تليفون: <span dir="ltr" className="num">{pharmacy.phone}</span></li> : null}
              {pharmacy.email ? <li>إيميل: <span dir="ltr">{pharmacy.email}</span></li> : null}
              <li>ساعات العمل غير محددة في إعدادات النموذج.</li>
            </ul>
          </div>

          <div>
            <p className="text-xs font-bold text-black/70">قبل ما تطلب</p>
            <p className="mt-3 text-xs leading-relaxed text-black/55">
              ده نموذج تعليمي. الطلبات بتتحفظ كبيانات تجريبية، ومفيش توصيل ولا دفع حقيقي،
              والرقم بيتحفظ مقنّع والعنوان مش بيتحفظ.
            </p>
          </div>
        </div>
        <div className="border-t border-line py-4 text-center text-[11px] text-black/45">
          {pharmacy.name} · نموذج تعليمي · البيانات تجريبية · لا يوجد دفع أونلاين
        </div>
      </footer>
    </div>
  );
}
