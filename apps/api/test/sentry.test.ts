import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Error reports reach Sentry, with where and what went wrong, and without secrets: a fake Sentry
 * endpoint receives what the real SDK sends.
 */
const received: string[] = [];
const ingest = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    received.push(Buffer.concat(chunks).toString('utf8'));
    res.writeHead(200).end('{}');
  });
});
await new Promise<void>((r) => ingest.listen(0, '127.0.0.1', r));
const { port } = ingest.address() as AddressInfo;
process.env.SENTRY_DSN = `http://publickey@127.0.0.1:${port}/1`;
process.env.APP_ENV = 'test';
process.env.SERVICE_VERSION = 'abc123';
const Sentry = await import('@sentry/node');
const { reporting } = await import('../src/sentry');

describe('error reports', () => {
  afterAll(() => new Promise<void>((r) => ingest.close(() => r())));

  it('keep service and release while removing raw error text and secrets', async () => {
    expect(reporting).toBe(true);
    Sentry.withScope((scope) => {
      scope.setUser({ id: 'user-1', email: 'someone@example.com' });
      scope.setContext('request', {});
      Sentry.captureEvent({
        message: 'board save failed: confidential board title',
        extra: { cause: 'private database parameters' },
        level: 'error',
        request: {
          url: 'https://mentroo.com/b/123#i=invite-token-secret',
          headers: { authorization: 'Bearer secret-token' },
          cookies: { sb: 'session-cookie' },
          data: '{"note":"private note"}',
        },
      });
    });
    await Sentry.flush(5000);
    const sent = received.join('\n');
    expect(sent).toContain('Application error');
    expect(sent).not.toMatch(
      /board save failed|confidential board title|private database parameters/,
    );
    expect(sent).toContain('"service":"api"');
    expect(sent).toContain('abc123');
    expect(sent).toContain('https://mentroo.com/b/123');
    expect(sent).toContain('user-1');
    expect(sent).not.toMatch(
      /invite-token-secret|secret-token|session-cookie|private note|someone@example\.com/,
    );
  });
});
