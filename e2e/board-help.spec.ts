import { expect, type Page, test } from '@playwright/test';
import { api, signIn } from './helpers';

async function checkGuide(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Help' });
  await expect(dialog.getByText('Keyboard shortcuts')).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await expect(dialog.locator('.Modal__content')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

test('board Help shows shortcuts and Shapes opens its library on device and cloud @webkit', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().click();
  await page.waitForURL('**/local/board?id=*');
  for (const kind of ['device', 'cloud']) {
    if (kind === 'cloud') {
      await signIn(page);
      const { body } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'New diagram' });
      await page.goto(`/b/${body.id}`);
    }
    await page.locator('.help-icon').click();
    await checkGuide(page);
    await page.getByRole('button', { name: /: board menu$/ }).click();
    await page.getByRole('menuitem', { name: 'Help' }).click();
    await checkGuide(page);

    const shapes = page.getByRole('tab', { name: 'Shapes' });
    await page.locator('.default-sidebar-trigger').click();
    await expect(shapes).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: 'Shapes' })).toBeVisible();
    await page.getByRole('tab', { name: 'Search' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Search' })).toBeVisible();
    await shapes.click();
    await expect(shapes).toHaveAttribute('aria-selected', 'true');
  }
});

test('board Help can be closed from the phone menu @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().tap();
  await page.waitForURL('**/local/board?id=*');
  await page.getByRole('button', { name: 'Open sidebar' }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Help' }).tap();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help.getByText('Keyboard shortcuts')).toBeVisible();
  await expect(help.getByRole('link')).toHaveCount(0);
  await help.getByRole('button', { name: 'Close' }).tap();
  await expect(help).toBeHidden();
});
