import { SAFE_REPLY, type AssistantProvider, type ProductFact } from './types.ts';
import { normalizeArabic } from './guardrails.ts';

const money = (value: number) => `${value.toLocaleString('en-US')} ج.م`;

const priceIntent = ['سعر', 'كام', 'بكم', 'بكام', 'تمن'];
const stockIntent = ['متوفر', 'موجود', 'فاضي', 'خلص', 'مش موجود', 'مفيش'];
const orderIntent = ['اطلب', 'عايز', 'محتاج', 'هات', 'ضيف', 'ضيفه', 'السله'];

const has = (text: string, words: string[]) => words.some((word) => text.includes(normalizeArabic(word)));

function usable(products: ProductFact[]): ProductFact[] {
  return products.filter((product) => !product.prescription);
}

/**
 * The stub provider: no network, no key, deterministic answers built only from the
 * retrieved rows. It exists so the whole flow can be built, tested and reviewed before
 * an API key exists, and it stays available as a fallback.
 */
export const mockProvider: AssistantProvider = {
  name: 'mock',
  async reply(input) {
    if (input.handoffOnly) return { text: SAFE_REPLY, productIds: [], handoff: 'whatsapp' };

    const text = normalizeArabic(input.message);
    const products = usable(input.products);
    if (products.length === 0) {
      return {
        text: 'مش لاقي حاجة بالاسم ده في الكتالوج. جرّب اسم الدوا أو القسم، أو ابعتلنا على واتساب والصيدلي هيساعدك.',
        productIds: [],
        handoff: 'none',
      };
    }

    const first = products[0];
    if (first === undefined) return { text: SAFE_REPLY, productIds: [], handoff: 'whatsapp' };

    if (has(text, orderIntent)) {
      return {
        text: `تحت أمرك. ${first.name}${first.size ? ` (${first.size})` : ''} بسعر ${money(first.price)}. اضغط "أضف للسلة" تحت وهتلاقيه في السلة، ولو محتاج حاجة تانية قولي.`,
        productIds: products.slice(0, 2).map((product) => product.id),
        handoff: 'none',
      };
    }
    if (has(text, priceIntent)) {
      const lines = products.slice(0, 3).map((product) => `${product.name}${product.size ? ` (${product.size})` : ''}: ${money(product.price)}`);
      return { text: `الأسعار في الكتالوج: ${lines.join(' · ')}. الأسعار زي ما هي في الفرع.`, productIds: products.slice(0, 3).map((product) => product.id), handoff: 'none' };
    }
    if (has(text, stockIntent)) {
      const available = products.filter((product) => product.inStock);
      if (available.length === 0) {
        return { text: 'المنتجات دي مش متوفرة دلوقتي في الفرع. تحب الصيدلي يتواصل معاك لما توصل؟', productIds: [], handoff: 'whatsapp' };
      }
      const lines = available.slice(0, 3).map((product) => `${product.name}${product.size ? ` (${product.size})` : ''}`);
      return { text: `متوفر عندنا: ${lines.join(' · ')}.`, productIds: available.slice(0, 3).map((product) => product.id), handoff: 'none' };
    }

    const lines = products.slice(0, 3).map((product) => `${product.name}${product.size ? ` (${product.size})` : ''} — ${money(product.price)}${product.inStock ? '' : ' (مش متوفر دلوقتي)'}`);
    return {
      text: `لقيتلك: ${lines.join(' · ')}. تحب أضيف حاجة منهم للسلة؟`,
      productIds: products.slice(0, 3).map((product) => product.id),
      handoff: 'none',
    };
  },
};
