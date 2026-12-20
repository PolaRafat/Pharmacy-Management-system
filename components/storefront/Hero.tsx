import Image from 'next/image';
import Link from 'next/link';
import { HeroFinder } from '@/components/storefront/HeroFinder';
import { ProductCard } from '@/components/storefront/ProductCard';
import { Stars } from '@/components/storefront/Stars';
import { catalogueRating, facetCounts, money, navCategories } from '@/lib/storefront';
import type { Category, DeliveryRules, Product } from '@/lib/types';

export function Hero({ products, categories, delivery, pharmacy }: { products: Product[]; categories: Category[]; delivery: DeliveryRules; pharmacy: { name: string } }) {
  const inStock = products.filter((product) => product.inStock);
  const rating = catalogueRating(products);
  const tabs = navCategories(products, categories);
  const brands = facetCounts(products, 'brand').map((item) => item.value);
  const spotlight = [...inStock].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0))[0] ?? products[0];

  return (
    <section className="relative isolate overflow-hidden bg-forest-700 text-white">

      <div className="sf-container relative grid items-center gap-8 py-9 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12 lg:py-14">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11.5px] font-semibold text-white/90">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-leaf-200" />
            توصيل في أسيوط خلال {delivery.minutes} دقيقة
          </span>

          <h1 className="mt-4 text-[31px] font-extrabold leading-[1.16] tracking-tight sm:text-[42px] lg:text-[52px]">
            الدوا اللي محتاجه
            <span className="block">يوصلك لحد البيت</span>
          </h1>

          <p className="mt-4 max-w-lg text-[13.5px] leading-relaxed text-white/75 sm:text-[14.5px]">
            اطلب من كتالوج الصيدلية أونلاين بنفس أسعار الفرع، واختار الدفع عند الاستلام.
            النموذج تجريبي: مفيش توصيل ولا دفع حقيقي.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/shop" className="inline-flex items-center justify-center rounded-full bg-white px-6 py-3 text-[13.5px] font-bold text-forest-700 transition hover:bg-white/90">
              اتسوق دلوقتي
            </Link>
            <a href="#categories" className="inline-flex items-center justify-center rounded-full border border-white/45 px-6 py-3 text-[13.5px] font-bold text-white transition hover:bg-white/10">
              شوف الأقسام
            </a>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11.5px] text-white/75">
            <span className="flex items-center gap-1.5">
              <Stars rating={rating.average} count={null} size={13} />
              <span><span className="num font-bold text-white">{rating.average.toFixed(1)}</span> من 5</span>
            </span>
            <span aria-hidden="true" className="hidden h-3.5 w-px bg-white/25 sm:block" />
            <span>متوسط تقييم <span className="num font-bold text-white">{rating.rated}</span> صنف · بيانات تجريبية</span>
            <span aria-hidden="true" className="hidden h-3.5 w-px bg-white/25 sm:block" />
            <span><span className="num font-bold text-white">{inStock.length}</span> صنف متاح للطلب</span>
          </div>

          <dl className="mt-6 grid max-w-md grid-cols-3 gap-3 border-t border-white/15 pt-5">
            <div><dt className="text-[10.5px] text-white/55">التوصيل</dt><dd className="num mt-1 text-[14px] font-bold">{money(delivery.fee)}</dd></div>
            <div><dt className="text-[10.5px] text-white/55">الحد الأدنى</dt><dd className="num mt-1 text-[14px] font-bold">{money(delivery.minOrder)}</dd></div>
            <div><dt className="text-[10.5px] text-white/55">وقت التوصيل</dt><dd className="num mt-1 text-[14px] font-bold">{delivery.minutes} دقيقة</dd></div>
          </dl>
        </div>

        <div className="relative">
          <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-forest-800 sm:aspect-[16/11] lg:aspect-[5/4]">
            <Image src="/photos/hero-pharmacist.jpg" alt="صورة توضيحية لصيدلانية في صيدلية حديثة" fill priority sizes="(max-width: 1023px) 100vw, 46vw" className="object-cover object-[45%_18%]" />
            <span className="absolute top-3 start-3 rounded-full bg-black/40 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur">صورة توضيحية</span>
          </div>
          {spotlight ? (
            <div className="absolute -bottom-6 end-3 hidden w-[178px] rounded-[10px] text-ink shadow-pop sm:block">
              <ProductCard product={spotlight} compact />
            </div>
          ) : null}
        </div>
      </div>

      <div className="sf-container relative pb-7 lg:pb-9">
        <HeroFinder categories={tabs.map((tab) => ({ id: tab.id, label: tab.label }))} brands={brands} />
      </div>
    </section>
  );
}
