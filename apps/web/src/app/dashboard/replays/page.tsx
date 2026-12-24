import { FEATURES } from '@mentroo/shared/constants';
import { notFound } from 'next/navigation';
import { ReplayList } from '@/components/app/replay-list';

export default function ReplaysPage() {
  if (!FEATURES.recordings) notFound();
  return <ReplayList />;
}
