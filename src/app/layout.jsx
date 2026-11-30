import './globals.css';

export const metadata = {
  title: 'Shri Ramkrishna Bhaban — Student Management System',
  description:
    'Unified Student Management System for coaching academics, dual attendance, and integer-paise fee & mess ledger.',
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
    <html lang="en">
      <body className="min-h-screen bg-fk-canvas text-fk-ink antialiased">
        {children}
      </body>
    </html>
  );
}
