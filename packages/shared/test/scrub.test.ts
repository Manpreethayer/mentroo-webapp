import { describe, expect, it } from 'vitest';
import { scrubReport, withoutSecrets } from '../src/scrub';

describe('error reports', () => {
  it('keep where it happened, not invite tokens, signatures, cookies or who', () => {
    const event = scrubReport({
      request: {
        url: 'https://mentroo.com/b/123#i=secret-invite-token',
        cookies: { sb: 'session' },
        headers: { authorization: 'Bearer token' },
        data: { note: 'private' },
        query_string: 'a=1',
      },
      user: { id: 'u1', email: 'someone@example.com', ip_address: '1.2.3.4' },
      exception: { values: [{ value: 'database params: secret title' }] },
      message: 'private token',
      extra: { email: 'private@example.com' },
      breadcrumbs: [
        { data: { url: 'https://bucket.s3.amazonaws.com/book.pdf?X-Amz-Signature=abc' } },
        { data: { from: '/b/1#i=old', to: '/read/2?page=4' } },
        { message: 'private token', data: { arguments: ['secret'] } },
      ],
    });
    expect(event.request).toEqual({ url: 'https://mentroo.com/b/123' });
    expect(event.user).toEqual({ id: 'u1' });
    expect(event.breadcrumbs?.[0]?.data?.url).toBe('https://bucket.s3.amazonaws.com/book.pdf');
    expect(event.breadcrumbs?.[1]?.data).toEqual({ from: '/b/1', to: '/read/2' });
    expect(JSON.stringify(event)).not.toMatch(/secret|token|Signature|example\.com|1\.2\.3\.4/);
  });

  it('leaves a plain URL alone', () => {
    expect(withoutSecrets('https://mentroo.com/dashboard')).toBe('https://mentroo.com/dashboard');
  });
});
