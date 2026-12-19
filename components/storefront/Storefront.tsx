import Link from 'next/link';
import { CategoryTiles } from '@/components/storefront/CategoryTiles';
import { Hero } from '@/components/storefront/Hero';
import { ProductCard } from '@/components/storefront/ProductCard';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { navCategories, money } from '@/lib/storefront';
import type { Category, DeliveryRules, Product } from '@/lib/types';

interface Props {
  products: Product[];
  categories: Category[];
  delivery: DeliveryRules;
  pharmacy: { name: string; branch: string; phone: string; email: string; address: string; license: string };
}

export function Storefront({ products, categories, delivery, pharmacy }: Props) {
  const inStock = products.filter((product) => product.inStock);
  const featured = inStock.slice(0, 8);

  return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية: النموذج بيحفظ رقم مقنّع ومش بيحفظ العنوان خالص.
      </div>

      <StoreHeader pharmacy={pharmacy} nav={navCategories(products, categories)} />

      <main>
        <Hero products={products} categories={categories} delivery={delivery} pharmacy={pharmacy} />

        <CategoryTiles products={products} categories={categories} />

        <section className="bg-page">
          <div className="sf-container py-10 sm:py-12">
            <div className="sf-section-head">
              <div>
                <h2 className="sf-h2">متوفر دلوقتي</h2>
                <p className="mt-1 text-sm text-black/55">أصناف موجودة في الفرع ومتاحة للطلب.</p>
              </div>
              <Link href="/shop" className="text-sm font-semibold text-leaf-700 hover:underline">شوف الكل ←</Link>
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
