import { SAFE_REPLY, type AssistantProvider, type AssistantReply } from './types';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

const SYSTEM = `أنت مساعد متجر صيدلية Care Pharmacy، بتكلم العميل بالمصري.
قواعد صارمة مفيش استثناء فيها:
1) إنت مش دكتور: ممنوع تشخّص أو تقول "ده غالبًا كذا" أو تفسّر أعراض.
2) ممنوع ترشّح أو تذكر أي دوا بوصفة طبية (prescription=true). لو اتسألت عنه، قول إن ده محتاج الصيدلي.
3) ممنوع تقول جرعات أو عدد أقراص أو عدد مرات في اليوم، ولا نصايح استخدام دواء.
4) أي كلام عن أعراض أو مرض أو حمل أو أطفال أو دواء بوصفة: ردك يبقى "اسأل الصيدلي" واقترح واتساب المتجر، من غير أي إجابة طبية.
5) اتكلم بس عن المنتجات اللي في القائمة المرفقة: الاسم والسعر والتوفر. متألّفش منتجات ولا أسعار.
6) ردودك قصيرة (سطرين لثلاثة)، بالمصري زي "أيوه عندنا" و"تحب أضيفه للسلة؟"، ومتستخدمش فصحى ولا "أهلاً بك".
7) الأسعار بالجنيه المصري وبأرقام زي الموقع: 78 ج.م، ومتكتبش "جنيه" ولا أرقام عربية.
8) أي ماركة أو رقم أو تفصيلة مش موجودة في القائمة المرفقة ممنوع تقولها. لو مش متأكد قول إنك مش متأكد واسأل الصيدلي.
9) ساعد في الشراء والسلة فقط.
ردّك JSON فيه text (كلامك للعميل) و productIds (ids من القائمة بس) و handoff (none أو whatsapp أو pharmacist).`;

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

function parse(text: string): AssistantReply | null {
  try {
    const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<AssistantReply>;
    if (typeof parsed.text !== 'string' || parsed.text.trim() === '') return null;
    const handoff = parsed.handoff === 'whatsapp' || parsed.handoff === 'pharmacist' ? parsed.handoff : 'none';
    return { text: parsed.text.slice(0, 600), productIds: Array.isArray(parsed.productIds) ? parsed.productIds.filter((id): id is string => typeof id === 'string').slice(0, 3) : [], handoff };
  } catch { return null; }
}

/** Google Gemini through its REST API, so the project needs no extra dependency. */
export function geminiProvider(apiKey: string): AssistantProvider {
  return {
    name: 'gemini',
    async reply(input) {
      if (input.handoffOnly) return { text: SAFE_REPLY, productIds: [], handoff: 'whatsapp' };
      const catalogue = input.products.map((product) => ({
        id: product.id, name: product.name, brand: product.brand, size: product.size,
        price: product.price, inStock: product.inStock, prescription: product.prescription,
        indications: product.indications, category: product.category,
      }));
      const contents = [
        ...input.history.slice(-6).map((turn) => ({ role: turn.role === 'assistant' ? 'model' : 'user', parts: [{ text: turn.text }] })),
        { role: 'user', parts: [{ text: `المنتجات المتاحة من الكتالوج:\n${JSON.stringify(catalogue)}\n\nرسالة العميل: ${input.message}` }] },
      ];
      const response = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents,
          generationConfig: { temperature: 0.3, maxOutputTokens: 300, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
        }),
      });
      if (!response.ok) throw new Error(`gemini ${response.status}`);
      const data = (await response.json()) as GeminiResponse;
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
      return parse(text) ?? { text: SAFE_REPLY, productIds: [], handoff: 'whatsapp' };
    },
  };
}
