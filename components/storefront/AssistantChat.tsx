'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useCart } from '@/components/storefront/cart-store';
import { buildEnquiryMessage, whatsappUrl } from '@/lib/whatsapp';

interface ChatProduct {
  id: string;
  name: string;
  size: string | null;
  price: number;
  inStock: boolean;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  products?: ChatProduct[];
  handoff?: 'none' | 'pharmacist' | 'whatsapp';
}

const SESSION_KEY = 'pharmacy-demo-assistant';
const GREETING = 'أهلًا بيك في Care Pharmacy. أقدر أقولك الأسعار والتوفر وأضيف للسلة. لو الموضوع عرض أو دوا بوصفة، هحوّلك للصيدلي.';

const QUICK = ['عندكم حاجة للصداع؟', 'كام سعر بنادول؟', 'عايز أطلب فيتامين سي'];

function sessionId(): string {
  try {
    const saved = window.localStorage.getItem(SESSION_KEY);
    if (saved && /^[A-Za-z0-9-]{8,64}$/.test(saved)) return saved;
    const next = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '').slice(0, 32);
    window.localStorage.setItem(SESSION_KEY, next);
    return next;
  } catch {
    return `anon${Date.now()}`;
  }
}

export function AssistantChat() {
  const pathname = usePathname();
  const { add } = useCart();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: 'assistant', text: GREETING }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open, busy]);

  if (pathname.startsWith('/admin')) return null;

  async function send(text: string): Promise<void> {
    const message = text.trim().slice(0, 300);
    if (message.length < 2 || busy) return;
    setError('');
    setBusy(true);
    setInput('');
    const history = messages.filter((item) => item.text).slice(-6).map((item) => ({ role: item.role, text: item.text }));
    setMessages((current) => [...current, { role: 'user', text: message }]);
    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: sessionId(), message, history }),
      });
      const data = (await response.json().catch(() => null)) as { reply?: { text: string; handoff?: ChatMessage['handoff']; products?: ChatProduct[] }; error?: string } | null;
      if (!response.ok || !data?.reply) {
        setError(response.status === 429 ? 'بعتنى رسايل كتير في وقت قصير. جرّب بعد شوية أو كلّم الصيدلي.' : 'المساعد مش متاح دلوقتي. جرّب تاني أو كلّم الصيدلي على واتساب.');
        return;
      }
      setMessages((current) => [...current, { role: 'assistant', text: data.reply!.text, products: data.reply!.products, handoff: data.reply!.handoff }]);
    } catch {
      setError('النت مش متاح. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {open ? null : (
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        data-testid="assistant-open"
        aria-label={open ? 'اقفل المساعد' : 'اسأل مساعد المتجر'}
        className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full bg-forest-700 px-4 py-3 text-white shadow-pop transition hover:bg-forest-800 sm:bottom-5 sm:left-5"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.9 8.9 0 0 1-3.9-.9L3 21l1.9-4.6A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z" />
        </svg>
        <span className="hidden text-[13px] font-bold sm:block">اسأل المساعد</span>
      </button>
      )}

      {open ? (
        <section
          data-testid="assistant-panel"
          className="fixed inset-x-2 bottom-2 z-50 flex h-[78vh] flex-col overflow-hidden rounded-card border border-line bg-white shadow-pop sm:inset-x-auto sm:bottom-20 sm:left-5 sm:h-[560px] sm:w-[380px]"
          aria-label="مساعد المتجر"
        >
          <header className="flex items-start justify-between gap-2 border-b border-line bg-forest-700 px-4 py-3 text-white">
            <div>
              <p className="text-sm font-bold">مساعد Care Pharmacy</p>
              <p className="text-[11px] text-white/70">مساعد تجريبي، مش دكتور ومش بديل عن الصيدلي.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="اقفل" className="rounded-full p-1 text-white/80 transition hover:bg-white/10">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-page px-3 py-3" data-testid="assistant-messages">
            {messages.map((item, index) => (
              <div key={index} className={item.role === 'user' ? 'flex justify-start' : 'flex justify-end'}>
                <div className={`max-w-[85%] rounded-card px-3 py-2 text-[12.5px] leading-relaxed ${item.role === 'user' ? 'bg-forest-700 text-white' : 'border border-line bg-white text-ink'}`}>
                  <p className="whitespace-pre-wrap">{item.text}</p>
                  {item.products && item.products.length > 0 ? (
                    <ul className="mt-2 space-y-1.5">
                      {item.products.map((product) => (
                        <li key={product.id} className="rounded-control border border-line bg-page/60 p-2">
                          <p className="text-[12px] font-bold">{product.name}{product.size ? <span className="font-normal text-black/50"> ({product.size})</span> : null}</p>
                          <p className="num mt-0.5 text-[11.5px] text-brand-800">{product.price.toLocaleString('en-US')} ج.م{product.inStock ? '' : ' · مش متوفر دلوقتي'}</p>
                          <div className="mt-1.5 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!product.inStock}
                              onClick={() => add(product.id)}
                              className="rounded-full bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-brand-700 disabled:bg-black/10 disabled:text-black/40"
                            >
                              أضف للسلة
                            </button>
                            <Link href={`/product/${product.id}`} className="text-[11px] font-semibold text-brand-800 hover:underline">التفاصيل</Link>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {item.handoff && item.handoff !== 'none' ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <a href={whatsappUrl(buildEnquiryMessage())} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#25d366] px-2.5 py-1 text-[11px] font-bold text-white">كلّم الصيدلي على واتساب</a>
                      <Link href="/cart" className="text-[11px] font-semibold text-brand-800 hover:underline">روح للسلة</Link>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {busy ? <p className="text-end text-[11px] text-black/45">المساعد بيكتب…</p> : null}
            {error ? <p role="alert" className="rounded-control bg-red-50 px-2 py-1.5 text-[11.5px] text-red-700">{error}</p> : null}
          </div>

          {messages.length <= 1 ? (
            <div className="flex flex-wrap gap-1.5 border-t border-line bg-white px-3 py-2">
              {QUICK.map((prompt) => (
                <button key={prompt} type="button" onClick={() => void send(prompt)} className="rounded-full border border-line px-2.5 py-1 text-[11px] text-black/60 transition hover:border-brand-300 hover:text-brand-800">
                  {prompt}
                </button>
              ))}
            </div>
          ) : null}

          <form
            onSubmit={(event) => { event.preventDefault(); void send(input); }}
            className="flex items-center gap-2 border-t border-line bg-white px-3 py-2"
          >
            <input
              value={input}
              onChange={(event) => setInput(event.target.value.slice(0, 300))}
              placeholder="اكتب سؤالك…"
              aria-label="رسالتك للمساعد"
              className="sf-input-pill h-10 flex-1 text-[12.5px]"
              maxLength={300}
            />
            <button type="submit" disabled={busy || input.trim().length < 2} className="grid size-10 place-items-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 disabled:bg-black/10 disabled:text-black/40" aria-label="ابعت">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12H4M12 4l-8 8 8 8" /></svg>
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
