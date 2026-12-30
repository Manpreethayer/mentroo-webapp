import { expect, test } from '@playwright/test';
import { api, signIn } from './helpers';

test('signs in with an email code, and out again', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Boards', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /e2e-/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  // Back on the home page, signed out: its header offers Sign in again.
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page.getByText('Not signed in')).toBeVisible();
});

test('signed out, pages that need an account ask you to sign in', async ({ page }) => {
  await page.goto('/dashboard/shared');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await page.goto('/dashboard/deleted');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
});

test('a deleted account cannot reuse a token or block a new sign-in', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('button', { name: /e2e-/ })).toBeVisible();
  // Leave the browser session in place, as on a second device.
  expect((await api(page, 'DELETE', '/me')).status).toBe(200);
  expect((await api(page, 'GET', '/me')).status).toBe(401);
  await page.reload();
  await expect(page.getByText('Not signed in')).toBeVisible();
  await page.goto('/login');
  await expect(page.getByLabel('Email', { exact: true })).toBeEditable();
});

test('a blocked verification widget never submits an empty code request', async ({ page }) => {
  await page.route('https://challenges.cloudflare.com/**', (route) => route.abort());
  let attempts = 0;
  await page.route('**/auth/v1/otp**', (route) => {
    attempts++;
    return route.abort();
  });
  await page.clock.install();
  await page.goto('/login');
  await page.getByLabel('Email').fill('blocked@example.com');
  await page.getByRole('checkbox', { name: /I agree to the Terms/ }).check();
  const submit = page.getByRole('button', { name: 'Email me a code' });
  await submit.click();
  await expect(submit).toBeDisabled();
  await page.clock.fastForward(31_000);
  await expect(page.getByText(/Verification timed out/)).toBeVisible();
  await expect(submit).toBeEnabled();
  expect(attempts).toBe(0);
});

test('submits the email filled by the browser without a change event', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('checkbox', { name: /I agree to the Terms/ }).check();
  const submit = page.getByRole('button', { name: 'Email me a code' });
  await expect(submit).toBeEnabled();
  const email = 'autofill@example.com';
  await page.getByLabel('Email').evaluate((field: HTMLInputElement, address) => {
    field.value = address;
  }, email);
  await page.route('**/auth/v1/otp**', (route) => route.fulfill({ status: 200, json: {} }));
  await submit.click();
  await expect(page.getByLabel('6-digit code')).toBeVisible({ timeout: 35000 });
  await expect(page.getByText(email, { exact: true })).toBeVisible();
});

test('signing out hides private insights and disconnects the open board in other tabs', async ({
  page,
  context,
}) => {
  await signIn(page);
  const editor = await context.newPage();
  await editor.goto('/dashboard/page');
  await editor.getByRole('tab', { name: 'Insights' }).click();
  await expect(editor.getByText('Your insights start here')).toBeVisible();
  const canvas = await context.newPage();
  const { body: board } = await api<{ id: string }>(page, 'POST', '/boards', {
    title: 'Personal sketch',
  });
  await canvas.goto(`/b/${board.id}`);
  await expect(canvas.getByRole('button', { name: 'Personal sketch: board menu' })).toBeVisible();
  await page.getByRole('button', { name: /e2e-/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  for (const tab of [canvas, editor]) {
    await expect(tab.getByText('Your session has changed.')).toBeVisible();
    await expect(tab.getByRole('button', { name: 'Personal sketch: board menu' })).toHaveCount(0);
    await expect(tab.getByRole('tab', { name: 'Insights' })).toHaveCount(0);
  }
  await editor.getByRole('link', { name: 'Open dashboard' }).click();
  await expect(editor.getByText('Not signed in')).toBeVisible();
});
