import { expect, type Page, test } from '@playwright/test';
import {
  api,
  boardReady,
  drawRectangle,
  expectImage,
  insertImage,
  shapes,
  signIn,
} from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function edit(page: Page) {
  await signIn(page);
  await page.goto('/dashboard/page');
  await page.addStyleTag({ content: 'nextjs-portal { display:none!important }' });
  const handle = `mira${Date.now()}`;
  await page.getByLabel('Display name').fill('Mira Tan');
  await page.getByLabel('Username').fill(handle);
  return handle;
}

test('publish a profile, view a drawing signed out, download a QR and unpublish', async ({
  page,
  browser,
}) => {
  const handle = await edit(page);
  await button(page, 'Save draft').click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  const { body: b } = await api<{ id: string }>(page, 'POST', '/boards', { title: 'Design study' });
  await page.goto(`/b/${b.id}`);
  await boardReady(page);
  await drawRectangle(page, { x: 400, y: 250 });
  await expect.poll(() => shapes(page)).toBe(1);
  await insertImage(page);
  await expect(button(page, 'Saved')).toBeVisible();
  await page.goto('/dashboard/page');
  await expect(page.getByLabel('Username')).toHaveValue(handle);
  const data = await page.evaluate(() => document.createElement('canvas').toDataURL());
  await page.getByLabel('Profile image').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'),
  });
  await button(page, 'Use photo').click();
  await page.getByRole('tab', { name: 'Work' }).click();
  await page
    .getByRole('tabpanel', { name: 'Work' })
    .getByRole('button', { name: /Design study/ })
    .click();
  await button(page, 'Publish').click();
  await button(page, 'Publish page').click();
  await expect(button(page, 'Unpublish')).toBeVisible();
  // A draft can diverge from the public card after publishing.
  await page.getByRole('tab', { name: 'Profile' }).click();
  await page.getByLabel('Display name').fill('Private draft name');
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await button(page, 'Share page').click();
  await expect(page.getByRole('img', { name: 'Profile card for Mira Tan' })).toBeVisible();
  await page.keyboard.press('Escape');
  const visitor = await browser.newPage();
  try {
    const path = `/@${handle}`;
    expect((await visitor.goto(path))?.status()).toBe(200);
    await expect(visitor.getByRole('heading', { name: 'Mira Tan' })).toBeVisible();
    await expect
      .poll(() =>
        visitor
          .locator('article img')
          .first()
          .evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBe(384);
    await expect(visitor.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      new RegExp(`${path}/card`),
    );
    await button(visitor, 'Share page').click();
    await expect(visitor.getByLabel('Public page link')).toHaveValue(visitor.url());
    const card = visitor.waitForEvent('download');
    await button(visitor, 'Download card').click();
    expect((await card).suggestedFilename()).toBe(`${handle}-mentroo-card.png`);
    await visitor.getByRole('tab', { name: 'QR code' }).click();
    const download = visitor.waitForEvent('download');
    await button(visitor, 'Download QR code').click();
    expect((await download).suggestedFilename()).toBe(`${handle}-mentroo.png`);
    await visitor.keyboard.press('Escape');
    await visitor.getByRole('link', { name: /Design study/ }).click();
    await expect(visitor.getByText('View only', { exact: true }).first()).toBeVisible();
    await boardReady(visitor);
    await expect.poll(() => shapes(visitor)).toBe(2);
    await expectImage(visitor);
    await expect(button(visitor, 'Clone board')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Insights' }).click();
    await expect(button(page, 'Page views, 1')).toBeVisible();
    await button(page, 'Work opens, 1').click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Design study' })).toContainText('1');
    await page.getByRole('tab', { name: 'Profile' }).click();
    await button(page, 'Unpublish').click();
    await button(page, 'Unpublish page').click();
    await expect(button(page, 'Publish')).toBeVisible();
    expect((await visitor.goto(path))?.status()).toBe(404);
    expect((await visitor.request.get(`${path}/photo`)).status()).toBe(404);
  } finally {
    await visitor.close();
  }
});

