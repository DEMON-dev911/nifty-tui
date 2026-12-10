import type { Metadata } from 'next';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Pulse Trade — NIFTY 50 Option Chain & Live Sum Analytics',
  description: 'Ultra-fast, clean trader terminal for NIFTY 50 Option Chain with continuous scroll, live sum delta tracking, and SQLite history.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F8FAFC] text-slate-900 antialiased selection:bg-emerald-500/20 selection:text-emerald-900">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
