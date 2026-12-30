import type { Permission } from '@mentroo/shared';

const sans = 'Arial,Helvetica,sans-serif';
const serif = "Georgia,'Times New Roman',serif";
const ink = '#15181e';
const lime = '#baf54e';
const wrap = 'word-break:break-word;overflow-wrap:anywhere;';
const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const escapeHtml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// Names and titles are supplied by users. Keep them out of headers and URLs,
// and discourage mail clients from turning text in them into unrelated links.
const display = (s: string) =>
  s
    .replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/([.@:/])/gu, '$1\u200b');

function heading(title: string) {
  return `<h1 class="headline" dir="auto" style="margin:0;font:700 36px/43px ${serif};letter-spacing:-1px;color:${ink};${wrap}">${escapeHtml(title)}</h1>`;
}

// Inline styles are the baseline for inboxes that strip the head. The PNG is
// decorative. The brand name, code, access details and action are all live text.
function frame(
  site: string,
  label: string,
  subject: string,
  preview: string,
  content: string,
  footer: string,
) {
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<title>${escapeHtml(subject)}</title>
<style>
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
@media only screen and (max-width:560px){
.outer{padding:16px 10px!important}
.header{padding:21px 20px!important}
.content{padding:28px 20px!important}
.headline{font-size:30px!important;line-height:36px!important}
.code{font-size:32px!important;letter-spacing:6px!important}
.label{font-size:10px!important;letter-spacing:1px!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#efefe9;font-family:${sans};color:${ink}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(preview)}</div>
<table ${table} width="100%" bgcolor="#efefe9" style="table-layout:fixed"><tr>
<td class="outer" align="center" style="padding:40px 16px">
<!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]-->
<table ${table} width="100%" style="max-width:560px;table-layout:fixed;text-align:left">
<tr><td class="header" bgcolor="${ink}" style="padding:24px 36px;border-radius:22px 22px 0 0">
<table ${table} width="100%"><tr>
<td width="44"><img src="${site}/brand/icon/192" alt="" width="34" height="34" style="display:block;border:0;border-radius:10px;background:${lime}"></td>
<td style="font:700 24px/32px ${serif};letter-spacing:-1px;color:#ffffff">Mentroo</td>
<td align="right" class="label" style="font:700 11px/16px ${sans};letter-spacing:1.5px;text-transform:uppercase;color:${lime}">${label}</td>
</tr></table>
</td></tr>
<tr><td class="content" bgcolor="#ffffff" style="padding:36px;border-radius:0 0 22px 22px;font:16px/25px ${sans};color:${ink};${wrap}">
${content}
</td></tr>
<tr><td align="center" style="padding:20px 10px 0;font:13px/20px ${sans};color:#585e61">
${footer}
<p style="margin:10px 0 0"><a style="color:#454b4f;text-decoration:underline" href="${site}/privacy">Privacy</a> &nbsp; &middot; &nbsp; <a style="color:#454b4f;text-decoration:underline" href="${site}/terms">Terms</a></p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
`;
}

// Supabase renders this static template for sign-in, first sign-up and guest upgrades.
export function verificationEmail() {
  return frame(
    '{{ .SiteURL }}',
    'Account',
    'Your Mentroo verification code',
    'Enter this one-time code in Mentroo. It expires in 10 minutes.',
    `${heading('Your verification code')}
<p style="margin:12px 0 24px;color:#484f54">Enter this code in Mentroo to continue.</p>
<table ${table} width="100%"><tr><td align="center" bgcolor="#effbd8" style="padding:22px 5px;border:1px solid #d7ebac;border-radius:14px">
<p class="code" dir="ltr" style="margin:0;font:700 40px/48px 'Courier New',Courier,monospace;letter-spacing:8px;color:${ink}">{{ .Token }}</p>
<p style="margin:6px 0 0;font:14px/21px ${sans};color:#435132">Expires in 10 minutes</p>
</td></tr></table>
<p style="margin:24px 0 0;font:14px/22px ${sans};color:#484f54">Use this code once. Never share it with anyone, including Mentroo support.</p>`,
    'If you didn’t request this code, you can ignore this email.<br>This address doesn’t accept replies. For help, email <a style="color:#454b4f;text-decoration:underline" href="mailto:support@mentroo.com">support@mentroo.com</a> without including your code.',
  );
}

interface Invitation {
  webUrl: string;
  kind: 'board' | 'collection';
  id: string;
  title: string;
  ownerName: string;
  permission: Permission;
}

export function invitationEmail({ webUrl, kind, id, title, ownerName, permission }: Invitation) {
  const site = new URL(webUrl).origin;
  const login = new URL('/login', site);
  const board = kind === 'board';
  login.searchParams.set('next', board ? `/b/${id}` : `/dashboard/collection?id=${id}`);
  const role = permission === 'editor' ? 'Editor' : 'Viewer';
  const verb = permission === 'editor' ? 'edit' : 'view';
  const target = board ? 'this board' : 'all current and future boards in this collection';
  const detail = `You can ${verb} ${target}.`;
  const owner = display(ownerName) || 'A Mentroo user';
  const name = display(title) || (board ? 'Untitled board' : 'Untitled collection');
  const subject = `A Mentroo ${kind} was shared with you`;
  const action = `Open ${kind}`;
  const instruction = 'Sign in with the email address that received this invitation.';
  const footer = 'If you don’t recognize the sender, you can ignore this invitation.';
  const text = `${owner} shared a ${kind} with you.\n\n${name}\n${role} · ${detail}\n\n${instruction}\n${footer}\n\n${action}\n${login.href}`;
  const html = frame(
    escapeHtml(site),
    `${kind} invite`,
    subject,
    `${role} access. ${detail}`,
    `<p style="margin:0 0 12px;color:#484f54;${wrap}"><strong style="color:${ink}" dir="auto">${escapeHtml(owner)}</strong> shared a ${kind} with you.</p>
${heading(name)}
<table ${table} width="100%" style="margin-top:22px"><tr>
<td bgcolor="#f5f6f2" style="padding:16px 18px;border-radius:12px;font:15px/23px ${sans};color:#484f54">
<strong style="color:${ink}">${role} access</strong><br>${detail}
</td></tr></table>
<table ${table} width="100%" style="margin-top:24px"><tr>
<td align="center" bgcolor="${lime}" style="border-radius:12px;mso-padding-alt:15px 20px">
<a href="${escapeHtml(login.href)}" style="display:block;padding:15px 20px;font:700 16px/22px ${sans};color:${ink};text-decoration:none">${action} &nbsp;&#8594;</a>
</td></tr></table>
<p style="margin:16px 0 0;font:14px/21px ${sans};color:#545c60">${instruction}</p>`,
    footer,
  );
  return { subject, text, html };
}
