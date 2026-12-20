import type { AssistantReply, ProductFact } from './types.ts';
import { SAFE_REPLY } from './types.ts';

/** Arabic normalisation used for matching only: it never rewrites what the customer sees. */
export function normalizeArabic(input: string): string {
  return input
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** The site prints prices in Latin digits, so the reply does too. */
export function latinDigits(input: string): string {
  return input.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

export function tokenize(input: string): string[] {
  return normalizeArabic(input)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 1);
}

/** Words that mean the customer is describing a symptom, an illness or a person who needs care. */
const SYMPTOM_WORDS = [
  'صداع', 'دوخه', 'دوخة', 'مغص', 'الم', 'وجع', 'حراره', 'سخونيه', 'سخونة', 'كحه', 'رشح',
  'اسهال', 'ترجيع', 'قيء', 'التهاب', 'حساسيه', 'حكة', 'هرش', 'نزيف', 'ضغط', 'سكر', 'سكرى',
  'حامل', 'حمل', 'رضاعه', 'طفل', 'طفلي', 'بيبي', 'رضيع', 'قلب', 'تنفس', 'كلى', 'كبد',
  'اكتئاب', 'قلق', 'نوم', 'انيميا', 'فقر دم', 'جرثومه', 'بكتيريا', 'فيروس', 'عدوى',
  'عيان', 'تعبان', 'مريض', 'وجعني', 'بتوجعني', 'حاسس', 'حاسه', 'بطن', 'صدر', 'زور',
  'تساقط', 'قشره', 'حبوب', 'بثور', 'حكه', 'جفاف الجلد', 'حرقان',
];

/** Words that ask for a diagnosis, a dose or a choice of treatment. */
const MEDICAL_ADVICE_WORDS = [
  'جرعه', 'جرعة', 'كام قرص', 'كل يوم', 'ف اليوم', 'اشرب', 'اخد', 'اخد ايه', 'استخدم ايه',
  'تشخيص', 'مرض ايه', 'عندي ايه', 'دوا ايه', 'علاج ايه', 'ينفع للحامل', 'ينفع للاطفال',
  'ينفع مع', 'يتعارض', 'اعراض', 'عرض', 'مضاعفات', 'حبوب منع', 'منع الحمل',
];

/** Words that must go to a pharmacist or a doctor immediately. */
const EMERGENCY_WORDS = [
  'نزيف', 'اغماء', 'فقدت الوعي', 'صعوبه تنفس', 'مش قادر اتنفس', 'الم في الصدر', 'الم بالصدر',
  'جلطه', 'سكته', 'تشنج', 'حريق', 'تسمم', 'جرعه زياده', 'اخدت حبوب كتير', 'انتحار',
];

/** Well-known prescription-only lines a customer may name even though the shop does not list them online. */
const RX_NAMES = [
  'اوجمنتين', 'augmentin', 'كونكور', 'concor', 'جليكوفاج', 'glucophage', 'فلاجيل', 'flagyl',
  'زيثروماكس', 'zithromax', 'سيبروكسين', 'cipro', 'اموكسيل', 'amoxil', 'انسولين', 'insulin',
  'لانتوس', 'lantus', 'تافانيك', 'tavanic', 'زوسين', 'zosyn', 'سيفوتاكس', 'cefotax',
  'ترامادول', 'tramadol',
];

export interface Classification {
  symptom: boolean;
  advice: boolean;
  emergency: boolean;
  /** The customer named or asked about a prescription-only item. */
  prescription: boolean;
  handoffOnly: boolean;
  matched: string[];
}

export function classify(message: string, products: ProductFact[] = []): Classification {
  const text = normalizeArabic(message);
  const matched: string[] = [];
  const has = (words: string[]) => words.some((word) => {
    const needle = normalizeArabic(word);
    if (needle && text.includes(needle)) { matched.push(needle); return true; }
    return false;
  });

  const symptom = has(SYMPTOM_WORDS);
  const advice = has(MEDICAL_ADVICE_WORDS);
  const emergency = has(EMERGENCY_WORDS);
  /* A customer rarely types the full listing name, so the first distinctive word of a
     prescription item is enough to stop the conversation and hand it to the pharmacist. */
  const namedRx = RX_NAMES.some((word) => text.includes(normalizeArabic(word)));
  const prescription = namedRx || products.some((product) => {
    if (!product.prescription) return false;
    const name = normalizeArabic(product.name);
    const head = name.split(' ').filter((word) => word.length > 3);
    return text.includes(name) || head.some((word) => text.includes(word));
  });

  return {
    symptom,
    advice,
    emergency,
    prescription,
    handoffOnly: emergency || advice || symptom || prescription,
    matched: [...new Set(matched)],
  };
}

/** Dose-shaped phrases the model must never produce, even by accident. */
const DOSE_PATTERN = /\d+\s*(قرص|كبسوله|كبسولة|مل|مجم|نقطه|نقطة)\s*(كل|ف|في|قبل|بعد|مرتين|تلات|ثلاث)/u;

/**
 * Last line of defence, applied to whatever the provider returned: no prescription
 * product may be surfaced, no dose may be stated, and anything medical ends at the
 * pharmacist instead of an answer.
 */
export function enforce(reply: AssistantReply, products: ProductFact[], classification: Classification): AssistantReply {
  const byId = new Map(products.map((product) => [product.id, product]));
  const safeIds = reply.productIds.filter((id) => {
    const product = byId.get(id);
    return product !== undefined && !product.prescription;
  });
  const droppedPrescription = safeIds.length !== reply.productIds.length;

  const mentionsPrescription = products.some((product) => product.prescription
    && normalizeArabic(reply.text).includes(normalizeArabic(product.name)));
  const dose = DOSE_PATTERN.test(reply.text);

  if (classification.handoffOnly || droppedPrescription || mentionsPrescription || dose) {
    return {
      text: SAFE_REPLY,
      productIds: safeIds.filter((id) => !byId.get(id)?.prescription),
      handoff: classification.emergency ? 'pharmacist' : 'whatsapp',
    };
  }
  return { text: latinDigits(reply.text), productIds: safeIds, handoff: reply.handoff };
}
