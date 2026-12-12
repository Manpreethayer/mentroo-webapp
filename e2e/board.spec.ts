import { type BrowserContext, expect, type Page, test } from '@playwright/test';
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
  const { body: board } = await api<{ inviteUrl: string }>(host.page, 'GET', `/boards/${boardId}`);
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
