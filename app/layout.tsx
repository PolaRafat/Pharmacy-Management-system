import type { Metadata } from 'next';
import { Cairo } from 'next/font/google';
import './globals.css';
import { CartProvider } from '@/components/storefront/cart-store';
import { WhatsAppFloat } from '@/components/storefront/WhatsAppFloat';

const cairo = Cairo({ subsets: ['arabic', 'latin'], weight: ['400', '600', '700'], variable: '--font-cairo' });

export const metadata: Metadata = {
  title: 'صيدلية النموذج — توصيل الدوا للبيت',
  description: 'نموذج متجر صيدلية عربي: طلب أونلاين، توصيل، وحساب عميل. البيانات كلها تجريبية.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={cairo.variable}>
      <body><CartProvider>{children}<WhatsAppFloat /></CartProvider></body>
    </html>
  );
}
