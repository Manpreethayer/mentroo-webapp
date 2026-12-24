import { env } from '@/lib/env';
import { type ProfileParams, username } from '../load';

export async function GET(_: Request, { params }: ProfileParams) {
  const res = await fetch(`${env.apiUrl}/v1/pages/${username((await params).handle)}/photo`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  return new Response(res.ok ? res.body : null, {
    status: res.status,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
