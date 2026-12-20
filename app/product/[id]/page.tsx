import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddToCart } from '@/components/storefront/AddToCart';
import { WhatsAppOrderButton } from '@/components/storefront/WhatsAppOrderButton';
import { ProductCard } from '@/components/storefront/ProductCard';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { categoryLabel, money, navCategories } from '@/lib/storefront';
import { Price } from '@/components/storefront/Stars';
import { getPharmacySettings, listCategories, listProducts } from '@/lib/queries';
import { DELIVERY } from '@/lib/orders';
import { buildProductMessage } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const products = await listProducts();
  const product = products.find((row) => row.id === id);
  return { title: product ? `${product.name_ar} — صيدلية النموذج` : 'المنتج غير موجود' };
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [products, categories, pharmacy] = await Promise.all([listProducts(), listCategories(), getPharmacySettings()]);
  const product = products.find((row) => row.id === id);
  if (!product) notFound();
    const related = products.filter((row) => row.cat === product.cat && row.id !== product.id).slice(0, 4);
  const label = product.cat ? categoryLabel(categories, product.cat) : '';

  return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية: النموذج بيحفظ رقم مقنّع ومش بيحفظ العنوان خالص.
      </div>
      <StoreHeader pharmacy={pharmacy} nav={navCategories(products, categories)} />
      <main className="sf-container py-6 sm:py-8">
        <nav aria-label="مسار التنقل" className="mb-4 flex flex-wrap items-center gap-1.5 text-[11px] text-black/45">
          <Link href="/" className="hover:text-brand-800">الرئيسية</Link>
          <span aria-hidden="true">/</span>
          <Link href="/shop" className="hover:text-brand-800">كل المنتجات</Link>
          {label ? <><span aria-hidden="true">/</span><Link href={`/shop?cat=${product.cat}`} className="hover:text-brand-800">{label}</Link></> : null}
          <span aria-hidden="true">/</span>
          <span className="text-black/70">{product.name_ar}</span>
        </nav>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10">
          <div className="relative aspect-square overflow-hidden rounded-[5px] border border-[#ececec] bg-white">
            <Image src={`/photos/${product.id}.jpg`} alt={product.name_ar} fill priority sizes="(max-width: 1023px) 100vw, 45vw" className="object-contain p-8" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className={`rounded-[3px] px-2 py-0.5 text-[11px] font-semibold ${product.inStock ? 'bg-leaf-50 text-leaf-700' : 'bg-danger-50 text-danger-700'}`}>
                {product.inStock ? 'متوفر' : 'خلص'}
              </span>
              {label ? <Link href={`/shop?cat=${product.cat}`} className="text-[11px] font-semibold text-black/45 hover:text-leaf-700">{label}</Link> : null}
            </div>
            <h1 className="mt-2 text-[26px] font-bold leading-tight tracking-tight sm:text-[32px]">{product.name_ar}</h1>
            <p className="mt-1 text-sm text-black/55">{product.brand ?? 'بدون ماركة'}{product.size ? ` · ${product.size}` : ''}</p>
            <div className="mt-4 flex items-center gap-3">
              <Price price={product.price} compareAt={product.compareAt} size="lg" />
            </div>
            <p className="mt-1 text-xs text-black/45">السعر شامل الضريبة زي ما هو في الفرع. الدفع عند الاستلام.</p>

            <div className="mt-5">
              <AddToCart id={product.id} inStock={product.inStock} />
              <WhatsAppOrderButton variant="outline" text={buildProductMessage({ name: product.name_ar, size: product.size, price: product.price })} />
            </div>

            {product.tags ? (
              <div className="mt-5">
                <p className="text-xs font-semibold text-black/50">بيستخدم في</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {product.tags.split(' ').filter(Boolean).slice(0, 6).map((tag) => (
                    <span key={tag} className="rounded-full bg-black/[0.04] px-2.5 py-1 text-[11px] text-black/60">{tag}</span>
                  ))}
                </div>
              </div>
            ) : null}

            <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-line pt-4 text-xs text-black/55">
              <div><dt className="text-black/40">التوصيل</dt><dd className="mt-0.5 font-semibold text-ink">{money(DELIVERY.fee)} · خلال {DELIVERY.minutes} دقيقة</dd></div>
              <div><dt className="text-black/40">الحد الأدنى</dt><dd className="mt-0.5 font-semibold text-ink">{money(DELIVERY.minOrder)}</dd></div>
              <div><dt className="text-black/40">الدفع</dt><dd className="mt-0.5 font-semibold text-ink">كاش عند الاستلام</dd></div>
              <div><dt className="text-black/40">الاستبدال</dt><dd className="mt-0.5 font-semibold text-ink">مش محدد في النموذج</dd></div>
            </dl>
            <p className="mt-4 rounded-control bg-warning-50 px-3 py-2 text-[11px] leading-relaxed text-warning-800">
              ده نموذج تعليمي: المنتج بيانات تجريبية، ومفيش توصيل أو دفع حقيقي. الصورة توضيحية.
            </p>
          </div>
        </div>

        {related.length > 0 ? (
          <section className="mt-10">
            <div className="sf-section-head">
              <h2 className="sf-h2">من نفس القسم</h2>
              <Link href={`/shop?cat=${product.cat}`} className="text-sm font-semibold text-brand-800 hover:underline">شوف الكل ←</Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {related.map((row) => <ProductCard key={row.id} product={row} compact />)}
            </div>
          </section>
        ) : null}
      </main>
      <StoreFooter pharmacy={pharmacy} />
    </div>
  );
}
