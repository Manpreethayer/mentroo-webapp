import type { Metadata } from 'next';
import { Profile } from '@/components/portfolio/profile';
import { PublicActivity } from '@/components/portfolio/public-activity';
import { PageShare } from '@/components/portfolio/share';
import { loadProfile, type ProfileParams } from './load';

export async function generateMetadata({ params }: ProfileParams): Promise<Metadata> {
  const p = await loadProfile((await params).handle);
  const url = `/@${p.handle}`;
  const title = [p.name, p.title].filter(Boolean).join(' · ');
  const description = p.bio.trim() || `Explore ${p.name}’s links and work on Mentroo.`;
  const images = [{ url: `${url}/card?v=${p.version}`, width: 1200, height: 630, alt: title }];
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'profile', username: p.handle, title, description, url, images },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}
export default async function Page({ params }: ProfileParams) {
  const p = await loadProfile((await params).handle);
  return (
    <main>
      <PublicActivity handle={p.handle} version={p.version} />
      <Profile
        page={p}
        tools={
          <PageShare
            compact
            handle={p.handle}
            profile={{
              name: p.name,
              title: p.title,
              photo: p.photo,
              theme: p.theme,
              cover: p.cover,
            }}
          />
        }
      />
    </main>
  );
}
