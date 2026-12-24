import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { invitationEmail, verificationEmail } from '../apps/api/src/email';

// Supabase reads static files. Invitations are generated at send time.
const template = verificationEmail();
await writeFile(new URL('../supabase/templates/otp.html', import.meta.url), template);
const folder = await mkdtemp(join(tmpdir(), 'mentroo-emails-'));
const webUrl = 'http://localhost:3100';
const example = { webUrl, id: '00000000-0000-4000-8000-000000000000', ownerName: 'Avery Chen' };
const previews = {
  board: invitationEmail({
    ...example,
    kind: 'board',
    title: 'Checkout architecture',
    permission: 'editor',
  }).html,
  collection: invitationEmail({
    ...example,
    kind: 'collection',
    title: 'System design',
    permission: 'viewer',
  }).html,
  verification: template.replaceAll('{{ .SiteURL }}', webUrl).replace('{{ .Token }}', '048271'),
};
for (const [name, html] of Object.entries(previews))
  await writeFile(join(folder, `${name}.html`), html);
console.log('Updated supabase/templates/otp.html. Local previews saved in', folder);