test('edit links and preview a theme on a narrow phone @phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const handle = await edit(page);
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  await fits();
  await page.getByRole('tab', { name: 'Links' }).click();
  for (const title of ['Hidden', 'Portfolio', 'Resources']) {
    await button(page, 'Add link').click();
    // Keep ordering assertions independent of asynchronous metadata previews.
    await page.getByRole('radio', { name: 'Classic' }).click();
    await page.getByLabel('Link title').fill(title);
    await page.getByLabel('Web address').fill('https://example.com');
    if (title === 'Portfolio') {
      const icon = page.getByLabel('Icon', { exact: true });
      await icon.click();
      const website = page.getByRole('menuitemradio', { name: 'Website' });
      await expect(website.locator('svg')).toBeVisible();
      await expect(
        page.getByRole('menuitemradio', { name: 'Résumé' }).locator('svg'),
      ).toBeVisible();
      await website.click();
      await expect(icon).toHaveText('Website');
      await expect(icon).toBeFocused();
      await icon.press('Enter');
      await expect(website).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Escape');
    }
    if (title === 'Hidden') await page.getByRole('switch', { name: 'Hide from page' }).click();
    await button(page, 'Save link').click();
  }
  await button(page, 'Move Resources up').click();
  await fits();
  await page.getByRole('tab', { name: 'Style' }).click();
  await page.getByRole('radio', { name: /studio/i }).click();
  await page.getByRole('switch', { name: 'Page animations' }).click();
  await page.getByRole('button', { name: /midnight/i }).click();
  await page.getByRole('button', { name: /^orbit$/i }).click();
  await fits();
  await button(page, 'Preview').click();
  const preview = page.locator('[data-theme="midnight"] article').first();
  const styled = page.locator(
    '[data-theme="midnight"][data-cover="orbit"][data-layout="studio"][data-motion="false"]',
  );
  await expect(styled).toBeVisible();
  await expect(styled.locator('[data-sky="moon"]')).toHaveCSS('animation-name', 'none');
  await expect(preview.getByText(`@${handle}`)).toBeVisible();
  await expect(preview.locator('a[rel~=ugc]')).toHaveText(['Resources', 'Portfolio']);
  await fits();
  await button(page, 'Publish').click();
  await button(page, 'Publish page').click();
  await expect(button(page, 'Unpublish')).toBeVisible();
  await fits();
  await page.goto(`/@${handle}`);
  await expect(styled).toBeVisible();
  await expect(styled.locator('[data-sky="moon"]')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('a[rel~=ugc]')).toHaveText(['Resources', 'Portfolio']);
  await fits();
  // Capture the Web Share payload without opening a system share sheet.
  await page.evaluate(() => {
    Object.defineProperties(navigator, {
      canShare: { value: ({ files }: ShareData) => files?.[0]?.type === 'image/png' },
      share: {
        value: async ({ files, url }: ShareData) => {
          document.documentElement.dataset.shared = files?.[0]?.name ?? url;
        },
      },
    });
  });
  await button(page, 'Share page').click();
  const shared = (value: string) =>
    expect(page.locator('html')).toHaveAttribute('data-shared', value);
  await button(page, 'Share link').click();
  await shared(page.url());
  await button(page, 'Share card').click();
  await shared(`${handle}-mentroo-card.png`);
  await page.getByRole('tab', { name: 'QR code' }).click();
  await button(page, 'Share QR code').click();
  await shared(`${handle}-mentroo.png`);
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await fits();
});

