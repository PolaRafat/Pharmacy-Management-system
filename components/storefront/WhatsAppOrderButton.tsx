'use client';

import { useState } from 'react';
import { whatsappUrl, withOrderNumber, WHATSAPP_DISPLAY, WHATSAPP_IS_DEMO } from '@/lib/whatsapp';

const REF_KEY = 'pharmacy-demo-wa-ref';

/** One reference per cart contents, so a double click cannot create two orders. */
function referenceFor(items: { id: string; qty: number }[]): string {
  const signature = items.map((item) => `${item.id}x${item.qty}`).sort().join('|');
  try {
    const raw = window.localStorage.getItem(REF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { signature?: string; ref?: string };
      if (parsed?.signature === signature && typeof parsed.ref === 'string') return parsed.ref;
    }
  } catch { /* a blocked store just means a fresh reference */ }
  const ref = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try { window.localStorage.setItem(REF_KEY, JSON.stringify({ signature, ref })); } catch { /* ignore */ }
  return ref;
}

function clearReference(): void {
  try { window.localStorage.removeItem(REF_KEY); } catch { /* ignore */ }
}

/**
 * Opens WhatsApp with the order typed into the message box. When the cart lines are
 * passed, the order is recorded on the site first and its number leads the message;
 * the pharmacy's queue then holds the row until a pharmacist accepts it.
 */
export function WhatsAppOrderButton({
  text,
  items,
  disabled = false,
  variant = 'solid',
}: {
  text: string;
  items?: { id: string; qty: number }[];
  disabled?: boolean;
  variant?: 'solid' | 'outline';
}) {
  const [busy, setBusy] = useState(false);
  const records = Boolean(items && items.length > 0) && !disabled;
  const href = whatsappUrl(text);

  async function onClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (disabled) { event.preventDefault(); return; }
    if (!records || busy) return;
    event.preventDefault();
    setBusy(true);
    const tab = window.open('', '_blank');
    try {
      const response = await fetch('/api/orders/whatsapp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items, ref: referenceFor(items ?? []) }),
      });
      const data = (await response.json().catch(() => null)) as { order?: { no?: string } } | null;
      const no = data?.order?.no;
      if (!response.ok || !no) throw new Error('not recorded');
      clearReference();
      const target = whatsappUrl(withOrderNumber(text, no));
      if (tab) tab.location.href = target;
      else window.location.href = target;
    } catch {
      if (tab) tab.close();
      window.location.href = href;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <a
        href={disabled ? undefined : href}
        onClick={onClick}
        target={records ? undefined : '_blank'}
        rel="noopener noreferrer"
        aria-disabled={disabled}
        data-testid="wa-order"
        className={`flex w-full items-center justify-center gap-2 rounded-control border px-4 py-2.5 text-sm font-semibold transition ${
          disabled
            ? 'pointer-events-none border-line bg-black/5 text-black/35'
            : variant === 'outline'
              ? 'border-[#25d366] bg-white text-[#128c4a] hover:bg-[#25d366]/10'
              : 'border-[#25d366] bg-[#25d366] text-white hover:bg-[#1ebe5b]'
        }`}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.32 4.97L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2Zm5.8 14.03c-.24.68-1.4 1.3-1.94 1.35-.54.05-1.04.24-3.5-.72-2.96-1.17-4.83-4.22-4.98-4.42-.15-.2-1.18-1.57-1.18-3s.75-2.13 1.02-2.42c.27-.29.58-.36.78-.36.2 0 .4 0 .57.01.19.01.44-.07.68.52.25.6.85 2.07.93 2.22.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.26 1.63 2.04 1.12 1 2.06 1.31 2.36 1.46.3.15.47.13.65-.08.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.5.22.57.35.07.12.07.72-.17 1.4Z" />
        </svg>
        {busy ? 'بنجهّز الطلب…' : 'اطلب على واتساب'}
      </a>
      <p className="mt-1.5 text-center text-[11px] text-black/40">
        {WHATSAPP_IS_DEMO ? `رقم واتساب تجريبي للعرض: ${WHATSAPP_DISPLAY}` : WHATSAPP_DISPLAY}
      </p>
    </div>
  );
}
