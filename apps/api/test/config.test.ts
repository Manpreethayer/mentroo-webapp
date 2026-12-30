import { expect, it, vi } from 'vitest';

const production = {
  NODE_ENV: 'production',
  INVITE_SECRET: 'only-for-this-test',
  SUPABASE_URL: 'https://auth.example.com',
};

it('boots V1 without media credentials and still requires the invite secret', async () => {
  vi.stubEnv('NEXT_PUBLIC_MENTROO_FEATURES', '');
  const { loadConfig } = await import('../src/config');
  expect(() => loadConfig(production)).not.toThrow();
  expect(() => loadConfig({ ...production, INVITE_SECRET: undefined })).toThrow('INVITE_SECRET');
});

it('requires SFU and TURN settings when calls are enabled in production', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_MENTROO_FEATURES', 'audioCalls');
  const { loadConfig } = await import('../src/config');
  expect(() => loadConfig(production)).toThrow(/CLOUDFLARE_SFU_APP_ID.*CLOUDFLARE_TURN_API_TOKEN/);
});

it('accepts SMTP transports for invitation delivery', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_MENTROO_FEATURES', '');
  const { loadConfig } = await import('../src/config');
  for (const protocol of ['smtp', 'smtps'])
    expect(() =>
      loadConfig({
        ...production,
        INVITE_SMTP_URL: `${protocol}://mail.example.org`,
        INVITE_FROM: 'invite@example.org',
      }),
    ).not.toThrow();
  expect(() =>
    loadConfig({ ...production, INVITE_SMTP_URL: 'https://mail.example.org' }),
  ).toThrow();
});

it('keeps invitation replies separate from the sender and validates the address', async () => {
  const { loadConfig } = await import('../src/config');
  const sender = { INVITE_FROM: 'notifications@mentroo.com' };
  expect(loadConfig(sender)).toMatchObject({ ...sender, INVITE_REPLY_TO: 'support@mentroo.com' });
  expect(loadConfig({ ...sender, INVITE_REPLY_TO: 'help@example.org' }).INVITE_REPLY_TO).toBe(
    'help@example.org',
  );
  expect(() => loadConfig({ ...sender, INVITE_REPLY_TO: 'invalid' })).toThrow();
});

it('rejects missing hosted storage and email settings before serving requests', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_MENTROO_FEATURES', '');
  const { loadConfig } = await import('../src/config');
  expect(() => loadConfig({ ...production, APP_ENV: 'qa' })).toThrow(
    /DATABASE_URL.*INVITE_SMTP_URL.*S3_BUCKET_FILES/,
  );
});