test('featured work is between pinned and ordinary links and adapts to the viewport', async ({
  page,
}) => {
  await signIn(page);
  const handle = `work${Date.now()}`;
  const boards = [];
  for (const title of ['First drawing', 'Second drawing']) {
    const { body } = await api<{ id: string }>(page, 'POST', '/boards', { title });
    boards.push({ kind: 'boards', id: body.id });
  }
  const { status } = await api(page, 'PUT', '/me/page', {
    publish: true,
    revision: 0,
    draft: {
      handle,
      name: 'Mira',
      title: '',
      bio: '',
      location: '',
      photo: null,
      theme: 'canvas',
      work: boards,
      socials: [],
      links: ['Read more', 'Book a call'].map((title, i) => ({
        title,
        url: 'https://example.com',
        icon: 'link',
        id: crypto.randomUUID(),
        hidden: false,
        pinned: i === 1,
      })),
    },
  });
  expect(status).toBe(200);
  await page.goto(`/@${handle}`);
  await expect(page.locator('[data-cover="valley"]')).toBeVisible();
  const cards = page.locator('article section a');
  await expect(page.getByRole('link', { name: 'Mentroo home' })).toHaveAttribute(
    'href',
    '/#my-page',
  );
  const content = page.locator('article a[rel~=ugc],article section a');
  await expect(content.first()).toHaveText('Book a call');
  await expect(content.nth(3)).toHaveText('Read more');
  const sameRow = () =>
    cards.evaluateAll(
      ([a, b]) => a?.getBoundingClientRect().top === b?.getBoundingClientRect().top,
    );
  await expect(cards).toHaveCount(2);
  await expect.poll(sameRow).toBe(true);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(sameRow).toBe(false);
});

test('the landing page introduces My Page and leads to the editor', async ({ page }) => {
  await page.goto('/');
  const intro = page.getByRole('region', { name: /Your work and links/ });
  await expect(intro).toBeVisible();
  await expect(intro.getByRole('link', { name: 'Create your page' })).toHaveAttribute(
    'href',
    '/dashboard/page',
  );
  await page.getByRole('link', { name: 'My Page', exact: true }).first().click();
  await expect(intro).toBeInViewport();
  await intro.getByRole('link', { name: 'Create your page' }).click();
  await expect(page.getByRole('link', { name: /Sign in to create your page/ })).toHaveAttribute(
    'href',
    '/login?next=%2Fdashboard%2Fpage',
  );
});

