import { expect, type Page, test } from '@playwright/test';
import { drawRectangle, hasInk } from './helpers';

// next dev doesn't register a service worker. Run on a clean production build.
test.skip(process.env.E2E_PRODUCTION !== '1', 'Needs a local production build');

async function waitForOfflineAssets(page: Page) {
  // The worker installs the HTML first. Network idle can precede the idle
  // callback that caches each route's scripts and the dynamic drawing tools.
  const files = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    return (await fetch('/offline-files.json')).json() as Promise<string[]>;
  });
  expect(files.length).toBeGreaterThan(0);
  await expect
    .poll(
      () =>
        page.evaluate(async (assets) => {
          if (!navigator.serviceWorker.controller) return ['service worker'];
          const needed = new Set(assets);
          for (const path of [
            '/dashboard',
            '/dashboard/collections',
            '/dashboard/collection',
            '/local/board',
          ]) {
            const page = await caches.match(path);
            if (!page) return [path];
            const html = await page.text();
            for (const match of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g))
              if (match[1]) needed.add(match[1]);
          }
          const stored = new Set<string>();
          for (const key of await caches.keys()) {
            const cache = await caches.open(key);
            for (const request of await cache.keys()) stored.add(request.url);
          }
          return [...needed].filter((file) => !stored.has(new URL(file, location.href).href));
        }, files),
      { timeout: 30000 },
    )
    .toEqual([]);
}

test('cold dashboard can create and reopen a collection and canvas offline', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard');
  await waitForOfflineAssets(page);
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.getByLabel('Collection name').fill('Offline topics');
  await page.getByRole('button', { name: 'Create collection' }).click();
  await expect(page.getByRole('heading', { name: 'Offline topics' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'New board' }).click();
  await page.getByLabel('Board name').fill('Dynamic programming');
  await page.getByRole('button', { name: 'Create board' }).click();
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'On this device', exact: true })).toHaveAttribute(
    'data-storage',
    'device',
  );
  await expect.poll(() => hasInk(page)).toBe(false);
  await drawRectangle(page, { x: 360, y: 260 });
  await expect.poll(() => hasInk(page)).toBe(true);
  await page.goto('/dashboard/collections');
  await page.getByRole('link', { name: /Offline topics.*1 board/ }).click();
  await page.getByRole('button', { name: 'Collection options' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate collection' }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Copy of Offline topics' })).toBeVisible();
  await page.getByRole('link', { name: 'Open Dynamic programming' }).click();
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  await expect.poll(() => hasInk(page)).toBe(true);
  await expect(page.getByText('Saved on this device as you draw.')).toBeHidden();
  expect(errors).toEqual([]);
});

test('first visit through the landing page can reopen a board offline', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().click();
  await expect(page.locator('.excalidraw canvas').first()).toBeVisible();
  await waitForOfflineAssets(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Rectangle', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
