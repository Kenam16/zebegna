import type { Metadata, Viewport } from 'next';
import { getLocale } from '@/lib/i18n';
import './globals.css';
import './product.css';

export const metadata: Metadata = {
  title: { default: 'Zebegna', template: '%s · Zebegna' },
  description: 'Automated website journey testing and monitoring. Record a journey once; Zebegna walks it in a real browser and tells you the moment a step breaks.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#e9f0ee' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1222' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@75..125,400..800&family=IBM+Plex+Mono:wght@400;500;700&family=Noto+Sans+Ethiopic:wght@400;700&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
