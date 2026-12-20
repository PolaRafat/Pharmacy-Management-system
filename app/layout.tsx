import type { Metadata } from 'next';
import { Cairo } from 'next/font/google';
import './globals.css';
import { CartProvider } from '@/components/storefront/cart-store';
import { AssistantChat } from '@/components/storefront/AssistantChat';

const cairo = Cairo({ subsets: ['arabic', 'latin'], weight: ['400', '600', '700'], variable: '--font-cairo' });

const TITLE = 'Care Pharmacy | صيدلية أسيوط';
const DESCRIPTION = 'نموذج متجر صيدلية عربي: طلب أونلاين، توصيل، وحساب عميل. البيانات كلها تجريبية.';

export const metadata: Metadata = {
  metadataBase: new URL('https://pharmacy-next-ashy.vercel.app'),
  title: { default: TITLE, template: '%s | Care Pharmacy' },
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    locale: 'ar_EG',
    url: '/',
    siteName: 'Care Pharmacy',
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'متجر صيدلية عربي بواجهة عربية ولوحة إدارة' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: ['/og.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={cairo.variable}>
      <body><CartProvider>{children}<AssistantChat /></CartProvider></body>
    </html>
  );
}
