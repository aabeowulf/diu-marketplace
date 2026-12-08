import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';

const bricolage = localFont({
  src: [
    { path: './fonts/bricolage-grotesque-latin.woff2', style: 'normal' },
    { path: './fonts/bricolage-grotesque-latin-ext.woff2', style: 'normal' },
  ],
  weight: '600 800',
  variable: '--font-display-loaded',
  display: 'swap',
});

const sourceSerif = localFont({
  src: [
    { path: './fonts/source-serif-4-latin.woff2', style: 'normal' },
    { path: './fonts/source-serif-4-latin-ext.woff2', style: 'normal' },
    { path: './fonts/source-serif-4-italic-latin.woff2', style: 'italic' },
    { path: './fonts/source-serif-4-italic-latin-ext.woff2', style: 'italic' },
  ],
  weight: '400 700',
  variable: '--font-serif-loaded',
  display: 'swap',
});

const hanken = localFont({
  src: [
    { path: './fonts/hanken-grotesk-latin.woff2', style: 'normal' },
    { path: './fonts/hanken-grotesk-latin-ext.woff2', style: 'normal' },
  ],
  weight: '400 700',
  variable: '--font-sans-loaded',
  display: 'swap',
});

const jetbrainsMono = localFont({
  src: [
    { path: './fonts/jetbrains-mono-latin.woff2', style: 'normal' },
    { path: './fonts/jetbrains-mono-latin-ext.woff2', style: 'normal' },
  ],
  weight: '400 600',
  variable: '--font-mono-loaded',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DIU Marketplace — Retro-Futurist Editorial Campus Discovery',
  description:
    'Verified Daffodil International University student marketplace for discovering campus storefronts and contacting student sellers directly.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${bricolage.variable} ${sourceSerif.variable} ${hanken.variable} ${jetbrainsMono.variable}`}
    >
      <body className="flex min-h-screen flex-col bg-canvas text-ink">
        <Navbar />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
