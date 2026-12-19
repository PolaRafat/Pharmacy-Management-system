import Image from 'next/image';
import Link from 'next/link';
import { navCategories } from '@/lib/storefront';
import type { Category, Product } from '@/lib/types';

export function CategoryTiles({ products, categories }: { products: Product[]; categories: Category[] }) {
  const tiles = navCategories(products, categories);
  return (
    <section id="categories" className="sf-container scroll-mt-24 py-10 sm:py-12">
      <div className="sf-section-head">
        <div>
          <h2 className="sf-h2">اتفرج على الأقسام</h2>
          <p className="mt-1 text-sm text-black/55">الأقسام اللي فيها أصناف معروضة فعلاً في الكتالوج، بالعدد الحقيقي.</p>
        </div>
        <Link href="/shop" className="text-sm font-semibold text-leaf-700 hover:underline">كل المنتجات ←</Link>
      </div>
      <div className="sf-scroll-x -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:justify-between sm:gap-4 sm:overflow-visible sm:px-0">
        {tiles.map((tile) => (
          <Link key={tile.id} href={`/shop?cat=${tile.id}`} className="group w-[88px] shrink-0 snap-start text-center sm:w-auto sm:flex-1">
            <span className="relative mx-auto block size-[74px] overflow-hidden rounded-full bg-[#f6f6f6] ring-1 ring-black/[0.06] sm:size-[88px] lg:size-[102px]">
              <Image src={`/photos/cat-${tile.id}.jpg`} alt="" fill sizes="(max-width: 639px) 74px, 102px" className="object-cover transition duration-300 group-hover:scale-105" />
            </span>
            <span className="mt-2 block text-[12.5px] font-bold leading-tight group-hover:text-leaf-700">{tile.label}</span>
            <span className="num mt-0.5 block text-[11px] text-black/45">{tile.count} صنف</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
