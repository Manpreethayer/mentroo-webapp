import { notFound } from 'next/navigation';
import { Showcase } from '@/components/portfolio/showcase';
import { loadProfile } from '../../load';

export default async function WorkPage({
  params,
}: {
  params: Promise<{ handle: string; id: string }>;
}) {
  const { handle, id } = await params;
  const p = await loadProfile(handle);
  const work = p.work.find((w) => w.id === id);
  if (!work) notFound();
  return <Showcase key={work.id} work={work} handle={p.handle} name={p.name} />;
}
