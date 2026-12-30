import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import robots from '../src/app/robots';
import legal from '../src/lib/legal-config.json';

vi.mock('@sentry/nextjs', () => ({ withSentryConfig: (config: unknown) => config }));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'prod');
  vi.stubEnv('MENTROO_DEPLOY_ENV', 'prod');
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'example-site');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-key');
  for (const name of ['SUPABASE_URL', 'API_URL', 'APP_URL', 'STORAGE_ORIGIN'])
    vi.stubEnv(`NEXT_PUBLIC_${name}`, 'https://example.com');
  vi.stubEnv('NEXT_PUBLIC_COLLAB_URL', 'wss://example.com');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock('../src/lib/legal-config.json');
});

it('blocks a draft even when all public settings are present', async () => {
  vi.doMock('../src/lib/legal-config.json', () => ({ default: { draft: true } }));
  await expect(import('../next.config')).rejects.toThrow('Production requires approved policies');
});

it('keeps the public policy configuration limited to brand details', async () => {
  expect(Object.keys(legal).sort()).toEqual([
    'country',
    'draft',
    'effective',
    'support',
    'updated',
  ]);
  expect(legal.support).toBe('support@mentroo.com');
  await expect(import('../next.config')).resolves.toHaveProperty('default');
});

it.each([
  { country: '' },
  { effective: '' },
  { support: 'missing' },
  { support: 'other@example.com' },
])('rejects incomplete production contact and policy details %j', async (change) => {
  vi.doMock('../src/lib/legal-config.json', () => ({ default: { ...legal, ...change } }));
  await expect(import('../next.config')).rejects.toThrow('Production requires approved policies');
});

it('rejects a Turnstile test key in production', async () => {
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  await expect(import('../next.config')).rejects.toThrow('live Turnstile');
});

it('discourages indexing of QA pages including public profiles', async () => {
  vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'qa');
  vi.stubEnv('MENTROO_DEPLOY_ENV', 'qa');
  const { default: config } = await import('../next.config');
  const headers = await config.headers?.();
  expect(headers?.[0]?.headers).toContainEqual({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });
  expect(robots().rules).toEqual({ userAgent: '*', disallow: '/' });
});
