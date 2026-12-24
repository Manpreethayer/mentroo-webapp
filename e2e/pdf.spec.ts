import { expect, test } from '@playwright/test';
import { FEATURES } from '../packages/shared/src/features';
import { api, pdf, person } from './helpers';

test.skip(!FEATURES.books, 'Books are disabled in this release');

test('with no account: open a PDF from the home page, bookmark it, and find it again', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('input[type=file][accept*="pdf"]').setInputFiles(pdf('E2E device book'));
  await page.waitForURL('**/local/book?id=*');
  await expect(page.getByText('E2E device book').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Highlighter (H)' })).toBeVisible({
    visible: FEATURES.privateNotes,
  });
  await expect(page.getByRole('tab', { name: 'Flashcards' })).toBeVisible({
    visible: FEATURES.flashcards,
  });
  await expect(page.getByRole('button', { name: 'Read together' })).toBeVisible({
    visible: FEATURES.readingRooms,
  });

  await page.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove bookmark' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Remove bookmark' })).toBeVisible();

  await page.goto('/dashboard/books');
  await expect(page.getByText('E2E device book').first()).toBeVisible();
});

test('with an account: a PDF goes to the library, keeps its bookmark, and stays private', async ({
  browser,
}) => {
  const owner = await person(browser);
  await owner.page.goto('/dashboard/books');
  await owner.page
    .locator('input[type=file][accept*="pdf"]')
    .setInputFiles(pdf('E2E account book'));
  await expect(owner.page.getByText('E2E account book').first()).toBeVisible({ timeout: 30_000 });
  const { body: books } = await api<{ id: string; name: string }[]>(owner.page, 'GET', '/books');
  const book = books.find((b) => b.name === 'E2E account book');
  expect(book).toBeTruthy();

  await owner.page.goto(`/read/${book?.id}`);
  await owner.page.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await expect(owner.page.getByRole('button', { name: 'Remove bookmark' })).toBeVisible();
  await owner.page.waitForTimeout(3000); // the notebook saves within a few seconds
  await owner.page.reload();
  await expect(owner.page.getByRole('button', { name: 'Remove bookmark' })).toBeVisible();

  // Someone else can't read it.
  const other = await person(browser);
  expect((await api(other.page, 'GET', `/books/${book?.id}`)).status).toBe(404);
  await other.context.close();
  await owner.context.close();
});
