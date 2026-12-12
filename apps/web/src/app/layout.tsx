import type { Metadata, Viewport } from 'next';
import { Fraunces, Geist, Geist_Mono } from 'next/font/google';
import { ServiceWorker } from '@/components/service-worker';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });
/** Headings on the landing page and dashboard: a warm serif, so Mentroo doesn't read as a template. */
const fraunces = Fraunces({
  variable: '--font-fraunces',
  subsets: ['latin'],
  axes: ['SOFT', 'opsz'],
});

export const metadata: Metadata = {
  // Share previews (WhatsApp, Slack…) need absolute image URLs.
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3100'),
  title: { default: 'Mentroo: explain anything, together', template: '%s · Mentroo' },
  description:
    'The whiteboard with the call built in. Draw, talk and read PDFs together on one board, record it, and come back to it whenever you need. Free to start, no sign-up.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The board handles its own pinch-zoom.
  maximumScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fcfbf8' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1416' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable}`}
    >
      <head>
        {/* Excalidraw loads its fonts from here (self-hosted copies in /fonts) instead of esm.sh. It reads this when it loads, so it has to be set first. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant, no user input */}
        <script dangerouslySetInnerHTML={{ __html: 'window.EXCALIDRAW_ASSET_PATH="/";' }} />
      </head>
      <body className="font-sans">
        <ThemeProvider>
          <TooltipProvider delayDuration={300}>
            {children}
            <Toaster position="top-center" richColors />
            <ServiceWorker />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
