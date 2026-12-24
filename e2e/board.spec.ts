import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { FEATURES } from '../packages/shared/src/features';
import { api, boardReady, drawRectangle, person, shapes } from './helpers';

/**
 * One board, three people: the host, someone they invite, and a stranger. Live drawing both ways,
 * persistence across a reload, view-only enforced by the server, offline edits catching up, and
 * the stranger kept out.
 */
test.describe.configure({ mode: 'serial' });

let host: { context: BrowserContext; page: Page };
let guest: { context: BrowserContext; page: Page };
let boardId = '';

test.beforeAll(async ({ browser }) => {
  host = await person(browser);
  guest = await person(browser);
  const created = await api<{ id: string }>(host.page, 'POST', '/boards', { title: 'E2E board' });
  expect(created.status).toBe(200);
  boardId = created.body.id;
});

test.afterAll(async () => {
  await host?.context.close();
  await guest?.context.close();
});

test('the invited person joins, and both draw on one board live', async () => {
  await host.page.goto(`/b/${boardId}`);
  await boardReady(host.page);
  await expect(host.page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  await expect(host.page.getByRole('button', { name: 'Record', exact: true })).toBeVisible({
    visible: FEATURES.recordings,
  });
  await expect(host.page.getByRole('button', { name: 'Join call' })).toBeVisible({
    visible: FEATURES.audioCalls,
  });
  const { body: board } = await api<{ inviteUrl: string }>(
    host.page,
    'PATCH',
    `/boards/${boardId}/settings`,
    { sharing: 'editor' },
  );
  if (!FEATURES.audioCalls) {
    expect((await api(host.page, 'POST', `/boards/${boardId}/media/session`)).status).toBe(404);
    expect((await api(host.page, 'POST', `/boards/${boardId}/people/everyone/mute`)).status).toBe(
      404,
    );
  }
  if (!FEATURES.recordings) {
    expect((await api(host.page, 'GET', '/sessions')).status).toBe(404);
    expect((await api(host.page, 'POST', `/boards/${boardId}/sessions`)).status).toBe(404);
  }
  if (!FEATURES.books) expect((await api(host.page, 'GET', '/books')).status).toBe(404);
  expect(board.inviteUrl).toContain(`/b/${boardId}#i=`);

  await guest.page.goto(board.inviteUrl);
  await boardReady(guest.page);

  await drawRectangle(host.page, { x: 300, y: 300 });
  await expect.poll(() => shapes(host.page)).toBe(1);
  await expect.poll(() => shapes(guest.page)).toBe(1);
  await drawRectangle(guest.page, { x: 500, y: 300 });
  await expect.poll(() => shapes(host.page)).toBe(2);
});

test('the drawing is still there after a reload', async () => {
  await guest.page.reload();
  await boardReady(guest.page);
  await expect.poll(() => shapes(guest.page)).toBe(2);
});

test('edits made offline arrive once the connection is back', async () => {
  await guest.context.setOffline(true);
  await drawRectangle(guest.page, { x: 300, y: 450 });
  await guest.page.waitForTimeout(1500);
  expect(await shapes(host.page)).toBe(2);
  await guest.context.setOffline(false);
  await expect.poll(() => shapes(host.page), { timeout: 30_000 }).toBe(3);
});

test('on a view-only board, a participant’s edits reach nobody', async () => {
  const off = await api(host.page, 'PATCH', `/boards/${boardId}/settings`, {
    everyoneCanDraw: false,
  });
  expect(off.status).toBe(200);
  await guest.page.reload();
  await boardReady(guest.page);
  // The page itself is view-only now; even an edit forced in through Excalidraw is dropped by
  // the server.
  await guest.page.evaluate(() => {
    const h = (window as unknown as { h: { elements: object[] } }).h;
    const el = { ...(h.elements[0] as object), id: 'forced', version: 99, versionNonce: 1 };
    h.elements = [...h.elements, el];
  });
  await host.page.waitForTimeout(2000);
  expect(await shapes(host.page)).toBe(3);
  await api(host.page, 'PATCH', `/boards/${boardId}/settings`, { everyoneCanDraw: true });
});

test('someone without the invite can’t open the board', async ({ browser }) => {
  const stranger = await person(browser);
  await stranger.page.goto(`/b/${boardId}`);
  await expect(stranger.page.getByText('This board isn’t available')).toBeVisible();
  expect((await api(stranger.page, 'GET', `/boards/${boardId}`)).status).toBe(404);
  await stranger.context.close();
});

test('offline edits survive leaving the board and warn before sign-out', async () => {
  const { page, context } = host;
  await page.goto(`/b/${boardId}`);
  await boardReady(page);
  const before = await shapes(page);
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveAttribute(
    'data-storage',
    'cloud',
  );
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Offline', exact: true })).toHaveAttribute(
    'data-storage',
    'device',
  );
  await drawRectangle(page, { x: 700, y: 330 });
  await expect.poll(() => shapes(page)).toBe(before + 1);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('button', { name: /e2e-/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByText('Sign out with pending uploads?')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.goto('about:blank');
  await context.setOffline(false);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Reopen board to sync' }).click();
  await boardReady(page);
  await expect.poll(() => shapes(page)).toBe(before + 1);
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Open E2E board' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reopen board to sync' })).toHaveCount(0);
});
