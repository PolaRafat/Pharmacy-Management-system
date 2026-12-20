/** One catalogue fact the assistant may quote. Nothing else about a product reaches the model. */
export interface ProductFact {
  id: string;
  name: string;
  brand: string | null;
  size: string | null;
  price: number;
  inStock: boolean;
  prescription: boolean;
  indications: string | null;
  category: string | null;
}

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

export type Handoff = 'none' | 'pharmacist' | 'whatsapp';

export interface AssistantReply {
  text: string;
  productIds: string[];
  handoff: Handoff;
}

export interface AssistantInput {
  message: string;
  history: Turn[];
  products: ProductFact[];
  /** True when the message must go to a pharmacist before anything else. */
  handoffOnly: boolean;
}

export interface AssistantProvider {
  name: string;
  reply(input: AssistantInput): Promise<AssistantReply>;
}

export const SAFE_REPLY =
  'السؤال ده محتاج الصيدلي. أنا مساعد تجريبي ومش بديل عن الدكتور، ومش بقدر أقول تشخيص ولا جرعة. ابعتلنا على واتساب أو كلّم الصيدلي وهو هيساعدك.';

export const DEMO_NOTE = 'مساعد تجريبي، مش دكتور ومش بديل عن الصيدلي.';
