import { ImageResponse } from 'next/og';
import { markSvg } from '@/components/logo';

/** PNG app icons at the sizes installable web apps need (see manifest.ts). */
const SIZES = new Set([192, 512]);

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Number((await params).size);
  if (!SIZES.has(size)) return new Response('Not found', { status: 404 });
  return new ImageResponse(markSvg(size, { bleed: true }), {
    width: size,
    height: size,
    headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
}
