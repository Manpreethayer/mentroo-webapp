import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { invitationEmail, verificationEmail } from '../src/email';

const base = {
  webUrl: 'https://app.example.com/',
  id: 'c7983668-9539-4125-bf57-117479e2415f',
  ownerName: 'Avery Chen',
  title: 'Plans & diagrams',
};

describe('Mentroo emails', () => {
  for (const kind of ['board', 'collection'] as const) {
    for (const permission of ['viewer', 'editor'] as const) {
      it(`sends a matching ${kind} ${permission} invitation in HTML and text`, () => {
        const { subject, html, text } = invitationEmail({ ...base, kind, permission });
        const role = permission === 'viewer' ? 'Viewer' : 'Editor';
        expect(subject).toContain(`${kind} was shared`);
        expect(html).toContain('Plans &amp; diagrams');
        expect(text).toContain(base.title);
        for (const body of [html, text]) {
          expect(body).toContain(base.ownerName);
          expect(body).toContain(role);
          expect(body).toContain(`Open ${kind}`);
          expect(body.includes('current and future boards')).toBe(kind === 'collection');
          expect(body).not.toContain('#i=');
        }
        const link = new URL(text.trim().split('\n').at(-1) ?? '');
        expect(link.origin + link.pathname).toBe('https://app.example.com/login');
        expect([...link.searchParams]).toEqual([
          ['next', kind === 'board' ? `/b/${base.id}` : `/dashboard/collection?id=${base.id}`],
        ]);
        expect(html).toContain(`href="${link.href}"`);
      });
    }
  }
  it('keeps custom names and titles as display text', () => {
    const { html, text, subject } = invitationEmail({
      ...base,
      kind: 'board',
      permission: 'viewer',
      ownerName: 'Avery\r\n<img src="x">',
      title: '<b>Test</b> & "more"',
    });
    expect(html).toContain('&lt;img src=&quot;x&quot;&gt;');
    expect(html).toContain('&lt;b&gt;Test');
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(subject).not.toContain('Avery');
    expect(text).not.toContain('\r');
  });
  it('ships the current Supabase template with a single copyable token and matching lifetime', () => {
    const path = new URL('../../../supabase/templates/otp.html', import.meta.url);
    const html = readFileSync(path, 'utf8');
    expect(html).toBe(verificationEmail());
    expect(html.split('{{ .Token }}')).toHaveLength(2);
    expect(html).not.toContain('ConfirmationURL');
    expect(html).toContain('Expires in 10 minutes');
    expect(html).toContain('href="mailto:support@mentroo.com"');
    expect(html).toContain('doesn’t accept replies');
    expect(html).toContain('without including your code');
    const config = readFileSync(new URL('../config.toml', path), 'utf8');
    expect(config).toContain('otp_expiry = 600');
    expect(config).toContain('otp_length = 6');
  });
});
