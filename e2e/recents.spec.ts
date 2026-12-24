import { expect, type Page, test } from '@playwright/test';
import { api, drawRectangle, person, signIn } from './helpers';

const actions = (page: Page, title: string) =>
  page.getByRole('button', { name: `Recent actions for ${title}`, exact: true });
const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

async function createDeviceBoard(page: Page) {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'New board', exact: true }).first().click();
  await page.getByLabel('Board name').fill('Geometry');
  await page.getByRole('button', { name: 'Create board' }).click();
  await page.waitForURL('**/local/board?id=*');
  await page.goto('/dashboard');
}

test('Recent controls appear on focus and hover, and removal only hides the shortcut @webkit', async ({
  page,
}) => {
  await createDeviceBoard(page);
  const sidebar = page.getByRole('complementary');
  const link = sidebar.getByRole('link', { name: 'Geometry', exact: true });
  await expect(link.locator('[data-storage=device]')).toBeVisible();
  await expect(link.locator('time')).toHaveText('now');
  await expect(link).toHaveAccessibleDescription(/On this device · Last opened/);
  await expect(link.getByText('G', { exact: true })).toHaveCount(0);
  const dots = actions(page, 'Geometry');
  await page.mouse.move(700, 160);
  await expect(dots).toHaveCSS('opacity', '0');
  await expect(link.locator('time')).toHaveCSS('opacity', '1');
  const before = await link.boundingBox();
  await link.hover();
  await expect(dots).toHaveCSS('opacity', '1');
  await expect(link.locator('time')).toHaveCSS('opacity', '0');
  expect(await link.boundingBox()).toEqual(before);
  await page.mouse.move(700, 160);
  await dots.focus();
  await expect(dots).toHaveCSS('opacity', '1');
  await dots.press('Enter');
  await expect(item(page, 'Open in new tab')).toHaveAttribute('target', '_blank');
  // The modal menu hides the sidebar from assistive technology while open.
  await expect(page.locator('.recent-trigger[aria-expanded=true]')).toHaveCSS('opacity', '1');
  await expect(item(page, 'Move to account')).toHaveCount(0);
  await expect(item(page, 'Move to collection')).toBeVisible();
  await expect(item(page, 'Duplicate board')).toBeVisible();
  await item(page, 'Delete permanently').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await link.hover();
  await dots.click();
  await item(page, 'Remove from Recent').click();
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(link).toBeVisible();
  await link.hover();
  await dots.click();
  await item(page, 'Remove from Recent').click();
  await page.reload();
  const board = page.getByRole('main').getByRole('link', { name: 'Open Geometry' });
  await expect(board).toBeVisible();
  await expect(link).toHaveCount(0);
  await board.click();
  await page.waitForURL('**/local/board?id=*');
  await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(link).toBeVisible();
});

test('Recent stays text-only as a device board gains a preview and time advances @webkit', async ({
  page,
}) => {
  await createDeviceBoard(page);
  await page.getByRole('main').getByRole('link', { name: 'Open Geometry' }).click();
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  await drawRectangle(page, { x: 400, y: 250 });
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const link = page.locator('.recent-row a[aria-current="page"]');
  await expect(link).toHaveAccessibleName('Geometry');
  await expect(link.locator('img')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage.getItem(`mentroo:preview:${new URLSearchParams(location.search).get('id')}`),
      ),
    )
    .not.toBeNull();
  await page.clock.install();
  await page.goto('/dashboard');
  const recent = page.getByRole('complementary').getByRole('link', { name: 'Geometry' });
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Open Geometry' }).locator('img'),
  ).toBeVisible();
  await expect(recent.locator('time')).toHaveText('now');
  await expect(recent.locator('img')).toHaveCount(0);
  await page.clock.fastForward(120_000);
  await expect(recent.locator('time')).toHaveText('2m');
});

test('Recent actions have a visible touch target and rename without opening the board @phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await createDeviceBoard(page);
  await page.getByRole('button', { name: 'Open sidebar' }).tap();
  const dots = actions(page, 'Geometry');
  await expect(dots).toHaveCSS('opacity', '1');
  await expect(dots).toHaveCSS('width', '44px');
  await expect(page.locator('.recent-row:visible time')).toHaveCSS('opacity', '1');
  await expect(page.locator('.recent-row:visible time')).toBeInViewport({ ratio: 1 });
  await dots.tap();
  const menu = page.getByRole('menu');
  await expect(menu).toBeInViewport({ ratio: 1 });
  await item(page, 'Rename').tap();
  const dialog = page.getByRole('dialog', { name: 'Rename board' });
  await dialog.getByLabel('Name').fill('Circles');
  await dialog.getByRole('button', { name: 'Save' }).tap();
  await expect(actions(page, 'Circles')).toBeVisible();
  await expect(page).toHaveURL(/dashboard$/);
});

