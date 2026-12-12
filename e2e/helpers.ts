import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page } from '@playwright/test';

/** Local stack addresses (the same defaults as the app). */
export const API = process.env.E2E_API_URL ?? 'http://localhost:4100';
const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:55324';

/** The newest sign-in code sent to this address, from the local mail inbox. */
async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const search = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=1`,
    ).then((r) => r.json() as Promise<{ messages: { ID: string }[] }>);
    const id = search.messages?.[0]?.ID;
    if (id) {
      const msg = await fetch(`${MAILPIT}/api/v1/message/${id}`).then(
        (r) => r.json() as Promise<{ Text: string; HTML: string }>,
      );
      const code = `${msg.Text}\n${msg.HTML}`.match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no sign-in code arrived for ${email}`);
}

/** Signs a page in with a fresh account, through the real email-code flow. */
export async function signIn(page: Page, email = `e2e-${randomUUID().slice(0, 8)}@example.com`) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Email').press('Enter');
  const otp = page.getByLabel('6-digit code');
  await expect(otp).toBeVisible();
  const code = await codeFor(email);
  await otp.click();
  await page.keyboard.type(code);
  await page.waitForURL('**/dashboard**');
  return email;
}

/** A new browser context, signed in. */
export async function person(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = await signIn(page);
  return { context, page, email };
}

/** Calls the API as the person signed in on this page. */
export async function api<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  return page.evaluate(
    async ({ method, url, body }) => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
      const token = key ? JSON.parse(localStorage.getItem(key) ?? '{}').access_token : '';
      const res = await fetch(url, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    { method, url: `${API}/v1${path}`, body },
  );
}

/** How many shapes this person's board shows (Excalidraw's development hook). */
export function shapes(page: Page) {
  return page.evaluate(
    () =>
      (
        (window as unknown as { h?: { elements?: { isDeleted: boolean }[] } }).h?.elements ?? []
      ).filter((e) => !e.isDeleted).length,
  );
}

/** Waits until the board is on screen and ready to draw on. */
export async function boardReady(page: Page) {
  // The dev server's "N" badge sits over the bottom-right corner (the call bar's Leave button).
  // It only exists in development, so tests hide it rather than click around it.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean((window as { h?: { app?: unknown } }).h?.app)))
    .toBe(true);
}

/** Draws a rectangle with the mouse, as a person would. */
export async function drawRectangle(page: Page, at: { x: number; y: number }) {
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
}

/** A one-page PDF, made on the spot. */
export function pdf(title: string) {
  const text = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 60>>stream
BT /F1 28 Tf 72 700 Td (${title}) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;
  return { name: `${title}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(text) };
}
