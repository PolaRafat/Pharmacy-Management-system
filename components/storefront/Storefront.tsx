import Image from 'next/image';
import Link from 'next/link';
import { ProductCard, money } from '@/components/storefront/ProductCard';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { categoryLabel } from '@/lib/storefront';
import type { Category, DeliveryRules, Product } from '@/lib/types';

interface Props {
  products: Product[];
  categories: Category[];
  delivery: DeliveryRules;
  pharmacy: { name: string; branch: string; phone: string; email: string; address: string; license: string };
}

export function Storefront({ products, categories, delivery, pharmacy }: Props) {
  const counts = new Map<string, number>();
  for (const product of products) if (product.cat) counts.set(product.cat, (counts.get(product.cat) ?? 0) + 1);
  const catTiles = [...counts.entries()]
    .map(([id, count]) => ({ id, label: categoryLabel(categories, id), count }))
    .sort((a, b) => b.count - a.count);
  const inStock = products.filter((product) => product.inStock);
  const featured = inStock.slice(0, 8);
  const navCategories = categories.filter((category) => counts.has(category.id));

  return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية: النموذج بيحفظ رقم مقنّع ومش بيحفظ العنوان خالص.
      </div>

      <StoreHeader pharmacy={pharmacy} nav={catTiles} />

      <main>
        <section className="sf-container pt-8 sm:pt-12">
          <div className="grid items-center gap-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12">
            <div>
              <span className="sf-eyebrow">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-500" />
                توصيل في أسيوط خلال {delivery.minutes} دقيقة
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
                <Link href="/shop" className="btn-primary px-5 py-2.5">اتسوق دلوقتي</Link>
                <a href="#categories" className="btn-secondary px-5 py-2.5">شوف الأقسام</a>
              </div>
              <dl className="mt-8 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-5">
                <div><dt className="text-[11px] text-black/50">أصناف متوفرة</dt><dd className="num mt-1 text-lg font-bold">{inStock.length}</dd></div>
                <div><dt className="text-[11px] text-black/50">التوصيل</dt><dd className="mt-1 text-lg font-bold">{money(delivery.fee)}</dd></div>
                <div><dt className="text-[11px] text-black/50">الحد الأدنى</dt><dd className="mt-1 text-lg font-bold">{money(delivery.minOrder)}</dd></div>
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

        <section id="categories" className="sf-section scroll-mt-24">
          <div className="sf-section-head">
            <div>
              <h2 className="sf-h2">اتفرج على الأقسام</h2>
              <p className="mt-1 text-sm text-black/55">الأقسام اللي فيها أصناف معروضة فعلاً في الكتالوج.</p>
            </div>
            <Link href="/shop" className="text-sm font-semibold text-brand-800 hover:underline">كل المنتجات ←</Link>
          </div>
          <div className="sf-scroll-x -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
            {catTiles.map((cat) => (
              <Link key={cat.id} href={`/shop?cat=${cat.id}`} className="sf-tile w-[44%] shrink-0 snap-start text-right sm:w-auto">
                <span className="relative block aspect-[4/3] bg-brand-50">
                  <Image src={`/photos/cat-${cat.id}.jpg`} alt="" fill sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 20vw" className="object-cover" />
                </span>
                <span className="block px-3 py-2.5">
                  <span className="block text-sm font-bold leading-tight">{cat.label}</span>
                  <span className="num mt-0.5 block text-[11px] text-black/50">{cat.count} صنف</span>
                </span>
              </Link>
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
              <Link href="/shop" className="text-sm font-semibold text-brand-800 hover:underline">شوف الكل ←</Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {featured.map((product) => <ProductCard key={product.id} product={product} compact />)}
            </div>
          </div>
        </section>

        <section className="sf-container py-10 sm:py-12">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: `توصيل خلال ${delivery.minutes} دقيقة`, body: `داخل أسيوط، ${money(delivery.fee)}، ومجاني فوق ${money(delivery.freeOver)}.` },
              { title: 'الحد الأدنى للطلب', body: `${money(delivery.minOrder)} قبل التوصيل.` },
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
      </main>

      <StoreFooter pharmacy={pharmacy} />
    </div>
  );
}
