import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Bengali } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';
import { SiteAnalytics } from '@/components/site-analytics';

// Downloaded at build time and served from this origin: no third-party request at runtime, and it works offline.
const bengali = Noto_Sans_Bengali({ subsets: ['bengali', 'latin'], weight: ['400', '500', '600', '700'], display: 'swap', variable: '--font-bengali' });

export const metadata: Metadata = {
  title: 'কৃষি সুরক্ষা · Krishi Surokkha',
  description: 'Agricultural Primary Care Management System',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: 'কৃষি সুরক্ষা', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1f6b45' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" className={bengali.variable}>
      <body className="min-h-screen font-sans antialiased">
        <Providers>{children}</Providers>
        {process.env.VERCEL && <SiteAnalytics />}
      </body>
    </html>
  );
}
