import { expect, type Page, test } from '@playwright/test';
import { api, boardReady, signIn } from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function inspectInvite(page: Page, kind: 'board' | 'collection', title: string) {
  const label = kind === 'board' ? 'Board' : 'Collection';
  const dialog = page.getByRole('dialog', { name: `${label} invite` });
  const preview = dialog.getByRole('img', { name: `${label} card for ${title}` });
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalHeight))
    .toBe(1350);
  const download = async (action: string) => {
    const pending = page.waitForEvent('download');
    await button(page, action).click();
    const file = await pending;
    expect(await file.failure()).toBeNull();
    return file.suggestedFilename();
  };
  expect(await download('Download card')).toBe(`mentroo-${kind}-card.png`);
  await dialog.getByRole('tab', { name: 'QR code' }).click();
  expect(await download('Download QR code')).toBe(`mentroo-${kind}.png`);
  const qr = dialog.getByRole('img', { name: 'Mentroo QR code' });
  await expect(qr).toBeVisible();
  // Compare the actual QR pixels across entry points and after rotating the invite.
  const digest = await qr.evaluate(async (img: HTMLImageElement) => {
    const bytes = await (await fetch(img.src)).arrayBuffer();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  return digest;
}

test('dashboard and board QR codes follow the same resettable invite', async ({ page }) => {
  await signIn(page);
  const { body } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Sharding' });
  await page.goto('/dashboard');
  await button(page, 'More for Sharding').click();
  await page.getByRole('menuitem', { name: 'Share', exact: true }).click();
  await page.getByLabel('General access').selectOption('link');
  await button(page, 'QR card').click();
  const first = await inspectInvite(page, 'board', 'Sharding');
  await page.goto(`/b/${body.id}`);
  await boardReady(page);
  await button(page, 'Share').click();
  await button(page, 'QR card').click();
  expect(await inspectInvite(page, 'board', 'Sharding')).toEqual(first);
  await page.getByText('Access settings', { exact: true }).click();
  await button(page, 'Reset link').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset link' }).click();
  await expect(page.getByText(/Link reset/)).toBeVisible();
  await button(page, 'QR card').click();
  expect(await inspectInvite(page, 'board', 'Sharding')).not.toEqual(first);
  await expect(page.getByRole('switch', { name: 'Allow cloning' })).not.toBeChecked();
});

test('collection QR is only available for saved access @phone @webkit', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const { body } = await api<{ id: string }>(page, 'POST', '/collections', { title: 'Design' });
  await page.goto(`/dashboard/collection?id=${body.id}`);
  await button(page, 'Share collection').click();
  const qr = button(page, 'QR card');
  await expect(qr).toHaveCount(0);
  await page.getByLabel('General access').selectOption('link');
  await qr.click();
  const first = await inspectInvite(page, 'collection', 'Design');
  await page.getByLabel('Link role').selectOption('editor');
  await expect(page.getByLabel('Link role')).toHaveValue('editor');
  await qr.click();
  expect(await inspectInvite(page, 'collection', 'Design')).toEqual(first);
  await page.getByLabel('General access').selectOption('private');
  await expect(qr).toHaveCount(0);
  await button(page, 'Done').click();
  await button(page, 'Share collection').click();
  await expect(page.getByLabel('General access')).toHaveValue('private');
  await expect(qr).toHaveCount(0);
});
