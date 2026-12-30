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

export async function invitationFor(email: string, role: 'Viewer' | 'Editor') {
  const query = encodeURIComponent(`to:${email} subject:shared`);
  const result = await fetch(`${MAILPIT}/api/v1/search?query=${query}&limit=1`).then(
    (r) => r.json() as Promise<{ messages: { ID: string }[] }>,
  );
  const id = result.messages[0]?.ID;
  if (!id) throw new Error('No invitation in the local test inbox');
  const mail = await fetch(`${MAILPIT}/api/v1/message/${id}`).then(
    (r) => r.json() as Promise<{ Text: string; HTML: string; ReplyTo: { Address: string }[] }>,
  );
  expect(mail.ReplyTo.map((entry) => entry.Address)).toEqual([
    process.env.INVITE_REPLY_TO ?? 'support@mentroo.com',
  ]);
  const url = new URL(mail.Text.trim().split(/\s+/).at(-1) ?? '');
  expect(mail.HTML).toContain(`href="${url.href}"`);
  expect(mail.HTML).toContain(`${role} access`);
  expect(mail.HTML).toContain('Mentroo');
  return url;
}

/** Signs a page in with a fresh account, through the real email-code flow. */
export async function signIn(page: Page, email = `e2e-${randomUUID().slice(0, 8)}@example.com`) {
  await page.goto('/login');
  const submit = page.getByRole('button', { name: 'Email me a code' });
  // WebKit can replace the input on hydration. Retry filling only, never the submission.
  await expect(async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByRole('checkbox', { name: /I agree to the Terms/ }).check();
    await expect(submit).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await submit.click();
  const otp = page.getByLabel('6-digit code');
  // Allow time for the verification widget on slower devices.
  await expect(otp).toBeVisible({ timeout: 35_000 });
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
  // Creating a device board triggers a full navigation. Wait for the destination
  // before adding styles so we never inject them into the outgoing dashboard.
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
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

// Supply a real PNG to the editor without an OS file-picker dialog.
export async function insertImage(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 140;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, 240, 140);
        const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
        if (!png) throw new Error('PNG unavailable');
        const name = 'lesson.png';
        return [
          { kind: 'file', name, getFile: async () => new File([png], name, { type: 'image/png' }) },
        ];
      },
    });
  });
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await page.waitForTimeout(450);
  await page.mouse.click(600, 360);
  await page.keyboard.press('Escape');
  await expectImage(page);
}

// Check rendered pixels. A persisted image element alone can still be an empty placeholder.
export async function expectImage(page: Page) {
  const canvas = page.locator('.excalidraw__canvas.static').first();
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const pixels = el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data;
        if (!pixels) return 0;
        let red = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] > 225 && pixels[i + 1] < 35 && pixels[i + 2] < 35 && pixels[i + 3] > 200)
            red++;
        return red;
      }),
    )
    .toBeGreaterThan(5000);
}

// Excalidraw exposes window.h only in development. Check the actual rendered
// drawing layer in a release build, excluding selection and cursor overlays.
export async function hasInk(page: Page) {
  return page
    .locator('canvas.excalidraw__canvas.static')
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      if (!ctx || canvas.width === 0 || canvas.height === 0) return false;
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Uint32Array(pixels.buffer);
      return colors.some((pixel) => pixel !== colors[0]);
    });
}
