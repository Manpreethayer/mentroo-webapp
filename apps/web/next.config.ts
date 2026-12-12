import { withSentryConfig } from '@sentry/nextjs/config';
import type { NextConfig } from 'next';
import { EMBED_FRAME_SRC } from './src/lib/embeds';

const dev = process.env.NODE_ENV !== 'production';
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
  ...(dev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  allowedDevOrigins: ['127.0.0.1'],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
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
