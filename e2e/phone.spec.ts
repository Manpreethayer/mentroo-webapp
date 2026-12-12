import { expect, test } from '@playwright/test';
import { boardReady } from './helpers';

/** Phone-size layouts (Pixel 7): run with `--project=phone`. */
test('@phone a board on a phone has the sidebar, with the board’s own actions and the library', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().click();
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByText('This board')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Library' })).toBeVisible();
});

test('@phone the home page fits a phone, with both ways in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start a board, free' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open a PDF' }).first()).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