test('Recent omits cloud artwork while the board card still shows it', async ({ page }) => {
  await signIn(page);
  const { body: board } = await api<{ id: string }>(page, 'POST', '/boards', {
    title: 'Cloud drawing',
  });
  await page.goto(`/b/${board.id}`);
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  const uploaded = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().endsWith(`/boards/${board.id}/preview`),
  );
  await drawRectangle(page, { x: 400, y: 250 });
  expect((await uploaded).ok()).toBe(true);
  await page.goto('/dashboard');
  const link = page
    .getByRole('complementary')
    .getByRole('link', { name: 'Cloud drawing', exact: true });
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Open Cloud drawing' }).locator('img'),
  ).toBeVisible();
  await expect(link.locator('[data-storage=cloud]')).toBeVisible();
  await expect(link.locator('img')).toHaveCount(0);
  await expect(link.getByText('C', { exact: true })).toHaveCount(0);
  await expect(link).toHaveAttribute('href', `/b/${board.id}`);
});

test('Recent distinguishes owner actions from permitted cloning without leaving the board', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { body: board } = await api<{ id: string }>(page, 'POST', '/boards', {
    title: 'Components',
  });
  const path = `/boards/${board.id}`;
  const share = await api<{ inviteUrl: string }>(page, 'PATCH', `${path}/settings`, {
    sharing: 'viewer',
  });
  await page.reload();
  const open = async (p: Page) => {
    const dots = actions(p, 'Components');
    await dots.focus();
    await dots.press('Enter');
    await expect(item(p, 'Remove from Recent')).toBeVisible();
  };
  const link = page
    .getByRole('complementary')
    .getByRole('link', { name: 'Components', exact: true });
  await expect(link.locator('[data-storage=cloud]')).toBeVisible();
  await expect(link).toHaveAccessibleDescription(/In your account · Cloud/);
  await open(page);
  for (const label of ['Duplicate board', 'Move to collection', 'Rename', 'Share', 'Delete'])
    await expect(item(page, label)).toBeVisible();
  await item(page, 'Share').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const member = await person(browser);
  try {
    const viewer = member.page;
    const token = new URLSearchParams(new URL(share.body.inviteUrl).hash.slice(1)).get('i');
    expect((await api(viewer, 'POST', `${path}/join`, { token })).status).toBe(200);
    await viewer.reload();
    await expect(
      viewer.getByRole('complementary').getByRole('link', { name: 'Components' }),
    ).toHaveAccessibleDescription(/Shared by .* · Cloud/);
    await open(viewer);
    await expect(viewer.getByRole('menuitem')).toHaveCount(2);
    await viewer.keyboard.press('Escape');
    await api(page, 'PATCH', `${path}/settings`, { allowCloning: true });
    await viewer.reload();
    await open(viewer);
    await expect(item(viewer, 'Clone board')).toBeVisible();
    await expect(viewer.getByRole('menuitem')).toHaveCount(3);
    await item(viewer, 'Remove from Recent').click();
    await expect(actions(viewer, 'Components')).toHaveCount(0);
    expect((await api(viewer, 'GET', path)).status).toBe(200);
  } finally {
    await member.context.close();
  }
});

test('renaming and filing the current board refreshes the canvas and collection links', async ({
  page,
}) => {
  await signIn(page);
  const { body: board } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Network' });
  await api(page, 'POST', '/collections', { title: 'Architecture' });
  await page.goto(`/b/${board.id}`);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const open = async (name: string) => {
    const trigger = actions(page, name);
    await trigger.focus();
    await trigger.press('Enter');
  };
  await open('Network');
  await item(page, 'Rename').click();
  const dialog = page.getByRole('dialog', { name: 'Rename board' });
  await dialog.getByLabel('Name').fill('DNS');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveTitle(/DNS/);
  await open('DNS');
  await item(page, 'Move to collection').click();
  await page.getByRole('button', { name: /Architecture/ }).click();
  await page.getByRole('button', { name: 'Move board', exact: true }).click();
  const collection = page.getByRole('region', { name: 'Collection boards' });
  await expect(collection.getByRole('link', { name: 'DNS' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(collection.getByRole('link', { name: 'Architecture' })).toBeVisible();
});
