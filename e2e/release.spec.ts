import { expect, test } from '@playwright/test';
import { FEATURES } from '../packages/shared/src/features';

test('the release only exposes enabled destinations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start a board, free' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Compare' }).first()).toBeVisible({
    visible: FEATURES.audiencePages,
  });
  if (!FEATURES.books) await expect(page.locator('input[accept*="pdf"]')).toHaveCount(0);

  await page.goto('/dashboard');
  const nav = page.getByRole('navigation', { name: 'Mentroo' });
  await expect(nav.getByRole('link', { name: 'Boards', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Library' })).toBeVisible({ visible: FEATURES.books });
  await expect(nav.getByRole('link', { name: 'Recordings' })).toBeVisible({
    visible: FEATURES.recordings,
  });
  for (const path of [
    ...(!FEATURES.books ? ['/dashboard/books', '/local/book?id=example', '/read/example'] : []),
    ...(!FEATURES.recordings ? ['/dashboard/replays', '/b/example/replay/example'] : []),
    ...(!FEATURES.audiencePages ? ['/for/tutors'] : []),
  ]) {
    await page.goto(path);
    await expect(page.getByText('Page not found', { exact: true })).toBeVisible();
  }
});
