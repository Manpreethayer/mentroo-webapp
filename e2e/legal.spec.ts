import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { signIn } from './helpers';

async function reviewPages(page: Page) {
  for (const path of [
    'terms',
    'privacy',
    'acceptable-use',
    'security',
    'subprocessors',
    'report-abuse',
  ]) {
    const response = await page.goto(`/${path}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('main h1')).toBeVisible();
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

test('@phone small screens show all policies and require an explicit agreement', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await reviewPages(page);
  await page.goto('/login');
  const check = page.getByRole('checkbox', { name: /18 or older/ });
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
