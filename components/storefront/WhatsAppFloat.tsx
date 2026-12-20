'use client';

import { usePathname } from 'next/navigation';
import { buildEnquiryMessage, whatsappUrl, WHATSAPP_DISPLAY, WHATSAPP_IS_DEMO } from '@/lib/whatsapp';

/**
 * One green WhatsApp button on every storefront page, so the option is visible before a
 * customer has anything in the cart. It stays out of the admin and sits in the corner
 * where it cannot cover a control: a floating pill on wide screens, and on phones the same
 * link sits in the sticky header so nothing on the page is ever hidden behind it.
 */
export function WhatsAppFloat() {
  const pathname = usePathname();
  if (pathname.startsWith('/admin')) return null;
  const href = whatsappUrl(buildEnquiryMessage());
  const note = WHATSAPP_IS_DEMO ? `رقم تجريبي: ${WHATSAPP_DISPLAY}` : WHATSAPP_DISPLAY;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="wa-float"
      title={note}
      aria-label={`اطلب على واتساب، ${note}`}
      className="hidden fixed bottom-4 start-4 z-30 sm:flex items-center gap-2 rounded-full bg-[#25d366] px-4 py-3 text-white shadow-lg ring-2 ring-white/70 transition hover:bg-[#1ebe5b] sm:bottom-5 sm:start-5"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.32 4.97L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2Zm5.8 14.03c-.24.68-1.4 1.3-1.94 1.35-.54.05-1.04.24-3.5-.72-2.96-1.17-4.83-4.22-4.98-4.42-.15-.2-1.18-1.57-1.18-3s.75-2.13 1.02-2.42c.27-.29.58-.36.78-.36.2 0 .4 0 .57.01.19.01.44-.07.68.52.25.6.85 2.07.93 2.22.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.26 1.63 2.04 1.12 1 2.06 1.31 2.36 1.46.3.15.47.13.65-.08.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.5.22.57.35.07.12.07.72-.17 1.4Z" />
      </svg>
      <span className="hidden text-[13px] font-bold leading-tight sm:block">
        اطلب على واتساب
        <span className="block text-[10px] font-normal text-white/85">{WHATSAPP_IS_DEMO ? 'رقم تجريبي' : ''}</span>
      </span>
    </a>
  );
}
