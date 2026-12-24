import type { Metadata, Viewport } from 'next';
import './globals.css';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Toaster } from 'react-hot-toast';
import Script from 'next/script';
import { anek, anekRupee } from './fonts';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://rentwise.devshipit.com';

// Cloudflare Web Analytics (cookie-free visit counts and referrers in the Cloudflare dashboard).
// Off until the site token is set as a build variable; ignored unless it looks like a token.
const CF_BEACON_TOKEN = /^[A-Za-z0-9]{16,64}$/.test(process.env.NEXT_PUBLIC_CF_BEACON_TOKEN ?? '')
  ? process.env.NEXT_PUBLIC_CF_BEACON_TOKEN
  : undefined;

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fafbfa' },
    { media: '(prefers-color-scheme: dark)', color: '#101311' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: {
    default: 'RentWise: Bangalore flats for rent, with the usual rent on each',
    template: '%s | RentWise',
  },
  description:
    'Flats for rent in Bangalore, each compared with what similar ones nearby rent for. A free rent checker and rent index for every area. No broker, no login to browse.',
  keywords: ['rentals', 'Bangalore', 'flats for rent', 'no broker', 'rent prices'],
  openGraph: {
    title: 'RentWise: Bangalore flats for rent, with the usual rent on each',
    description:
      'See what similar flats nearby rent for before you call. Free, no login.',
    url: BASE_URL,
    siteName: 'RentWise',
    locale: 'en_IN',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RentWise: Bangalore flats for rent, with the usual rent on each',
    description:
      'See what similar flats nearby rent for before you call. Free, no login.',
  },
  robots: { index: true, follow: true },
};

import { AppProvider } from '@/components/providers/AppContext';
import AnalyticsTracker from '@/components/providers/AnalyticsTracker';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const orgJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'RentWise',
        url: BASE_URL,
        description:
          'A free rental search for Bangalore that compares every flat with what similar flats nearby rent for.',
      },
      {
        '@type': 'WebSite',
        name: 'RentWise',
        url: BASE_URL,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${BASE_URL}/check?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };

  return (
    <html lang="en-IN" className={`${anek.variable} ${anekRupee.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] btn btn-secondary btn-sm">Skip to content</a>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
        <AppProvider>
          <AnalyticsTracker />
          <Navbar />
          <main id="main" className="min-h-[70vh]">{children}</main>
          <Footer />
          <Toaster
            position="bottom-center"
            toastOptions={{
              style: {
                background: 'var(--surface-3)',
                color: 'var(--label)',
                border: '1px solid var(--material-border)',
                borderRadius: 'var(--radius-control)',
                boxShadow: 'var(--shadow-raised)',
                fontFamily: 'inherit',
                fontSize: '15px',
                padding: '10px 14px',
              },
              success: { iconTheme: { primary: 'var(--good)', secondary: 'var(--surface)' } },
              error: { iconTheme: { primary: 'var(--bad)', secondary: 'var(--surface)' } },
            }}
          />
        </AppProvider>
        {CF_BEACON_TOKEN && (
          <Script
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: CF_BEACON_TOKEN })}
            strategy="afterInteractive"
          />
        )}
      </body>
    </html>
  );
}
