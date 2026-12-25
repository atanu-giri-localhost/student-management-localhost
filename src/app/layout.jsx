import { Crimson_Pro, Source_Sans_3 } from 'next/font/google';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

const crimsonPro = Crimson_Pro({
  subsets: ['latin'],
  weight: ['600', '700'],
  style: ['normal'],
  variable: '--font-crimson-pro',
  display: 'swap',
});

const sourceSans3 = Source_Sans_3({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-source-sans-3',
  display: 'swap',
});

export const metadata = {
  title: 'Shri Ramkrishna Bhaban — Student Management System',
  description:
    'Unified Student Management System for coaching academics, dual attendance, and integer-paise fee & mess ledger.',
  icons: {
    icon: '/favicon.svg',
    shortcut: '/favicon.svg',
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

/**
 * Root Next.js App Router layout for the SMS portal.
 *
 * @param {{ children: import('react').ReactNode }} props
 */
export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${crimsonPro.variable} ${sourceSans3.variable}`}
    >
      <body className="min-h-screen bg-fk-canvas text-fk-ink antialiased font-sans">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