test('paste profiles, reorder, rename and publish cards on a phone @phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const handle = await edit(page);
  await page.getByRole('tab', { name: 'Links' }).click();
  for (const address of [
    'www.linkedin.com/in/lee',
    'https://dribbble.com/lee',
    'https://works.example/art?ref=track#more',
  ]) {
    await button(page, 'Add social').click();
    await page.getByLabel('Web address').fill(address);
    await button(page, 'Save profile').click();
  }
  await button(page, 'Move works.example').dragTo(button(page, 'Move Dribbble'));
  await expect(page.locator('[data-order]').nth(1)).toContainText('works.example');
  await button(page, 'Move Dribbble').press('ArrowUp');
  await page.getByRole('button', { name: /^Dribbble.*dribbble.com/ }).click();
  await page.getByLabel('Profile label').fill('My illustrations');
  await button(page, 'Save profile').click();
  await page.getByRole('switch', { name: 'Show profile cards' }).click();
  await button(page, 'Publish').click();
  await button(page, 'Publish page').click();
  await expect(button(page, 'Unpublish')).toBeVisible();
  await page.goto(`/@${handle}`);
  const profiles = page.getByRole('navigation', { name: 'Social profiles' });
  await expect(profiles.locator('strong')).toHaveText([
    'LinkedIn',
    'My illustrations',
    'works.example',
  ]);
  await expect(profiles.locator('small')).toHaveText([
    'linkedin.com/in/lee',
    'dribbble.com/lee',
    'works.example/art',
  ]);
  await expect(profiles.getByRole('link').last()).toHaveAttribute(
    'href',
    'https://works.example/art?ref=track#more',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

// A local production worker can still control the same origin after switching
// to next dev. Reproduce a pre-redesign stylesheet surviving a republish.
test('republished profile uses current card styles even with a stale stylesheet @webkit', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const handle = `style${Date.now()}`;
  const draft = {
    handle,
    name: 'Mira',
    title: 'Artist',
    bio: '',
    location: '',
    theme: 'canvas',
    photo: null,
    links: [],
    socials: [],
    work: [],
  };
  const save = (revision: number, changes: object) =>
    api(page, 'PUT', '/me/page', { draft: { ...draft, ...changes }, revision, publish: true });
  expect((await save(0, {})).status).toBe(200);
  const visitor = await browser.newPage({ viewport: { width: 1434, height: 816 } });
  try {
    await visitor.goto(`/@${handle}`);
    await expect(visitor.getByRole('heading', { name: 'Mira' })).toBeVisible();
    await visitor.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js?features=');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          }),
        );
      const styles = [...document.styleSheets].find((s) =>
        [...s.cssRules].some((r) => r.cssText.includes('--photo:')),
      );
      if (!styles?.href) throw new Error('Missing profile CSS');
      await fetch(styles.href);
      const name = (await caches.keys()).find((k) => k.startsWith('mentroo-static-'));
      if (!name) throw new Error('Worker did not open the static cache');
      const cache = await caches.open(name);
      await cache.put(
        styles.href,
        new Response('article {max-width:780px}', {
          headers: { 'Content-Type': 'text/css', 'Cache-Control': 'no-cache, must-revalidate' },
        }),
      );
    });
    expect(
      (
        await save(1, {
          cover: 'orbit',
          bio: 'a'.repeat(185),
          showSocialCards: true,
          socials: [
            { network: 'GitHub', url: 'https://github.com/mira' },
            { network: 'Instagram', url: 'https://instagram.com/mira' },
          ],
          links: [
            {
              id: crypto.randomUUID(),
              title: 'Portfolio',
              url: 'https://example.org',
              caption: 'Sketches',
              icon: 'resume',
              hidden: false,
              pinned: false,
            },
          ],
        })
      ).status,
    ).toBe(200);
    await visitor.reload();
    const profile = visitor.locator('[data-layout="classic"][data-motion="true"]');
    const moon = profile.locator('[data-sky="moon"]');
    await visitor.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(moon).not.toHaveCSS('animation-name', 'none');
    await visitor.emulateMedia({ reducedMotion: 'reduce' });
    await expect(moon).toHaveCSS('animation-name', 'none');
    await expect(profile.locator('h1 path')).toHaveCSS('animation-name', 'none');
    const cards = visitor.getByRole('navigation', { name: 'Social profiles' });
    await expect(cards).toHaveCSS('display', 'grid');
    await expect(cards.locator('a').first()).toHaveCSS('display', 'flex');
    await expect(visitor.getByText('Sketches', { exact: true })).toHaveCSS('display', 'block');
    const sameRow = () =>
      cards
        .locator('a')
        .evaluateAll(([a, b]) => a?.getBoundingClientRect().top === b?.getBoundingClientRect().top);
    for (const width of [1434, 375]) {
      await visitor.setViewportSize({ width, height: 816 });
      await expect.poll(sameRow).toBe(width === 1434);
      await expect(visitor.getByRole('link', { name: 'Mentroo home' })).toBeInViewport();
      await expect(button(visitor, 'Share page')).toBeInViewport();
      expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  } finally {
    await visitor.close();
    await api(page, 'DELETE', '/me/page/publication', { revision: 2 });
  }
});

