import { expect, type Page, test } from '@playwright/test';
import { api, boardReady, drawRectangle, person, shapes, signIn } from './helpers';

async function confirmCopy(page: Page, action: 'Duplicate' | 'Clone', title: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name of copy').fill(title);
  await dialog.getByRole('button', { name: action, exact: true }).click();
}

test('owner grants cloning independently of editing and a viewer gets a private drawing', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { body: b } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Template' });
  await page.goto(`/b/${b.id}`);
  await boardReady(page);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByLabel('General access').selectOption('link');
  await expect(page.getByLabel('Link role')).toHaveValue('viewer');
  await page.getByText('Access settings', { exact: true }).click();
  const clone = page.getByRole('switch', { name: 'Allow cloning' });
  await expect(clone).not.toBeChecked();
  await clone.click();
  await expect(clone).toBeChecked();
  await page.keyboard.press('Escape');
  const { body } = await api<{ inviteUrl: string }>(page, 'GET', `/boards/${b.id}`);
  const m = await person(browser);
  try {
    await m.page.goto(body.inviteUrl);
    await boardReady(m.page);
    await m.page.goto('/dashboard/shared');
    await m.page.getByRole('button', { name: 'More for Template' }).click();
    await m.page.getByRole('menuitem', { name: 'Clone board' }).click();
    await drawRectangle(page, { x: 390, y: 240 });
    await expect.poll(() => shapes(page)).toBe(1);
    await confirmCopy(m.page, 'Clone', 'Personal');
    await m.page.waitForURL('**/b/*');
    await boardReady(m.page);
    await expect.poll(() => shapes(m.page)).toBe(1);
    await drawRectangle(m.page, { x: 710, y: 420 });
    await expect.poll(() => shapes(m.page)).toBe(2);
    expect(await shapes(page)).toBe(1);
    const id = m.page.url().split('/b/')[1];
    expect((await api(page, 'GET', `/boards/${id}`)).status).toBe(404);
  } finally {
    await m.context.close();
  }
});

test('@phone duplicate a device collection with its boards, then duplicate a board separately', async ({
  page,
}) => {
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.getByLabel('Collection name').fill('System design');
  await page.getByRole('button', { name: 'Create collection' }).click();
  await page.getByRole('main').getByRole('button', { name: 'New board' }).click();
  await page.getByLabel('Board name').fill('Queues');
  await page.getByRole('button', { name: 'Create board' }).click();
  await boardReady(page);
  await page.getByRole('button', { name: 'Pen', exact: true }).tap();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 95, y: 245 }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: 205, y: 319 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => shapes(page)).toBe(1);
  await page.goto('/dashboard/collections');
  await page.getByRole('link', { name: /System design.*1 board/ }).click();
  const original = page.url();
  await page.getByRole('button', { name: 'Collection options' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate collection' }).click();
  await confirmCopy(page, 'Duplicate', 'Study group');
  await expect(page.getByRole('heading', { name: 'Study group' })).toBeVisible();
  expect(page.url()).not.toBe(original);
  await page.getByRole('button', { name: 'More for Queues' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate board' }).click();
  await confirmCopy(page, 'Duplicate', 'Practice');
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  await expect.poll(() => shapes(page)).toBe(1);
  await page.goto(original);
  await expect(page.getByRole('link', { name: 'Open Queues' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Practice' })).toHaveCount(0);
});

test('@phone collection viewers can clone when enabled and the copy is private', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { body: c } = await api<{ id: string }>(page, 'POST', '/collections', { title: 'DSA' });
  await api(page, 'POST', '/boards', { title: 'Trees', collectionId: c.id });
  await page.goto(`/dashboard/collection?id=${c.id}`);
  await page.getByRole('button', { name: 'Share collection' }).click();
  await page.getByText('Access settings', { exact: true }).click();
  const toggle = page.getByRole('switch', { name: 'Allow cloning' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.getByLabel('General access').selectOption('link');
  await expect(page.getByLabel('Link role')).toHaveValue('viewer');
  const invite = (
    await api<{ inviteUrl: string }>(
      page,
      'GET',
      `/collections/${new URL(page.url()).searchParams.get('id')}`,
    )
  ).body.inviteUrl;
  const guest = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true });
  try {
    await guest.goto(invite);
    await guest.getByRole('checkbox', { name: /I agree to the Terms/ }).check();
    await guest.getByRole('button', { name: 'Open collection' }).tap();
    await guest.getByRole('button', { name: 'Clone collection' }).tap();
    const login = guest.getByRole('link', { name: 'Sign in to clone' });
    await expect(login).toBeVisible();
    await login.tap();
    await expect(guest).toHaveURL(/login\?next=/);
    expect(new URL(guest.url()).searchParams.get('next')).toBe(`/dashboard/collection?id=${c.id}`);
  } finally {
    await guest.close();
  }
  const member = await person(browser);
  try {
    await member.page.setViewportSize({ width: 360, height: 700 });
    await member.page.goto(invite);
    await member.page.getByRole('button', { name: 'Clone collection' }).click();
    await confirmCopy(member.page, 'Clone', 'My DSA');
    await expect(member.page.getByRole('heading', { name: 'My DSA' })).toBeVisible();
    await expect(member.page.getByText(/1 board.*Private/)).toBeVisible();
    await expect(member.page.getByRole('link', { name: 'Open Trees' })).toBeVisible();
  } finally {
    await member.context.close();
  }
});
