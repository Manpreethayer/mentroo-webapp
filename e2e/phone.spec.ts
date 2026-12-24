import { expect, test } from '@playwright/test';
import { FEATURES } from '../packages/shared/src/features';
import { boardReady, shapes } from './helpers';

/** Phone-size layouts (Pixel 7): run with `--project=phone`. */
test('@phone a board on a phone has the sidebar, with the board’s own actions and enabled navigation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().click();
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByText('This board')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Library' })).toBeVisible({
    visible: FEATURES.books,
  });
});

test('@phone the home page fits a phone, with the enabled actions', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start a board, free' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open a PDF' }).first()).toBeVisible({
    visible: FEATURES.books,
  });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('@phone create, switch views and find a saved board from the dashboard', async ({ page }) => {
  await page.goto('/dashboard');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('New board').tap();
  await page.getByRole('textbox', { name: 'Board name' }).fill('Geometry lesson');
  await button('Create board').tap();
  await page.waitForURL('**/local/board?id=*');
  const url = page.url();
  await boardReady(page);
  await page.getByRole('link', { name: /currently on Geometry lesson/ }).tap();
  await expect(page.getByRole('link', { name: 'Open Geometry lesson' })).toBeVisible();
  await button('List').tap();
  await expect(button('List')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('main').getByRole('link', { name: 'Geometry lesson' })).toBeVisible();
  await button('Search boards').tap();
  await page.getByRole('textbox', { name: 'Search boards' }).fill('geometry');
  await page.getByRole('option', { name: /Geometry lesson/ }).tap();
  await expect(page).toHaveURL(url);
});

test('@phone drawing tools fit, styles stay clear and touch ink can be undone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().tap();
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dock = page.getByRole('toolbar', { name: 'Drawing tools' });
  const fits = async () => {
    await expect(dock).toBeVisible();
    await expect
      .poll(() =>
        dock.evaluate((el) => {
          const d = el.getBoundingClientRect();
          const u = document.querySelector('[aria-label="Undo"]')?.getBoundingClientRect();
          return (
            d.left >= 0 &&
            d.right <= innerWidth &&
            d.bottom <= innerHeight &&
            !!u &&
            (u.top >= d.bottom || u.left >= d.right)
          );
        }),
      )
      .toBe(true);
  };
  await fits();
  await button('Pen').tap();
  await button('More colours').tap();
  await button('Colour #1971c2').tap();
  await expect(button('Colour #1971c2')).not.toBeVisible();
  await button('Edit').tap();
  await expect(dock).toBeHidden();
  await button('Edit').tap();
  await fits();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 75, y: 235 }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: 198, y: 293 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => shapes(page)).toBe(1);
  await button('Undo').tap();
  await expect.poll(() => shapes(page)).toBe(0);
  await button('Redo').tap();
  await expect.poll(() => shapes(page)).toBe(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(button('Rectangle')).toBeVisible();
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(button('Shapes: Rectangle')).toBeVisible();
  await fits();
  await button('More tools').tap();
  await page.getByRole('menuitem', { name: 'Pan board' }).tap();
  await expect(button('More tools')).toHaveAttribute('aria-expanded', 'false');
});

test('@phone pinch zoom and stylus input leave no extra ink from fingers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a board, free' }).first().tap();
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', xs: number[]) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ x, y: 300, id })),
    });
  const zoom = () =>
    page.evaluate(
      () => (window as unknown as { h: { state: { zoom: { value: number } } } }).h.state.zoom.value,
    );
  const initial = await zoom();
  await touch('touchStart', [150, 250]);
  await touch('touchMove', [130, 270]);
  await touch('touchMove', [110, 290]);
  await touch('touchEnd', []);
  await expect.poll(zoom).toBeGreaterThan(initial);
  await page.getByRole('button', { name: 'Pen', exact: true }).tap();
  const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      pointerType: 'pen',
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      x,
      y: 350,
      force: 0.5,
    });
  await pen('mousePressed', 90);
  await pen('mouseMoved', 150);
  await pen('mouseMoved', 235);
  await pen('mouseReleased', 235);
  await expect.poll(() => shapes(page)).toBe(1);
  await touch('touchStart', [80]);
  await touch('touchMove', [230]);
  await touch('touchEnd', []);
  await page.getByRole('button', { name: 'More tools' }).tap();
  await expect(page.getByRole('menuitemcheckbox', { name: /Stylus only/ })).toBeChecked();
  expect(await shapes(page)).toBe(1);
});