test('customize a rich preview, switch styles and publish on a narrow phone @phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const handle = await edit(page);
  const calls: string[] = [];
  await page.route('**/v1/me/page/preview', async (route) => {
    const url = route.request().postDataJSON().url;
    calls.push(url);
    await route.fulfill({ json: { title: 'A sample title', description: 'A sample description' } });
  });
  await page.getByRole('tab', { name: 'Links' }).click();
  await button(page, 'Add link').click();
  await page.getByLabel('Web address').fill('https://example.org/portfolio');
  const style = (name: string) => page.getByRole('radio', { name, exact: true });
  await expect(style('Rich preview')).toBeChecked();
  await expect(page.getByLabel('Link title')).toHaveValue('A sample title');
  await expect(page.getByLabel('Description (optional)')).toHaveValue('A sample description');
  await page.getByLabel('Link title').fill('Portfolio');
  await page.getByLabel('Description (optional)').fill('Browse my sketches');
  await page.getByLabel('Preview image').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await expect(button(page, 'Remove image')).toBeEnabled();
  await style('Compact').click();
  await expect(page.locator('[data-example] img')).toHaveCount(0);
  await expect(page.getByLabel('Description (optional)')).toHaveCount(0);
  await style('Classic').click();
  await expect(page.getByLabel('Description (optional)')).toHaveValue('Browse my sketches');
  await style('Rich preview').click();
  await expect(page.locator('[data-example] img')).toHaveCount(1);
  await expect(button(page, 'Save link')).toBeInViewport();
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await button(page, 'Save link').click();
  await button(page, 'Publish').click();
  await button(page, 'Publish page').click();
  await expect(button(page, 'Unpublish')).toBeVisible();
  await page.goto(`/@${handle}`);
  const card = page.locator('article [data-display="rich"]');
  await expect(card).toContainText('example.org');
  await expect(card).toContainText('Browse my sketches');
  await expect(card).toHaveAttribute('href', 'https://example.org/portfolio');
  await expect
    .poll(() => card.locator('img').evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.goto('/dashboard/page');
  await page.getByRole('tab', { name: 'Links' }).click();
  await page.getByRole('button', { name: /^Portfolio.*example.org/ }).click();
  await button(page, 'Remove image').click();
  await expect(page.locator('[data-example] img')).toHaveCount(0);
  await button(page, 'Save link').click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  // An explicit choice before pasting skips the lookup and leaves the caption editable.
  await button(page, 'Add link').click();
  await style('Classic').click();
  await page.getByLabel('Web address').fill('https://example.org/skip');
  await page.getByLabel('Link title').fill('Manual link');
  await page.getByLabel('Description (optional)').fill('Custom caption');
  await expect(style('Classic')).toBeChecked();
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(
    'Icon, title and optional description.',
  );
  await button(page, 'Cancel').click();
  expect(calls).toEqual(['https://example.org/portfolio']);
});

test('private insights follow real link clicks and switch ranges locally @webkit', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const handle = `mira${Date.now()}`;
  const link = {
    title: 'My site',
    url: 'https://example.com/site',
    icon: 'website',
    id: crypto.randomUUID(),
    hidden: false,
    pinned: true,
  };
  const { status } = await api(page, 'PUT', '/me/page', {
    publish: true,
    revision: 0,
    draft: {
      handle,
      name: 'Mira',
      title: '',
      location: '',
      photo: null,
      theme: 'canvas',
      work: [],
      links: [link],
      socials: [{ network: 'GitHub', url: 'https://example.com/social' }],
      bio: 'About me',
      bioMarks: [{ from: 0, to: 8, href: 'https://example.com/bio' }],
    },
  });
  expect(status).toBe(200);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/dashboard/page');
  const insights = page.getByRole('tab', { name: 'Insights' });
  await insights.click();
  await expect(button(page, 'Page views, 0')).toBeVisible();
  await page.getByRole('tab', { name: 'Profile' }).click();
  const visitor = await browser.newPage();
  try {
    await visitor
      .context()
      .route('https://example.com/**', (route) => route.fulfill({ body: 'OK' }));
    const tracked = () =>
      visitor.waitForResponse(
        (r) =>
          r.url().endsWith(`/${handle}/events`) &&
          r.status() === 204 &&
          r.request().method() === 'POST',
      );
    const view = tracked();
    await visitor.goto(`/@${handle}`);
    await view;
    await expect(visitor.getByText('Insights')).toHaveCount(0);
    for (const name of ['My site', 'GitHub', 'About me']) {
      const event = tracked();
      const popup = visitor.waitForEvent('popup');
      await visitor.getByRole('link', { name }).click();
      await (await popup).close();
      await event;
    }
    await insights.click();
    await expect(button(page, 'Page views, 1')).toBeVisible();
    await button(page, 'Link clicks, 3').click();
    const chart = page.getByRole('slider', { name: 'Daily link clicks' });
    await expect(chart).toHaveAttribute('aria-valuetext', /3 link clicks/);
    await page.route('**/me/page/insights', (r) => r.abort());
    await button(page, '30 days').click();
    await expect(chart).toHaveAttribute('max', '29');
    await chart.press('ArrowLeft');
    await expect(chart).toHaveAttribute('aria-valuetext', /0 link clicks/);
    const items = page.getByRole('tabpanel').getByRole('listitem');
    await expect(items).toHaveCount(3);
    await expect(items.first()).toContainText('My site');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  } finally {
    await visitor.close();
  }
});

