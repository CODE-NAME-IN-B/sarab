import type { Metadata, Viewport } from 'next';
import { Cairo, Reem_Kufi } from 'next/font/google';
import './globals.css';

const reemKufi = Reem_Kufi({
  subsets: ['arabic'],
  weight: ['600', '700'],
  variable: '--font-heading',
  display: 'swap',
});

const cairo = Cairo({
  subsets: ['arabic'],
  weight: ['400', '600', '700', '800'],
  variable: '--font-body',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'سراب — لعبة أوراق القافلة والخداع',
  description: 'لعبة أوراق اجتماعية عربية من 4 إلى 12 لاعباً في قلب الصحراء — العب مع الذكاء الاصطناعي أو أنشئ غرفة مع أصدقائك.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#141A33',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={`${reemKufi.variable} ${cairo.variable}`}>
      <body>{children}</body>
    </html>
  );
}
