import { FEATURES } from '@mentroo/shared/constants';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AudiencePage } from '@/components/landing/audience-page';
import { AUDIENCES, audience } from '@/lib/audiences';

export const dynamicParams = false;

export function generateStaticParams() {
  if (!FEATURES.audiencePages) return [];
  return AUDIENCES.map((a) => ({ audience: a.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ audience: string }>;
}): Promise<Metadata> {
  const a = audience((await params).audience);
  if (!FEATURES.audiencePages || !a) return {};
  return {
    title: a.metaTitle,
    description: a.metaDescription,
    alternates: { canonical: `/for/${a.slug}` },
    openGraph: { title: `${a.metaTitle} · Mentroo`, description: a.metaDescription },
  };
}

export default async function Page({ params }: { params: Promise<{ audience: string }> }) {
  const { audience: slug } = await params;
  if (!FEATURES.audiencePages || !audience(slug)) notFound();
  return <AudiencePage slug={slug} />;
}
