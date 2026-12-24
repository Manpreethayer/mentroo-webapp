import { expect, test } from '@playwright/test';
import { api, drawRectangle, hasInk, person } from './helpers';

test.skip(process.env.E2E_PRODUCTION !== '1', 'Needs a local production build');

test('a viewer sees live ink in a production board', async ({ browser }) => {
  const host = await person(browser);
  const guest = await person(browser);
  try {
    const created = await api<{ id: string }>(host.page, 'POST', '/boards', {
      title: 'Release smoke',
    });
    expect(created.status).toBe(200);
    const id = created.body.id;
    const shared = await api<{ inviteUrl: string }>(host.page, 'PATCH', `/boards/${id}/settings`, {
      sharing: 'viewer',
    });
    expect(shared.status).toBe(200);
    const url = new URL(shared.body.inviteUrl);
    // The local API also serves the dev stack. Keep both sessions on the production test port.
    await host.page.goto(`/b/${id}`);
    await guest.page.goto(url.pathname + url.search + url.hash);
    await expect.poll(() => hasInk(guest.page)).toBe(false);
    await drawRectangle(host.page, { x: 360, y: 260 });
    await expect.poll(() => hasInk(host.page)).toBe(true);
    await expect.poll(() => hasInk(guest.page)).toBe(true);
  } finally {
    await Promise.all([host.context.close(), guest.context.close()]);
  }
});
