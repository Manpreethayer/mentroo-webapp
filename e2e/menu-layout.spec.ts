import { expect, test } from '@playwright/test';
import { api, signIn } from './helpers';

test('collection actions and sharing controls fit desktop and narrow screens @webkit', async ({
  page,
}) => {
  await signIn(page);
  const { body } = await api<{ id: string }>(page, 'POST', '/collections', {
    title: 'Study group',
  });
  await page.goto(`/dashboard/collection?id=${body.id}`);
  const options = page.getByRole('button', { name: 'Collection options' });
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 640 });
    await options.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeInViewport({ ratio: 1 });
    for (const name of ['Duplicate collection', 'Rename collection', 'Delete collection']) {
      const action = menu.getByRole('menuitem', { name });
      await expect(action).toBeVisible();
      const fits = await action.evaluate((item) => {
        const label = document.createRange();
        label.selectNodeContents(item);
        const lineHeight = Number.parseFloat(getComputedStyle(item).lineHeight);
        return (
          label.getBoundingClientRect().height <= lineHeight + 1 &&
          item.scrollWidth <= item.clientWidth &&
          item.clientHeight >= 44
        );
      });
      expect(fits, `${name} at ${width}px`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(options).toBeFocused();
    await page.getByRole('button', { name: 'Share collection' }).click();
    const dialog = page.getByRole('dialog');
    if (width === 1280) await dialog.getByLabel('General access').selectOption('link');
    await expect(dialog.getByLabel('Link role')).toHaveValue('viewer');
    await expect(dialog.getByRole('combobox')).toHaveCount(3);
    await expect
      .poll(() =>
        dialog.getByRole('combobox').evaluateAll((selects) =>
          selects.every((select) => {
            const icon = select.parentElement?.querySelector('svg');
            if (!icon) return false;
            const box = select.getBoundingClientRect();
            const arrow = icon.getBoundingClientRect();
            const style = getComputedStyle(select);
            return (
              style.appearance === 'none' &&
              getComputedStyle(icon).pointerEvents === 'none' &&
              box.right - arrow.right >= 8 &&
              box.right - arrow.left < Number.parseFloat(style.paddingRight) &&
              Math.abs(box.top + box.height / 2 - arrow.top - arrow.height / 2) < 1
            );
          }),
        ),
      )
      .toBe(true);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const done = dialog.getByRole('button', { name: 'Done' });
    await expect(done).toBeInViewport({ ratio: 1 });
    await done.click();
  }
});
