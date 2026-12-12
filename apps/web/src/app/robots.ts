import type { MetadataRoute } from 'next';

const BASE = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3100';

/** Search engines get the public pages; boards, PDFs and the app are private. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/b/', '/read/', '/dashboard', '/local', '/login'],
    },
    sitemap: `${BASE}/sitemap.xml`,
  };
}
