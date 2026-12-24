import { expect, type Page, test } from '@playwright/test';
import { FEATURES } from '../packages/shared/src/features';
import { api, boardReady, person } from './helpers';

test.skip(!FEATURES.videoCalls, 'Video calls are disabled in this release');

/**
 * Two people on a board join its call, with Chromium's fake camera and microphone, through the
 * real Cloudflare SFU (skipped if this stack has no SFU keys). Real devices, browsers and
 * networks are covered by the manual plan in docs/call-test-plan.md.
 */
const playingVideos = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll('video')].filter((v) => {
        const s = v.srcObject as MediaStream | null;
        return (
          Boolean(s?.getVideoTracks().some((t) => t.readyState === 'live')) && v.readyState >= 2
        );
      }).length,
  );

test('two people join the call, see each other, and switch microphone', async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await person(browser);
  const guest = await person(browser);
  const { body: board } = await api<{ id: string }>(host.page, 'POST', '/boards', {
    title: 'E2E call',
  });
  const media = await api(host.page, 'POST', `/boards/${board.id}/media/session`);
  test.skip(media.status === 503, 'No Cloudflare SFU keys on this stack');

  await host.page.goto(`/b/${board.id}`);
  await boardReady(host.page);
  const { body: view } = await api<{ inviteUrl: string }>(
    host.page,
    'PATCH',
    `/boards/${board.id}/settings`,
    { sharing: 'editor' },
  );
  await guest.page.goto(view.inviteUrl);
  await boardReady(guest.page);

  for (const p of [host.page, guest.page])
    await p.getByRole('button', { name: 'Join call' }).click();
  for (const p of [host.page, guest.page])
    await expect(p.getByRole('button', { name: 'Leave call' })).toBeVisible({ timeout: 30_000 });

  // Each sees their own camera and the other person's.
  await expect.poll(() => playingVideos(host.page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => playingVideos(guest.page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);

  // The device menu lists the fake devices; picking one keeps the call going.
  await host.page.getByRole('button', { name: 'Microphone and camera' }).click();
  const mics = host.page.getByRole('menuitemradio');
  await expect(mics.first()).toBeVisible();
  await mics.first().click();
  await expect(host.page.getByRole('button', { name: 'Leave call' })).toBeVisible();
  await expect.poll(() => playingVideos(guest.page)).toBeGreaterThanOrEqual(2);

  // Leaving ends it for you only.
  await host.page.keyboard.press('Escape');
  await host.page.getByRole('button', { name: 'Leave call' }).click();
  await expect(host.page.getByRole('button', { name: 'Join call' })).toBeVisible();
  await expect(guest.page.getByRole('button', { name: 'Leave call' })).toBeVisible();

  await host.context.close();
  await guest.context.close();
});
