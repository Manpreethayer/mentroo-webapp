import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { metadata, optimizeThumbnail, previewTarget, publicAddress } from '../src/link-preview';

describe('portfolio link previews', () => {
  const base = new URL('https://example.com/notes/one');
  it('prefers social metadata and resolves relative thumbnails against the final URL', () => {
    expect(
      metadata(
        `<head><title>Fallback</title>
      <meta name="twitter:title" content="Other">
      <meta content="Design &amp;     drawing" property="og:title">
      <meta property="og:image" content="../cover.jpg">
      <meta property="og:image" content="/ignored.jpg">
      <meta name="description" content="${'a'.repeat(135)}">
      </head>`,
        base,
      ),
    ).toEqual({
      title: 'Design & drawing',
      description: 'a'.repeat(120),
      image: new URL('https://example.com/cover.jpg'),
    });
  });
  it('uses the HTML title, ignores body markup and handles malformed images', () => {
    const result = metadata(
      '<title>New &amp; old</title><meta name="twitter:image" content="https://["><body><meta property="og:title" content="Ignored">',
      base,
    );
    expect(result.title).toBe('New & old');
    expect(result.image).toBeNull();
  });
  it('only fetches public web destinations', () => {
    expect(previewTarget(base)).toBe(true);
    for (const url of [
      'http://localhost',
      'https://private.internal',
      'http://127.0.0.1',
      'https://[::1]/',
      'https://example.com:8443',
      'file:///example',
    ])
      expect(previewTarget(new URL(url))).toBe(false);
    for (const ip of [
      '0.0.0.0',
      '192.168.1.5',
      '10.0.0.1',
      '169.254.169.254',
      '127.0.0.1',
      '100.64.0.1',
      '::1',
    ])
      expect(publicAddress(ip)).toBe(false);
    expect(publicAddress('93.184.216.34')).toBe(true);
  });
  it('downsizes raster images, strips metadata, and rejects non-images', async () => {
    const png = await sharp({
      create: { width: 1920, height: 1080, channels: 3, background: '#332255' },
    })
      .withMetadata()
      .png()
      .toBuffer();
    const result = await sharp(await optimizeThumbnail(png)).metadata();
    expect(result).toMatchObject({ width: 960, height: 540, format: 'webp' });
    expect(result.exif).toBeUndefined();
    await expect(optimizeThumbnail(Buffer.from('<svg />'))).rejects.toThrow();
  });
});
