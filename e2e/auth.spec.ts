import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('signs in with an email code, and out again', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Your boards' })).toBeVisible();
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
  await page.goto('/dashboard/replays');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
});
