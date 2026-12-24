import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { api, signIn } from './helpers';

const emoji = '👩🏽‍💻';

test('profile limits, clipboard feedback and long names fit at 320 px @phone @webkit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await signIn(page);
  await page.goto('/dashboard/page');
  const handle = `mira${Date.now()}`.padEnd(30, 'a');
  const user = page.getByLabel('Username');
  await user.fill(`@${handle.toUpperCase()}X`);
  await expect(user).toHaveValue(handle);
  await expect(page.getByText(/Only the text that fits/).first()).toBeVisible();
  const location = page.getByLabel('Location');
  await location.fill('B'.repeat(55));
  await expect(page.getByText('15 left', { exact: true })).toHaveCount(0);
  await location.fill('B'.repeat(56));
  await expect(page.getByText('14 left', { exact: true })).toBeVisible();
  await location.fill('L'.repeat(71));
  await expect(location).toHaveValue('L'.repeat(70));
  const name = page.getByLabel('Display name');
  const full = `${emoji}${'n'.repeat(63)}`;
  await name.fill(`${full}x`);
  await expect(name).toHaveValue(full);
  await page.getByLabel('Job title').fill('Q'.repeat(105));
  await expect(page.getByLabel('Job title')).toHaveValue('Q'.repeat(100));
  const bio = page.getByRole('textbox', { name: 'Bio', exact: true });
  await bio.click();
  await page.keyboard.insertText(emoji.repeat(201));
  await page.getByRole('button', { name: 'Add bio link' }).click();
  const link = page.getByLabel('Link text (optional)');
  await link.fill('a'.repeat(105));
  await expect(link).toHaveValue('a'.repeat(99));
  await page.getByLabel('Web address').fill('example.com');
  await page.getByRole('button', { name: 'Add link', exact: true }).click();
  await expect(page.getByText('Limit reached · 300/300')).toBeVisible();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue(full);
  await expect(bio.locator('a')).toHaveText('a'.repeat(99));
  await page.getByRole('tab', { name: 'Links' }).click();
  await page.getByRole('button', { name: 'Add social' }).click();
  const url = page.getByLabel('Web address');
  await url.fill('https://example.org');
  await url.fill('https://example.org/'.padEnd(2049, 'v'));
  await expect(url).toHaveValue('https://example.org');
  await expect(page.getByText(/Address too long/).first()).toBeVisible();
  const label = page.getByLabel('Profile label');
  await label.fill('w'.repeat(55));
  await expect(label).toHaveValue('w'.repeat(50));
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish page' }).click();
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible();
  await page.goto(`/@${handle}`);
  await expect(page.getByRole('heading', { name: full })).toBeVisible();
  await expect(page.locator('[data-bio] a')).toHaveText('a'.repeat(99));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const card = await page.request.get(`/@${handle}/card`);
  expect(card.ok()).toBe(true);
  expect(card.headers()['content-type']).toContain('image/png');
});

test('full page lists still allow editing and removal', async ({ page }) => {
  await signIn(page);
  const url = 'https://example.com';
  const draft = {
    name: 'Lena',
    title: '',
    location: '',
    handle: '',
    bio: '',
    theme: 'canvas',
    photo: null,
    work: [],
    links: Array.from({ length: 50 }, (_, i) => ({
      id: randomUUID(),
      title: `Item ${i}`,
      hidden: true,
      pinned: false,
      icon: 'link',
      url,
    })),
    socials: Array.from({ length: 15 }, (_, i) => ({ network: `Social ${i}`, url })),
  };
  expect((await api(page, 'PUT', '/me/page', { draft, revision: 0, publish: false })).status).toBe(
    200,
  );
  await page.goto('/dashboard/page');
  await page.getByRole('tab', { name: 'Links' }).click();
  await expect(page.getByRole('button', { name: 'Add link', exact: true })).toBeDisabled();
  const add = page.getByRole('button', { name: 'Add social' });
  await expect(add).toBeDisabled();
  await page.getByRole('button', { name: /^Social 0/ }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(add).toBeEnabled();
});

test('board and search accept 80 characters and preserve the suffix on paste', async ({ page }) => {
  await signIn(page);
  await page.getByRole('complementary').getByRole('button', { name: 'New board' }).click();
  const field = page.getByLabel('Board name');
  const prefix = emoji.repeat(76);
  await field.fill(`${prefix}end`);
  await field.evaluate((el: HTMLInputElement, at) => el.setSelectionRange(at, at), prefix.length);
  await page.keyboard.insertText('abc');
  const title = `${prefix}aend`;
  await expect(field).toHaveValue(title);
  await page.getByRole('button', { name: 'Create board' }).click();
  await page.waitForURL('**/b/*');
  await page.goto('/dashboard');
  await page
    .getByRole('button', { name: /Search boards/ })
    .first()
    .click();
  const search = page.getByRole('textbox', { name: 'Search boards' });
  await search.fill(`${title}z`);
  await expect(search).toHaveValue(title);
  await expect(page.getByRole('option').first()).toContainText(title);
});
