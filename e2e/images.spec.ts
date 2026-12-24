import { expect, test } from '@playwright/test';
import { api, expectImage, insertImage, signIn } from './helpers';

const files = '**/boards/*/files/*';

test('a failed upload survives leaving the board and resumes without reinserting', async ({
  page,
}) => {
  await signIn(page);
  const { body } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Image recovery' });
  await page.goto(`/b/${body.id}`);
  const saved = page.getByRole('button', { name: 'Saved', exact: true });
  await expect(saved).toBeVisible();
  await page.route(files, (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  );
  await insertImage(page);
  const retry = page.getByRole('button', { name: '1 image pending · Retry' });
  await expect(retry).toBeVisible();
  await expect(saved).toBeHidden();
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /e2e-/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByText('Sign out with pending uploads?')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Reopen board to sync' }).click();
  await expectImage(page);
  await expect(retry).toBeVisible();
  await page.unroute(files);
  await retry.click();
  await expect(saved).toBeVisible();
  await page.reload();
  await expectImage(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Open Image recovery' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reopen board to sync' })).toBeHidden();
});

test('an interrupted move retains the device board and a second attempt copies the image', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().click();
  await page.waitForURL('**/local/board?id=*');
  const local = page.url();
  await insertImage(page);
  await signIn(page);
  await page.goto(local);
  await expectImage(page);
  await page.route(files, (route) => route.abort());
  const share = async () => {
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await page.getByRole('button', { name: 'Move and share' }).click();
  };
  await share();
  await expect(page.getByText('It’s still here, on this device.')).toBeVisible();
  await expect(page).toHaveURL(local);
  await page.unroute(files);
  await page.reload();
  await expectImage(page);
  await share();
  await page.waitForURL('**/b/*');
  await expectImage(page);
});

test('duplicated board has its own stored image after the original is erased', async ({ page }) => {
  await signIn(page);
  const { body } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Diagram' });
  await page.goto(`/b/${body.id}`);
  const saved = page.getByRole('button', { name: 'Saved', exact: true });
  await expect(saved).toBeVisible();
  await insertImage(page);
  await expect(saved).toBeVisible();
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'More for Diagram' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate board' }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await page.waitForURL('**/b/*');
  expect(page.url()).not.toContain(body.id);
  await expectImage(page);
  expect((await api(page, 'DELETE', `/boards/${body.id}`)).status).toBe(200);
  expect((await api(page, 'DELETE', `/boards/${body.id}/forever`)).status).toBe(200);
  await page.reload();
  await expectImage(page);
});
