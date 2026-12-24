import { PageHandle, type PublicPage } from '@mentroo/shared';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { env } from '@/lib/env';

export type ProfileParams = { params: Promise<{ handle: string }> };
export function username(segment: string) {
  // App Router can pass an encoded @ to the page and a decoded one to metadata.
  segment = segment.replace(/^%40/, '@');
  const raw = segment.slice(1);
  if (!segment.startsWith('@') || raw !== raw.trim()) notFound();
  const handle = PageHandle.safeParse(raw);
  if (!handle.success) notFound();
  return handle.data;
}
export const loadProfile = (segment: string) => fetchProfile(username(segment));
const fetchProfile = cache(async (handle: string): Promise<PublicPage> => {
  const res = await fetch(`${env.apiUrl}/v1/pages/${handle}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 400 || res.status === 404) notFound();
  if (!res.ok) throw new Error('Could not load page');
  return res.json();
});
