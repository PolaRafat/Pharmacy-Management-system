import { json } from '@/lib/http';
import { query } from '@/lib/db';
import { DELIVERY } from '@/lib/orders';
import type { Category, Product } from '@/lib/types';

interface ProductRow extends Omit<Product, 'inStock'> {}

export async function GET(): Promise<Response> {
  const [products, categories] = await Promise.all([
    query<ProductRow>(
      `select p.id, p.name_ar, p.brand, p.size, p.cat, p.price::float as price, p.tags, p.medicine_id,
              p.rating::float as rating, p.rating_count as "ratingCount",
              p.compare_at_price::float as "compareAt", p.created_at as "createdAt",
              m.qty::int as stock
         from pharmacy.store_products p
         left join pharmacy.medicines m on m.id = p.medicine_id and m.active
        where p.active
        order by p.created_at desc, p.id`,
    ),
    query<Category>('select id, name_en, name_ar from pharmacy.categories order by name_en'),
  ]);

  return json({
    products: products.map((p) => ({ ...p, inStock: p.medicine_id ? (p.stock ?? 0) > 0 : true })),
    categories,
    delivery: DELIVERY,
  });
}
