import { expect, type Page, test } from '@playwright/test';
import { FEATURES } from '../packages/shared/src/features';
import { boardReady, shapes } from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

test('the sketch pad moves, erases, undoes and opens editable strokes', async ({ page }) => {
  test.skip(FEATURES.audiencePages, 'Full marketing homepage has its own demo');
  await page.goto('/');
  const pad = page.getByRole('application', { name: /Sketch pad/ });
  await pad.scrollIntoViewIfNeeded();
  const { x, y } = await pad.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  const lines = pad.locator('[data-stroke]');
  await button(page, 'Blue').click();
  await expect(pad).toHaveCSS('cursor', /1971c2.*3 26, crosshair/);
  const cdp = await page.context().newCDPSession(page);
  const pen = { pointerType: 'pen', button: 'left', clickCount: 1 } as const;
  await cdp.send('Input.dispatchMouseEvent', { ...pen, type: 'mousePressed', x, y, buttons: 1 });
  await cdp.send('Input.dispatchMouseEvent', {
    ...pen,
    type: 'mouseMoved',
    x: x + 90,
    y: y + 20,
    buttons: 1,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    ...pen,
    type: 'mouseReleased',
    x: x + 90,
    y: y + 20,
    buttons: 0,
  });
  await expect(lines).toHaveCount(1);
  const line = lines.first().locator('polyline').first();
  const top = (await line.boundingBox())?.y ?? 0;
  await button(page, 'Select').click();
  await drag(page, x, y, 0, 40);
  expect((await line.boundingBox())?.y).toBeCloseTo(top + 40, 0);
  await button(page, 'Marker').click();
  await drag(page, x - 100, y - 60, 100, 40);
  await button(page, 'Eraser').click();
  await page.mouse.click(x - 50, y - 40);
  await expect(lines).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(lines).toHaveCount(2);
  await button(page, 'Redo').click();
  await expect(lines).toHaveCount(1);
  await button(page, 'Undo').click();
  await button(page, 'Clear drawing').click();
  await expect(lines).toHaveCount(0);
  await button(page, 'Undo').click();
  await button(page, 'Pen').click();
  await page.mouse.click(x + 110, y);
  await expect(lines).toHaveCount(3);
  await button(page, 'Keep drawing').first().click();
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  await expect.poll(() => shapes(page)).toBe(3);
  await page.reload();
  await boardReady(page);
  await expect.poll(() => shapes(page)).toBe(3);
  const elements = await page.evaluate(() =>
    (
      window as unknown as {
        h: { elements: { type: string; strokeColor: string; opacity: number }[] };
      }
    ).h.elements.map((e) => [e.type, e.strokeColor, e.opacity]),
  );
  expect(elements).toEqual([
    ['freedraw', '#1971c2', 100],
    ['freedraw', '#f08c00', 35],
    ['freedraw', '#1971c2', 100],
  ]);
});

test('board pen and marker follow tool changes and release the selection cursor', async ({
  page,
}) => {
  await page.goto('/');
  await button(page, 'Start a board, free').first().click();
  await page.waitForURL('**/local/board?id=*');
  await boardReady(page);
  await page.getByText('Draw with pen', { exact: true }).click();
  const canvas = page.locator('.excalidraw__canvas.interactive');
  await page.mouse.move(540, 270);
  await expect(button(page, 'Pen')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveCSS('cursor', /3 26, crosshair/);
  await drag(page, 540, 270, 80, 50);
  await button(page, 'Marker').click();
  await expect(canvas).toHaveCSS('cursor', /f08c00.*3 26, crosshair/);
  await drag(page, 540, 390, 80, 50);
  await expect.poll(() => shapes(page)).toBe(2);
  await button(page, 'Eraser').click();
  await drag(page, 580, 260, 0, 65);
  await expect.poll(() => shapes(page)).toBe(1);
  await button(page, 'Pen').click();
  await page.mouse.move(550, 250);
  await expect(canvas).toHaveCSS('cursor', /3 26, crosshair/);
  await page.keyboard.press('v');
  await expect(button(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).not.toHaveCSS('cursor', /3 26, crosshair/);
});

test('@phone a finger stroke survives moving into a board', async ({ page }) => {
  test.skip(FEATURES.audiencePages, 'Full marketing homepage has its own demo');
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto('/');
  const pad = page.getByRole('application', { name: /Sketch pad/ });
  await pad.scrollIntoViewIfNeeded();
  const { x, y } = await pad.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return { x: box.left + 65, y: box.top + 50 };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: x + 85, y: y + 55 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(pad.locator('[data-stroke]')).toHaveCount(1);
  // The hero and footer also say "Keep drawing". Tap the control next to the sketch.
  const keepDrawing = page
    .getByRole('region', { name: 'Try the whiteboard' })
    .getByRole('button', { name: 'Keep drawing', exact: true });
  await keepDrawing.scrollIntoViewIfNeeded();
  await expect(keepDrawing).toBeInViewport({ ratio: 1 });
  await keepDrawing.tap();
  await expect(page).toHaveURL(/\/local\/board\?id=[\w-]+$/);
  await boardReady(page);
  await expect.poll(() => shapes(page)).toBe(1);
});
