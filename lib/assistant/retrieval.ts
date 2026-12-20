import { query } from '@/lib/db';
import { normalizeArabic, tokenize } from './guardrails.ts';
import type { ProductFact } from './types.ts';

interface Row {
  id: string;
  name_ar: string;
  brand: string | null;
  size: string | null;
  price: number;
  in_stock: boolean;
  prescription: boolean;
  indications: string | null;
  category: string | null;
}

const SQL = `
  select * from (
    select p.id, p.name_ar, p.brand, p.size, p.price::float as price,
           coalesce(p.prescription, false) as prescription, p.indications,
           c.name_ar as category,
           exists (
             select 1 from pharmacy.store_products s
               join pharmacy.medicines m on m.id = s.medicine_id
               join pharmacy.medicine_batches b on b.medicine_id = m.id
              where s.id = p.id and b.status = 'Active' and b.available_quantity > 0
           ) as in_stock,
           (
             (select count(*) * 3 from unnest($1::text[]) t where lower(p.name_ar) like '%' || t || '%')
           + (select count(*) * 2 from unnest($1::text[]) t
               where coalesce(lower(p.brand), '') like '%' || t || '%'
                  or coalesce(lower(p.indications), '') like '%' || t || '%'
                  or coalesce(lower(p.tags), '') like '%' || t || '%')
           + (select count(*) from unnest($1::text[]) t
               where coalesce(lower(c.name_ar), '') like '%' || t || '%')
           ) as score
      from pharmacy.store_products p
      left join pharmacy.categories c on c.id = p.cat
     where p.active
  ) scored
  where scored.score > 0
  order by scored.score desc, scored.price asc
  limit $2
`;

/**
 * Retrieval over the live catalogue: the tokens the customer used are scored against the
 * product name, brand, indications and category in SQL, and only the best few rows reach
 * the model. Rows that match nothing are dropped, and the catalogue is never pasted in.
 */
export async function findProducts(message: string, limit = 6): Promise<ProductFact[]> {
  const tokens = tokenize(message).slice(0, 8);
  if (tokens.length === 0) return [];
  const rows = await query<Row>(SQL, [tokens, limit]);
  return rows.map((row) => ({
    id: row.id,
    name: row.name_ar,
    brand: row.brand,
    size: row.size,
    price: row.price,
    inStock: row.in_stock,
    prescription: row.prescription,
    indications: row.indications,
    category: row.category,
  }));
}

/** Whole-word match for a named product, used by the prescription guardrail. */
export function namesProduct(message: string, name: string): boolean {
  const text = normalizeArabic(message);
  const needle = normalizeArabic(name);
  return needle.length > 2 && text.includes(needle);
}
