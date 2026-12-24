import { expect, type Page, test } from '@playwright/test';
import { api, boardReady, invitationFor, person, signIn } from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const confirm = (page: Page, name: string) =>
  page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click();
async function invite(page: Page, email: string) {
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await button(page, 'Invite').click();
  await expect(page.getByText('Invitation sent.', { exact: true })).toBeVisible();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();
}
test('owner invites privately, changes a live role, and rotates only link access', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { body: b } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Practice' });
  const path = `/boards/${b.id}`;
  const member = await person(browser);
  const visitor = await person(browser);
  try {
    await page.goto(`/b/${b.id}`);
    await boardReady(page);
    await button(page, 'Share').click();
    await expect(page.getByLabel('General access')).toHaveValue('private');
    await invite(page, member.email);
    const url = await invitationFor(member.email, 'Viewer');
    expect(url.origin).toBe(new URL(page.url()).origin);
    expect(url.pathname).toBe('/login');
    expect(url.searchParams.get('next')).toBe(`/b/${b.id}`);
    expect(url.hash).toBe('');
    await member.page.goto(url.href);
    await boardReady(member.page);
    await expect(button(member.page, 'Share')).toHaveCount(0);
    const draw = button(member.page, 'Rectangle');
    await expect(draw).toHaveCount(0);
    await page.getByLabel(`Role for ${member.email}`).selectOption('editor');
    await expect(draw).toBeVisible();
    await page.getByLabel('General access').selectOption('link');
    await expect(page.getByLabel('Link role')).toHaveValue('viewer');
    const { body } = await api<{ inviteUrl: string }>(page, 'GET', path);
    await visitor.page.goto(body.inviteUrl);
    await boardReady(visitor.page);
    await expect(button(visitor.page, 'Rectangle')).toHaveCount(0);
    await expect(page.getByText(visitor.email)).toHaveCount(0);
    await page.getByText('Access settings', { exact: true }).click();
    await button(page, 'Reset link').click();
    await confirm(page, 'Reset link');
    await expect(visitor.page.getByText(/no longer on this board/)).toBeVisible();
    await expect(draw).toBeVisible();
    await page.getByLabel(`Role for ${member.email}`).selectOption('remove');
    await confirm(page, 'Remove');
    await expect(member.page.getByText(/no longer on this board/)).toBeVisible();
    expect((await api(member.page, 'GET', path)).status).toBe(404);
  } finally {
    await visitor.context.close();
    await member.context.close();
  }
});

test('a restricted collection grants and revokes live access to its boards @phone', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { body: c } = await api<{ id: string }>(page, 'POST', '/collections', {
    title: 'Practice',
  });
  const path = `/collections/${c.id}`;
  await api(page, 'POST', '/boards', { title: 'Trees', collectionId: c.id });
  const member = await person(browser);
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/dashboard/collection?id=${c.id}`);
    await button(page, 'Share collection').click();
    await page.getByLabel('Invitation role').selectOption('editor');
    await invite(page, member.email);
    const dialog = page.getByRole('dialog');
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const url = await invitationFor(member.email, 'Editor');
    expect(url.origin).toBe(new URL(page.url()).origin);
    expect(url.searchParams.get('next')).toBe(`/dashboard/collection?id=${c.id}`);
    await member.page.goto(url.href);
    await member.page.getByRole('link', { name: 'Open Trees' }).click();
    await boardReady(member.page);
    await page.getByText('Access settings', { exact: true }).click();
    await button(page, 'Revoke all access').click();
    await confirm(page, 'Revoke all access');
    await expect(member.page.getByText(/no longer on this board/)).toBeVisible();
    expect((await api(member.page, 'GET', path)).status).toBe(404);
  } finally {
    await member.context.close();
  }
});
