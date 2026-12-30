import { expect, type Page, test } from '@playwright/test';
import { api, boardReady, drawRectangle, person, shapes, signIn } from './helpers';

async function createFolder(page: Page, title: string) {
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.getByLabel('Collection name').fill(title);
  await page.getByRole('button', { name: 'Create collection' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

test('collection link grants current and future boards, changes live permissions and preserves boards on delete', async ({
  page,
  browser,
}) => {
  await signIn(page);
  await api(page, 'POST', '/boards', { title: 'DNS' });
  await createFolder(page, 'System Design');
  const url = page.url();
  const id = new URL(url).searchParams.get('id');
  await page.getByRole('button', { name: /Add existing/ }).click();
  await page.getByRole('button', { name: 'DNS' }).click();
  await page.getByRole('button', { name: 'Add board' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Open DNS' })).toBeVisible();
  await page.getByRole('button', { name: 'Share collection' }).click();
  await page.getByLabel('General access').selectOption('link');
  await expect(page.getByLabel('Link role')).toHaveValue('viewer');
  const invite = (
    await api<{ inviteUrl: string }>(
      page,
      'GET',
      `/collections/${new URL(page.url()).searchParams.get('id')}`,
    )
  ).body.inviteUrl;
  await page.getByRole('button', { name: 'Done' }).click();
  const member = await person(browser);
  try {
    await member.page.goto(invite);
    await expect(member.page.getByRole('heading', { name: 'System Design' })).toBeVisible();
    await member.page.goto('/dashboard/collections');
    await member.page.getByRole('link', { name: 'Shared with me' }).click();
    await member.page.getByRole('link', { name: /System Design/ }).click();
    await page.getByRole('main').getByRole('button', { name: 'New board' }).click();
    await expect(page.getByText(/Everyone with the collection link/)).toBeVisible();
    await page.getByLabel('Board name').fill('Sharding');
    await page.getByRole('button', { name: 'Create board' }).click();
    await boardReady(page);
    await member.page.reload();
    await member.page.getByRole('link', { name: 'Open Sharding' }).click();
    await boardReady(member.page);
    const tool = member.page.getByRole('button', { name: 'Rectangle', exact: true });
    await expect(tool).toHaveCount(0);
    await drawRectangle(page, { x: 400, y: 295 });
    await expect.poll(() => shapes(member.page)).toBe(1);
    expect((await api(page, 'PATCH', `/collections/${id}`, { sharing: 'editor' })).status).toBe(
      200,
    );
    await expect(tool).toBeVisible();
    await drawRectangle(member.page, { x: 600, y: 395 });
    await expect.poll(() => shapes(page)).toBe(2);
    await page.getByRole('button', { name: 'Open sidebar' }).click();
    await page
      .getByRole('region', { name: 'Collection boards' })
      .getByRole('link', { name: 'DNS' })
      .click();
    await boardReady(page);
    await expect.poll(() => shapes(page)).toBe(0);
    await page.goto(url);
    await page.getByRole('button', { name: 'Collection options' }).click();
    await page.getByRole('menuitem', { name: 'Delete collection' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete collection' }).click();
    await expect(member.page.getByText(/no longer on this board/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Sharding' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open DNS' })).toBeVisible();
  } finally {
    await member.context.close();
  }
});

test('@phone device collections keep boards grouped through sign-in and allow a guest to view', async ({
  page,
  browser,
}) => {
  await page.goto('/dashboard');
  await createFolder(page, 'DSA');
  const url = page.url();
  await page.getByRole('main').getByRole('button', { name: 'New board' }).click();
  await page.getByLabel('Board name').fill('Trees');
  await page.getByRole('button', { name: 'Create board' }).click();
  await boardReady(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Open Trees' })).toBeVisible();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await expect(page.getByRole('link', { name: /DSA.*1 board/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Trees' })).toHaveCount(0);
  await signIn(page);
  await page.goto(url);
  await page.getByRole('button', { name: 'Share collection' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Move to account' }).click();
  await expect(page).not.toHaveURL(/device=1/);
  await expect(page.getByRole('link', { name: 'Open Trees' })).toBeVisible();
  await page.getByRole('button', { name: 'Share collection' }).click();
  await page.getByLabel('General access').selectOption('link');
  await expect(page.getByLabel('Link role')).toHaveValue('viewer');
  const invite = (
    await api<{ inviteUrl: string }>(
      page,
      'GET',
      `/collections/${new URL(page.url()).searchParams.get('id')}`,
    )
  ).body.inviteUrl;
  const guest = await browser.newPage();
  try {
    await guest.goto(invite);
    await guest.getByRole('checkbox', { name: /I agree to the Terms/ }).check();
    await guest.getByRole('button', { name: 'Open collection' }).click();
    // The guest already verified when opening the collection. A second
    // widget failing to load must not block submitting a display name.
    await guest.getByRole('link', { name: 'Open Trees' }).waitFor();
    await guest.route('https://challenges.cloudflare.com/**', (route) => route.abort());
    await guest.getByRole('link', { name: 'Open Trees' }).click();
    const name = guest.getByLabel('Your name');
    await name.fill('👩🏽‍💻'.repeat(41));
    await expect(name).toHaveValue('👩🏽‍💻'.repeat(40));
    await name.fill('Learner');
    await guest.getByRole('button', { name: 'Join' }).click();
    await boardReady(guest);
    await expect(guest.getByRole('button', { name: 'Rectangle', exact: true })).toHaveCount(0);
    const openMenu = guest.getByRole('button', { name: 'Open sidebar' });
    await openMenu.click();
    const menu = guest.getByRole('dialog', { name: 'Menu' });
    await expect(menu.getByText('This board')).toBeVisible();
    await expect(menu.getByRole('button', { name: 'New board' })).toHaveCount(0);

    // Guest status persists across visits, but only the shared board has a restricted menu.
    await guest.setViewportSize({ width: 1280, height: 800 });
    await guest.goto('/dashboard');
    const sidebar = guest.getByRole('complementary');
    await expect(sidebar.getByRole('button', { name: 'New board' })).toBeVisible();
    await expect(sidebar.getByRole('button', { name: /Search boards/ })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Collections' })).toBeVisible();
    await guest.setViewportSize({ width: 360, height: 720 });
    await openMenu.click();
    await menu.getByRole('button', { name: 'New board' }).click();
    await expect(guest.getByRole('button', { name: 'In your account' })).toHaveCount(0);
    await guest.getByLabel('Board name').fill('My drawing');
    await guest.getByRole('button', { name: 'Create board' }).click();
    await guest.waitForURL('**/local/board?id=*');
    await boardReady(guest);
    await openMenu.click();
    await expect(menu.getByRole('link', { name: 'Collections' })).toBeVisible();
  } finally {
    await guest.close();
  }
});

test('rename a collection, move a board, restore it, and take it out again', async ({ page }) => {
  await signIn(page);
  await api(page, 'POST', '/boards', { title: 'Sorting' });
  await createFolder(page, 'Practice');
  const url = page.url();
  await page.getByRole('button', { name: 'Collection options' }).click();
  await page.getByRole('menuitem', { name: 'Rename collection' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Algorithms');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Algorithms' })).toBeVisible();
  await page.goto('/dashboard');
  const more = () => page.getByRole('button', { name: 'More for Sorting' }).click();
  const menu = (name: string) => page.getByRole('menuitem', { name, exact: true }).click();
  await more();
  await menu('Move to collection');
  await page.getByRole('button', { name: /Algorithms/ }).click();
  await page.getByRole('button', { name: 'Move board' }).click();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('link', { name: /Algorithms.*1 board/ }).click();
  await more();
  await menu('Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Start your collection' })).toBeVisible();
  await page.goto('/dashboard/deleted');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('button', { name: 'Restore board' }).click();
  await expect(page.getByText('No deleted boards')).toBeVisible();
  await page.goto(url);
  await more();
  await menu('Move to collection');
  await page.getByRole('button', { name: /No collection/ }).click();
  await page.getByRole('button', { name: 'Move board' }).click();
  await expect(page.getByRole('heading', { name: 'Start your collection' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Open Sorting' })).toBeVisible();
});

test('the sidebar sign-in returns to the selected device collection', async ({ page }) => {
  await page.goto('/dashboard');
  await createFolder(page, 'Return here');
  const original = new URL(page.url());
  await page.getByRole('button', { name: /Not signed in/ }).click();
  await page.getByRole('menuitem', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/login\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe(original.pathname + original.search);
});
