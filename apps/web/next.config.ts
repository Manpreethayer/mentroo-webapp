import { withSentryConfig } from '@sentry/nextjs/config';
import type { NextConfig } from 'next';
import { EMBED_FRAME_SRC } from './src/lib/embeds';
import legal from './src/lib/legal-config.json';

// A hosted bundle cannot recover missing public configuration at runtime.
if (process.env.MENTROO_DEPLOY_ENV || process.env.NEXT_PUBLIC_APP_ENV) {
  const required = [
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_API_URL',
    'NEXT_PUBLIC_COLLAB_URL',
    'NEXT_PUBLIC_APP_URL',
    'NEXT_PUBLIC_STORAGE_ORIGIN',
  ];
  if (process.env.NEXT_PUBLIC_APP_ENV === 'prod') {
    required.push('NEXT_PUBLIC_TURNSTILE_SITE_KEY');
    if (/^[123]x0+[A-Z]{2}$/.test(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? ''))
      throw new Error('Production requires a live Turnstile key.');
    if (
      legal.draft ||
      !legal.operator.trim() ||
      !legal.businessAddress.trim() ||
      !legal.grievanceOfficer.trim() ||
      !Number.isFinite(Date.parse(legal.effective)) ||
      [legal.grievanceEmail, legal.support, legal.privacy, legal.abuse, legal.security].some(
        (email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      )
    ) {
      throw new Error(
        'Production requires approved policies, an effective date, an operator and working contact details.',
      );
    }
  }
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length) throw new Error(`Missing public settings: ${missing.join(', ')}`);
  if (
    process.env.MENTROO_DEPLOY_ENV &&
    process.env.NEXT_PUBLIC_APP_ENV !== process.env.MENTROO_DEPLOY_ENV
  )
    throw new Error('Vercel project environment does not match the deployment target');
}

const dev = process.env.NODE_ENV !== 'production';
// WebKit upgrades even loopback assets to HTTPS. A local next start server
// uses HTTP, while hosted builds always keep the upgrade directive.
const localHttp =
  !process.env.MENTROO_DEPLOY_ENV &&
  !process.env.NEXT_PUBLIC_APP_ENV &&
  /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/?$/.test(process.env.NEXT_PUBLIC_APP_URL ?? '');
const origin = (url: string | undefined, fallback: string) => {
  const u = new URL(url ?? fallback);
  return `${u.protocol}//${u.host}`;
};
const api = origin(process.env.NEXT_PUBLIC_API_URL, 'http://localhost:4100');
const collab = origin(process.env.NEXT_PUBLIC_COLLAB_URL, 'ws://localhost:4101');
const supabase = origin(process.env.NEXT_PUBLIC_SUPABASE_URL, 'http://127.0.0.1:55321');
/** Where signed file and recording URLs point: the S3 buckets when hosted (space-separated origins), Supabase Storage locally. */
const storage = process.env.NEXT_PUBLIC_STORAGE_ORIGIN ?? supabase;
const turnstile = 'https://challenges.cloudflare.com';

/**
 * Scripts, connections and frames only from us and the services we use. Inline scripts stay
 * allowed because Next.js needs them on statically rendered pages; React escapes user text.
 */
const csp = [
  "default-src 'self'",
  // wasm: the PDF reader decodes some scanned images with WebAssembly.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${turnstile}${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // storage: book covers in the library.
  `img-src 'self' data: blob: ${storage}`,
  "font-src 'self' data:",
  `media-src 'self' blob: ${storage}`,
  "worker-src 'self' blob:",
  // libraries.excalidraw.com: shape libraries people install from Excalidraw's Library panel.
  // blob: the PDF reader opens a book you're adding from the file itself.
  `connect-src 'self' blob: ${api} ${collab} ${supabase} ${storage} ${turnstile} https://libraries.excalidraw.com${dev ? ' ws:' : ''}`,
  // Web embeds on boards (YouTube, Figma…): see src/lib/embeds.ts.
  `frame-src ${turnstile} ${EMBED_FRAME_SRC.join(' ')}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(dev || localHttp ? [] : ['upgrade-insecure-requests']),
].join('; ');

const release = process.env.NEXT_PUBLIC_RELEASE;
const securityHeaders = [
  ...(process.env.NEXT_PUBLIC_APP_ENV === 'prod'
    ? []
    : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]),
  ...(release && /^[a-f0-9]{40}$/.test(release)
    ? [{ key: 'X-Mentroo-Release', value: release }]
    : []),
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const nextConfig: NextConfig = {
  // Each corner of the canvas has controls. The dev badge intercepts Help.
  devIndicators: false,
  poweredByHeader: false,
  reactStrictMode: true,
  allowedDevOrigins: ['127.0.0.1'],
  async headers() {
    const rules = [{ source: '/:path*', headers: securityHeaders }];
    // Turbopack can reuse a stylesheet URL across dev edits while the HTML
    // already contains new classes. Production keeps its hashed asset caching.
    if (dev)
      rules.push({
        source: '/_next/static/chunks/:file(.*\\.css)',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      });
    return rules;
  },
};

/**
 * Sentry: readable stack traces for the browser code. With SENTRY_AUTH_TOKEN (CI only), the build
 * uploads its source maps to Sentry; either way it deletes them afterwards, so they're never
 * served to the public.
 */
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  release: { name: process.env.NEXT_PUBLIC_RELEASE },
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, delete: true },
  silent: !process.env.CI,
  telemetry: false,
});