test('draft insights handle a failed request and preserve edits @phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const handle = await edit(page);
  await page.route('**/me/page/insights', (route) => route.abort());
  await page.getByRole('tab', { name: 'Insights' }).tap();
  await expect(button(page, 'Try again')).toBeVisible();
  await page.unroute('**/me/page/insights');
  await button(page, 'Try again').tap();
  await expect(page.getByText('Your insights start here')).toBeVisible();
  await button(page, 'Back to profile').tap();
  await expect(page.getByLabel('Username')).toHaveValue(handle);
});

test('live addresses, unpublished edits and owner actions follow the current site @webkit', async ({
  page,
  browser,
}) => {
  const handle = await edit(page);
  const { host, origin } = new URL(page.url());
  const create = 'Create your page on Mentroo';
  const updated = 'Your live page is up to date';
  const address = page.getByTitle('Open live page');
  await expect(page.getByText(`${host}/`, { exact: true })).toBeVisible();
  await button(page, 'Preview').click();
  await expect(page.getByText(create)).toHaveCount(0);
  await button(page, 'Publish').click();
  await expect(page.getByRole('dialog')).toContainText(`${host}/@${handle}`);
  await button(page, 'Publish page').click();
  await expect(page.getByText(updated)).toBeVisible();
  await button(page, 'Edit').click();
  await expect(button(page, 'Publish changes')).toBeDisabled();
  await page.getByLabel('Username').fill(`${handle}x`);
  await expect(page.getByText('Unpublished changes')).toBeVisible();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await expect(page.getByText('Saved privately').locator('svg')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Unpublished changes')).toBeVisible();
  await expect(address).toHaveText(`${host}/@${handle}`);
  await expect(address).toHaveAttribute('href', `/@${handle}`);
  await button(page, 'Share page').click();
  await expect(page.getByLabel('Public page link')).toHaveValue(`${origin}/@${handle}`);
  await page.keyboard.press('Escape');
  const owner = await page.context().newPage();
  await owner.goto(`/@${handle}`);
  await expect(owner.getByRole('link', { name: 'Edit my page' })).toHaveAttribute(
    'href',
    '/dashboard/page',
  );
  await expect(owner.getByText(create)).toHaveCount(0);
  await owner.close();
  const visitor = await browser.newPage();
  try {
    await visitor.goto(`/@${handle}`);
    await expect(visitor.getByRole('link', { name: create })).toBeVisible();
    await signIn(visitor);
    await visitor.goto(`/@${handle}`);
    await expect(visitor.getByRole('link', { name: create })).toBeVisible();
  } finally {
    await visitor.close();
  }
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByLabel('Username').fill(handle);
  await expect(page.getByText(updated)).toBeVisible();
  await page.getByLabel('Display name').fill('New name');
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await expect(address).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await button(page, 'Publish changes').click();
  await button(page, 'Publish page').click();
  await expect(page.getByText(updated)).toBeVisible();
});
