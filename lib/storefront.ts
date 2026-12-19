import type { Category, Product } from './types';

const CAT_LABEL: Record<string, string> = {
  otc: 'أدوية بدون وصفة',
  supply: 'مستلزمات طبية',
  vit: 'فيتامينات ومكملات',
};

export function categoryLabel(categories: Category[], id: string): string {
  return categories.find((category) => category.id === id)?.name_ar ?? CAT_LABEL[id] ?? id;
}

export function navCategories(products: { cat: string | null }[], categories: Category[]): { id: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const product of products) if (product.cat) counts.set(product.cat, (counts.get(product.cat) ?? 0) + 1);
  return [...counts.entries()]
    .map(([id, count]) => ({ id, label: categoryLabel(categories, id), count }))
    .sort((a, b) => b.count - a.count);
}

export function money(value: number): string {
  return `${value.toLocaleString('en-US')} ج.م`;
}

/** Facet counts and price bounds computed from the products actually on offer. */
export function facetCounts(products: Product[], key: 'brand' | 'form'): { value: string; count: number }[] {
  const map = new Map<string, number>();
  for (const product of products) {
    const value = product[key];
    if (value) map.set(value, (map.get(value) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ar'));
}

export function priceBounds(products: Product[]): { min: number; max: number } {
  if (products.length === 0) return { min: 0, max: 0 };
  const prices = products.map((product) => product.price);
  return { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) };
}

/** Average of the demo catalogue's product ratings, weighted by nothing but the products themselves. */
export function catalogueRating(products: Product[]): { average: number; rated: number; reviews: number } {
  const rated = products.filter((product) => product.rating !== null);
  if (rated.length === 0) return { average: 0, rated: 0, reviews: 0 };
  const total = rated.reduce((sum, product) => sum + (product.rating ?? 0), 0);
  const reviews = rated.reduce((sum, product) => sum + (product.ratingCount ?? 0), 0);
  return { average: Math.round((total / rated.length) * 10) / 10, rated: rated.length, reviews };
}

export const FORM_LABEL = 'الشكل الدوائي';
