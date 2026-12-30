import { FEATURES } from '@mentroo/shared/constants';
import type { MetadataRoute } from 'next';
import { AUDIENCES } from '@/lib/audiences';

const BASE = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3100';

/** The public pages: the home page, the use-case pages and the legal pages. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE}/`, changeFrequency: 'weekly', priority: 1 },
    ...(FEATURES.audiencePages ? AUDIENCES : []).map((a) => ({
      url: `${BASE}/for/${a.slug}`,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    { url: `${BASE}/privacy`, changeFrequency: 'yearly', priority: 0.3 },
    ...['acceptable-use', 'security', 'report-abuse', 'subprocessors', 'delete-account'].map(
      (slug) => ({
        url: `${BASE}/${slug}`,
        changeFrequency: 'monthly' as const,
        priority: 0.2,
      }),
    ),
    { url: `${BASE}/terms`, changeFrequency: 'yearly', priority: 0.3 },
  ];
}
