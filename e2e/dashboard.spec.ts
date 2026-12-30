import { expect, test } from '@playwright/test';
import { api, signIn } from './helpers';

test('one Boards destination keeps the current tab, layout and restore actions clear', async ({
  page,
}) => {
  await signIn(page);
  const name = 'Algebra practice';
  const created = await api(page, 'POST', '/boards', { title: name });
  expect(created.status).toBe(200);
  await page.reload();
  const sidebar = page.getByRole('navigation', { name: 'Mentroo' });
  const views = page.getByRole('navigation', { name: 'Board views' });
  const tab = (label: string) => views.getByRole('link', { name: label, exact: true });
  await expect(sidebar.getByRole('link', { name: /Shared with me|Deleted/ })).toHaveCount(0);
  await expect(tab('My boards')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const more = page.getByRole('button', { name: `More for ${name}` });
  await more.click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(more).toHaveCount(0);
  await tab('Deleted').click();
  await expect(tab('Deleted')).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('link', { name: 'Boards', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Delete permanently' })).toHaveCount(0);
  await more.click();
  await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('No deleted boards')).toBeVisible();
  await tab('Shared with me').click();
  await expect(page).toHaveURL(/dashboard\/shared$/);
  await page.goBack();
  await expect(tab('Deleted')).toHaveAttribute('aria-current', 'page');
  await tab('My boards').click();
  await expect(page.getByRole('main').getByRole('link', { name })).toBeVisible();
});

test('@phone account deletion is isolated in settings and cancel clears confirmation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await signIn(page);
  await page.getByRole('button', { name: 'Open sidebar' }).tap();
  await page.getByRole('button', { name: /e2e-/ }).tap();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Delete account' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Account settings' }).tap();
  const settings = page.getByRole('dialog', { name: 'Account settings' });
  await expect(settings.getByRole('link', { name: 'What happens to my data?' })).toHaveAttribute(
    'href',
    '/delete-account',
  );
  await settings.getByRole('button', { name: 'Dark' }).tap();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await settings.getByRole('button', { name: 'Light' }).tap();
  await expect(settings.getByRole('button', { name: 'Restore a backup' })).toBeVisible();
  const remove = settings.getByRole('button', { name: 'Delete account' });
  await remove.tap();
  const confirm = page.getByRole('dialog', { name: 'Delete your account?' });
  const submit = confirm.getByRole('button', { name: 'Delete account' });
  await expect(submit).toBeDisabled();
  await confirm.getByRole('textbox').fill('delete');
  await expect(submit).toBeEnabled();
  await confirm.getByRole('button', { name: 'Cancel' }).tap();
  await remove.tap();
  await expect(confirm.getByRole('textbox')).toHaveValue('');
  await expect(submit).toBeDisabled();
});

test('@phone all board tabs fit a small screen, including when signed out', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.goto('/dashboard');
  const tabs = page.getByRole('navigation', { name: 'Board views' });
  for (const name of ['Shared with me', 'Deleted', 'My boards']) {
    const link = tabs.getByRole('link', { name, exact: true });
    await link.tap();
    await expect(link).toHaveAttribute('aria-current', 'page');
    expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (name !== 'My boards')
      await expect(page.getByRole('main').getByRole('link', { name: 'Sign in' })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'New board' })).toBeVisible();
});

test('offline creation explains device storage and reconnect restores the account view', async ({
  page,
  context,
}) => {
  await signIn(page);
  const main = page.getByRole('main');
  await expect(main.getByText('Create your first board')).toBeVisible();
  await context.setOffline(true);
  try {
    await expect(main.getByText(/You’re offline/)).toBeVisible();
    await main.getByRole('button', { name: 'New board' }).click();
    await expect(page.getByText(/This board will be saved on this device/)).toBeVisible();
    await expect(page.getByRole('button', { name: /In your account/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    await context.setOffline(false);
  }
  await expect(main.getByText('Create your first board')).toBeVisible();
  await main.getByRole('button', { name: 'New board' }).click();
  await expect(page.getByRole('button', { name: /In your account/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('board titles, storage indicators, sharing and shapes fit together', async ({ page }) => {
  await signIn(page);
  const name = 'Product design and research workshop notes';
  const { body } = await api<{ id: string }>(page, 'POST', '/boards', { title: name });
  for (const place of ['cloud', 'device']) {
    await page.setViewportSize({ width: 1250, height: 740 });
    if (place === 'cloud') await page.goto(`/b/${body.id}`);
    else {
      await page.goto('/dashboard');
      await page.getByRole('complementary').getByRole('button', { name: 'New board' }).click();
      await page.getByRole('button', { name: /On this device/ }).click();
      await page.getByLabel('Board name').fill(name);
      await page.getByRole('button', { name: 'Create board' }).click();
    }
    const status = page.locator(`button[data-storage="${place}"]`);
    await expect(status).toBeVisible();
    for (const width of [1250, 800, 320]) {
      await page.setViewportSize({ width, height: 740 });
      await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeInViewport({
        ratio: 1,
      });
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const boxes = Array.from(
                document.querySelectorAll(
                  'button[aria-label$=": board menu"],button[data-storage],button[aria-label="Share"],.sidebar-trigger',
                ),
              )
                .map((el) => el.getBoundingClientRect())
                .filter((box) => box.width > 0)
                .sort((a, b) => a.left - b.left);
              return (
                boxes.length === (window.innerWidth === 320 ? 2 : 4) &&
                boxes.every(
                  (box, i) =>
                    box.left >= 0 &&
                    box.right <= innerWidth &&
                    (i === 0 || box.left >= boxes[i - 1].right),
                )
              );
            }),
          { message: `${place} controls at ${width}px` },
        )
        .toBe(true);
    }
    await status.click();
    await expect(
      page
        .getByText(
          place === 'cloud' ? 'All changes synced to the cloud.' : /Saved only in this browser/,
        )
        .first(),
    ).toBeVisible();
  }
});
