import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('bio formatting survives drafts, preview and public rendering @webkit', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const handle = `lena${Date.now()}`;
  await page.goto('/dashboard/page');
  await page.getByLabel('Username').fill(handle);
  await page.getByLabel('Display name').fill('Lena Park');
  const bio = page.getByRole('textbox', { name: 'Bio', exact: true });
  await bio.click();
  await page.keyboard.type('Design engineer');
  await page.keyboard.press('ControlOrMeta+a');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Bold').click();
  await expect(bio.locator('strong')).toHaveText('Design engineer');
  await bio.press('ControlOrMeta+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.getByLabel('Web address').fill('javascript:alert(1)');
  await button('Add link').click();
  await expect(page.getByText('Enter a valid http or https web address.')).toBeVisible();
  await page.getByLabel('Web address').fill('example.com/work');
  await button('Add link').click();
  await expect(bio.locator('a')).toHaveAttribute('href', 'https://example.com/work');
  await expect(bio).toBeFocused();
  await bio.press('Enter');
  await page.keyboard.type('I make tools for teams.');
  await expect(bio).toContainText('I make tools for teams.');
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await page.reload();
  await expect(bio.locator('strong')).toContainText('Design engineer');
  await button('Preview').click();
  await expect(page.locator('[data-bio] a')).toHaveText('Design engineer');
  await button('Publish').click();
  await button('Publish page').click();
  await expect(button('Unpublish')).toBeVisible();
  const visitor = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 320, height: 650 },
  });
  try {
    await visitor.goto(`/@${handle}`);
    const shown = visitor.locator('[data-bio]');
    await expect(shown.locator('strong')).toContainText('Design engineer');
    await expect(shown.locator('a')).toHaveAttribute('rel', /noopener/);
    await expect(shown).toContainText('I make tools for teams.');
    await expect(visitor.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /Design engineer\s+I make tools for teams\./,
    );
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  } finally {
    await visitor.close();
  }
});

test('bio toolbar, editing and length limit on a small screen @phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await signIn(page);
  await page.goto('/dashboard/page');
  const bio = page.getByRole('textbox', { name: 'Bio', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await bio.tap();
  await button('Italic').tap();
  await page.keyboard.type('Hello');
  await expect(bio.locator('em')).toHaveText('Hello');
  await bio.press('ControlOrMeta+a');
  await button('Underline').tap();
  await expect(bio.locator('u')).toHaveText('Hello');
  await button('Clear formatting').tap();
  await expect(bio.locator('u,em')).toHaveCount(0);
  await button('Undo bio change').tap();
  await expect(bio.locator('u')).toHaveText('Hello');
  await button('Redo bio change').tap();
  await expect(bio.locator('u')).toHaveCount(0);
  await bio.press('ControlOrMeta+a');
  await page.keyboard.insertText('a'.repeat(300));
  await page.keyboard.type('b');
  await expect(bio).toHaveText('a'.repeat(300));
  await expect(page.getByText(/Limit reached/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await button('Preview page').tap();
  await expect(button('Edit')).toBeInViewport();
  await button('Edit').tap();
  await expect(button('Preview page')).toBeInViewport();
  await expect(bio).toHaveText('a'.repeat(300));
  const tools = page.getByRole('group', { name: 'Format bio' });
  expect(await tools.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('bio links can be inserted, edited and removed, and paste is plain text', async ({ page }) => {
  await signIn(page);
  await page.goto('/dashboard/page');
  const bio = page.getByRole('textbox', { name: 'Bio', exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await bio.click();
  await button('Add bio link').click();
  await page.getByLabel('Link text (optional)').fill('See my work');
  await page.getByLabel('Web address').fill('example.org');
  await button('Add link').click();
  await expect(bio.locator('a')).toHaveText('See my work');
  await bio.press('ControlOrMeta+a');
  await button('Edit bio link').click();
  await page.getByLabel('Web address').fill('example.org/projects');
  await button('Update link').click();
  await expect(bio.locator('a')).toHaveAttribute('href', 'https://example.org/projects');
  await bio.press('ControlOrMeta+a');
  await button('Edit bio link').click();
  await button('Remove link').click();
  await expect(bio.locator('a')).toHaveCount(0);
  await expect(bio).toHaveText('See my work');
  await bio.press('ControlOrMeta+a');
  await bio.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', `Hello\n${'a'.repeat(293)}🌱x`);
    clipboardData.setData(
      'text/html',
      '<strong>Hello</strong><img src="https://invalid.example/">',
    );
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  });
  await expect(bio.locator('img,strong,a')).toHaveCount(0);
  await expect(page.getByText('Limit reached · 300/300')).toBeVisible();
  await expect(page.locator('[data-bio]')).toHaveText(`Hello\n${'a'.repeat(293)}🌱`);
});
