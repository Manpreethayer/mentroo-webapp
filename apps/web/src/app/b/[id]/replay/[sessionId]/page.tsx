'use client';

import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { Spinner } from '@/components/ui/spinner';

const ReplayPlayer = dynamic(
  () => import('@/components/replay/replay-player').then((m) => m.ReplayPlayer),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    ),
  },
);

export default function ReplayPage() {
  const { id, sessionId } = useParams<{ id: string; sessionId: string }>();
  return <ReplayPlayer boardId={id} sessionId={sessionId} />;
}
