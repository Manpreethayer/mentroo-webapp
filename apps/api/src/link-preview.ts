import { lookup } from 'node:dns';
import { get as httpGet, type IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';
import { isIP } from 'node:net';
import { PAGE_LIMITS, truncateText } from '@mentroo/shared/constants';
import { Parser } from 'htmlparser2';
import ipaddr from 'ipaddr.js';
import sharp from 'sharp';

// Resolve inside the socket's lookup, including redirects and image requests.
// Use the original hostname for TLS, with only a public IPv4 address for the connection.
export function previewTarget(url: URL) {
  return (
    ['https:', 'http:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.port &&
    !isIP(url.hostname) &&
    !url.hostname.includes(':') &&
    url.hostname.includes('.') &&
    !/\.(local|localhost|internal|home|test|invalid|onion)\.?$/i.test(url.hostname)
  );
}

export function publicAddress(ip: string) {
  return isIP(ip) === 4 && ipaddr.parse(ip).range() === 'unicast' && ip !== '168.63.129.16';
}

async function download(
  url: URL,
  kind: 'html' | 'image',
  signal: AbortSignal,
  hops = 0,
): Promise<{ url: URL; bytes: Buffer }> {
  if (!previewTarget(url) || hops > 3) throw new Error('Unavailable address');
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(
      url,
      {
        signal,
        agent: false,
        family: 4,
        headers: {
          accept:
            kind === 'html'
              ? 'text/html, application/xhtml+xml'
              : 'image/jpeg, image/png, image/webp, image/gif',
          'accept-encoding': 'identity',
          'user-agent': 'Mentroo-LinkPreview/1.0',
        },
        lookup(host, _options, done) {
          lookup(host, { family: 4 }, (error, ip) => {
            if (error || !publicAddress(ip))
              return done(error ?? new Error('Non-public address'), '', 4);
            done(null, ip, 4);
          });
        },
      },
      resolve,
    ).on('error', reject);
  });
  try {
    const status = response.statusCode ?? 0;
    const { location } = response.headers;
    if (location && [301, 302, 303, 307, 308].includes(status)) {
      const next = new URL(location, url);
      if (url.protocol === 'https:' && next.protocol !== 'https:')
        throw new Error('Insecure redirect');
      return download(next, kind, signal, hops + 1);
    }
    const type = response.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
    if (
      status !== 200 ||
      (kind === 'html'
        ? type !== 'text/html' && type !== 'application/xhtml+xml'
        : !type?.startsWith('image/'))
    ) {
      throw new Error('Unsupported response');
    }
    const limit = kind === 'html' ? 256 * 1024 : 4 * 1024 * 1024;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      const data = Buffer.from(chunk);
      chunks.push(data.subarray(0, limit - size));
      size += data.length;
      if (kind === 'html' && (size >= limit || data.includes('</head>'))) break;
      if (size > limit) throw new Error('Image too large');
    }
    return { url, bytes: Buffer.concat(chunks) };
  } finally {
    response.destroy();
  }
}

export function metadata(html: string, url: URL) {
  const tags = new Map<string, string>();
  let inTitle = false;
  let title = '';
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'body') parser.pause();
      if (name === 'title') inTitle = true;
      if (name !== 'meta' || !attrs.content) return;
      const key = (attrs.property ?? attrs.name)?.trim().toLowerCase();
      if (key && !tags.has(key) && attrs.content.trim()) tags.set(key, attrs.content.trim());
    },
    onclosetag(name) {
      if (name === 'title') inTitle = false;
      if (name === 'head') parser.pause();
    },
    ontext(text) {
      if (inTitle) title += text;
    },
  });
  parser.end(html);
  const clean = (value: string | undefined, length: number) =>
    (value && truncateText(value.replace(/\s+/g, ' ').trim(), length)) || undefined;
  const image =
    tags.get('og:image:secure_url') ??
    tags.get('og:image') ??
    tags.get('og:image:url') ??
    tags.get('twitter:image') ??
    tags.get('twitter:image:src');
  return {
    title: clean(tags.get('og:title') ?? tags.get('twitter:title') ?? title, PAGE_LIMITS.linkTitle),
    description: clean(
      tags.get('og:description') ?? tags.get('twitter:description') ?? tags.get('description'),
      PAGE_LIMITS.caption,
    ),
    image: image && image.length <= PAGE_LIMITS.url ? URL.parse(image, url.href) : null,
  };
}

export async function optimizeThumbnail(bytes: Buffer) {
  // Only raster formats. Decode one frame, remove embedded metadata and bound both input and output.
  if (
    !(
      bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
      bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      bytes.toString('ascii', 0, 4) === 'GIF8' ||
      (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    )
  ) {
    throw new Error('Unsupported image');
  }
  return sharp(bytes, { limitInputPixels: 32_000_000 })
    .autoOrient()
    .resize({ width: 960, height: 640, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78, effort: 3 })
    .timeout({ seconds: 3 })
    .toBuffer();
}

export async function fetchLinkPreview(address: string) {
  const signal = AbortSignal.timeout(5500);
  const html = await download(new URL(address), 'html', signal);
  const { title, description, image } = metadata(html.bytes.toString('utf8'), html.url);
  const thumbnail = image
    ? await download(image, 'image', signal)
        .then(({ bytes }) => optimizeThumbnail(bytes))
        .catch(() => undefined)
    : undefined;
  return { title, description, thumbnail };
}
