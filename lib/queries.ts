import { one, query } from './db';
import type { Category, Product } from './types';

interface ProductRow extends Omit<Product, 'inStock'> {}

export async function listProducts(): Promise<Product[]> {
  const rows = await query<ProductRow>(
    `select p.id, p.name_ar, p.brand, p.size, p.form, p.cat, p.price::float as price, p.tags, p.medicine_id,
            p.rating::float as rating, p.rating_count as "ratingCount",
            p.compare_at_price::float as "compareAt", p.created_at as "createdAt",
            m.qty::int as stock
       from pharmacy.store_products p
       left join pharmacy.medicines m on m.id = p.medicine_id and m.active
      where p.active
      order by p.created_at desc, p.id`,
  );
  return rows.map((row) => ({ ...row, inStock: row.medicine_id ? (row.stock ?? 0) > 0 : true }));
}

export async function listCategories(): Promise<Category[]> {
  return query<Category>('select id, name_en, name_ar from pharmacy.categories order by name_en');
}

export interface PharmacySettings {
  name: string;
  branch: string;
  phone: string;
  email: string;
  address: string;
  license: string;
}

export async function getPharmacySettings(): Promise<PharmacySettings> {
  const row = await one<PharmacySettings>(
    `select value->>'name' as name, value->>'branch' as branch, value->>'phone' as phone,
            value->>'email' as email, value->>'address' as address, value->>'license' as license
       from pharmacy.settings where key='pharmacy'`,
  );
  return row ?? { name: 'Pharmacy', branch: '', phone: '', email: '', address: '', license: '' };
}
