import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { hasInk, signIn } from './helpers';

async function reviewPages(page: Page) {
  for (const path of [
    'terms',
    'privacy',
    'acceptable-use',
    'security',
    'subprocessors',
    'report-abuse',
    'delete-account',
  ]) {
    const response = await page.goto(`/${path}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('footer a[href="/delete-account"]')).toHaveText(
      'Account and data deletion',
    );
    if (path === 'terms' || path === 'privacy')
      await expect(page.locator('main a[href="/delete-account"]')).toBeVisible();
    if (path === 'delete-account') {
      await expect(page.locator('main a[href="/dashboard"]')).toBeVisible();
      await expect(page.locator('main a[href="/privacy#retention"]')).toBeVisible();
      await expect(page.locator('main a[href*="subject=Account"]')).toHaveAttribute(
        'href',
        'mailto:support@mentroo.com?subject=Account%20or%20data%20deletion',
      );
    }
    const main = page.locator('main');
    await expect(main).toContainText('Effective 30 December 2026');
    await expect(main).not.toContainText('Draft for private testing');
    const contact = main
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Contact and support' }) });
    await expect(contact.locator('p').first()).toHaveText(
      'Mentroo is an independent learning and collaboration platform based in India.',
    );
    await expect(contact.getByRole('link', { name: 'support@mentroo.com' })).toBeVisible();
    const contacts = page.locator('main a[href^="mailto:"]');
    await expect(contacts.filter({ hasText: 'Send a grievance' })).toHaveAttribute(
      'href',
      'mailto:support@mentroo.com?subject=Grievance',
    );
    for (const link of await contacts.all())
      await expect(link).toHaveAttribute('href', /^mailto:support@mentroo\.com\?subject=.+$/);
    const canonical = await page.locator('link[rel=canonical]').getAttribute('href');
    expect(new URL(canonical ?? '').pathname).toBe(`/${path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.goto('/report-abuse?profile=mira32&private=ignored#i=secret');
  const email = page.locator('main a[href^="mailto:"][href*="subject="]').first();
  expect(decodeURIComponent((await email.getAttribute('href')) ?? '')).toMatch(
    /^mailto:[^?]+\?subject=Report public page @mira32$/,
  );
  await page.goto('/report-abuse?profile=mira32%26bcc%3Dprivate');
  await expect(email).toHaveAttribute('href', /^mailto:[^?]+\?subject=Report%20a%20concern$/);
}

test('@webkit policy pages and reporting work without an account', async ({ page }) => {
  await reviewPages(page);
});

async function startFamilyBoard({ page }: { page: Page }) {
  const writes: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && /^\/(auth\/)?v1\//.test(path)) writes.push(path);
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'For families' }).click();
  await expect(page).toHaveURL(/\/privacy#younger-learners$/);
  await expect(page.getByRole('heading', { name: 'Younger learners' })).toBeInViewport();
  await expect(page.locator('#younger-learners a[href^="mailto:"]')).toHaveAttribute(
    'href',
    'mailto:support@mentroo.com?subject=Child%20privacy%20request',
  );
  await page.getByRole('button', { name: 'Draw on this device' }).click();
  await page.waitForURL('**/local/board?id=*');
  // Production has no Excalidraw debug handle. Verify a family can actually draw.
  await expect(page.locator('canvas.excalidraw__canvas.interactive')).toBeVisible();
  await expect.poll(() => hasInk(page)).toBe(false);
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  await page.mouse.move(120, 250);
  await page.mouse.down();
  await page.mouse.move(200, 310, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => hasInk(page)).toBe(true);
  expect(writes).toEqual([]);
}

test('@webkit families can start a device board without creating an account', startFamilyBoard);
test('@phone families can start a device board without creating an account', startFamilyBoard);

test('@phone small screens show all policies and require an explicit agreement', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await reviewPages(page);
  await page.goto('/login');
  await expect(page.getByRole('link', { name: 'For families' })).toHaveAttribute(
    'href',
    '/privacy#younger-learners',
  );
  const check = page.getByRole('checkbox', { name: /I agree to the Terms/ });
  const submit = page.getByRole('button', { name: 'Email me a code' });
  await page.getByLabel('Email').fill('qa@example.com');
  await expect(check).not.toBeChecked();
  await expect(submit).toBeDisabled();
  await check.check();
  await expect(submit).toBeEnabled();
  await page.goto(`/b/${randomUUID()}#i=example`);
  await page.getByLabel('Your name').fill('Learner');
  const join = page.getByRole('button', { name: 'Join', exact: true });
  await expect(join).toBeDisabled();
  await check.check();
  await expect(join).toBeEnabled();
});

for (const accept of [true, false]) {
  test(`existing session can ${accept ? 'accept' : 'decline'} updated terms`, async ({ page }) => {
    await signIn(page);
    const account = page.getByRole('button', { name: /e2e-/ });
    await expect(account).toBeVisible();
    let pending = true;
    await page.route('**/v1/me', (route) =>
      pending && route.request().method() === 'GET'
        ? route.fulfill({ status: 403, json: { error: 'agreement_required' } })
        : route.continue(),
    );
    await page.route('**/v1/me/agreement', async (route) => {
      if (route.request().method() === 'POST') pending = false;
      await route.continue();
    });
    await page.reload();
    const review = page.getByRole('dialog', { name: 'Review our updated terms' });
    const agree = review.getByRole('button', { name: 'Agree and continue' });
    await expect(agree).toBeDisabled();
    if (accept) {
      await review.getByRole('checkbox').check();
      await agree.click();
      await expect(account).toBeVisible();
      expect(pending).toBe(false);
    } else {
      await review.getByRole('button', { name: 'Decline' }).click();
      await expect(page.getByText('Not signed in')).toBeVisible();
      await expect(account).toHaveCount(0);
      expect(pending).toBe(true);
      await page.goto('/login');
      await expect(page.getByLabel('Email', { exact: true })).toBeEditable();
    }
  });
}
