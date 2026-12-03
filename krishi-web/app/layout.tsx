import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Krishi Surokkha · কৃষি সুরক্ষা',
  description: 'IVR-first agricultural primary care management system for agricultural officers',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
