import type { Category } from './types';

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
