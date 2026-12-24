'use client';

import { QrCode } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { InviteCard, ShareCard } from './qr-art';

const ShareImages = dynamic(() => import('./share-images'), {
  ssr: false,
  loading: () => <Spinner className="m-auto" />,
});

export function QrPanel({ url, card }: { url: string; card: ShareCard | null | undefined }) {
  return (
    <div className="grid min-h-[calc(var(--preview)+7.25rem)] min-w-0 [--preview:clamp(210px,48dvh,390px)]">
      <ShareImages key={url} url={url} card={card} />
    </div>
  );
}

type Invite = InviteCard & { url: string };

export function InviteQrButton(props: Invite) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11">
          <QrCode /> QR card
        </Button>
      </DialogTrigger>
      <InviteQrContent {...props} />
    </Dialog>
  );
}

export function InviteQrContent({ kind, title, url }: Invite) {
  const card = useMemo(() => ({ kind, title }), [kind, title]);
  return (
    <DialogContent className="max-h-[94dvh] gap-4 overflow-y-auto sm:max-w-[400px]">
      <DialogHeader className="pr-6">
        <DialogTitle>{kind === 'board' ? 'Board invite' : 'Collection invite'}</DialogTitle>
        <DialogDescription>
          {kind === 'board'
            ? 'Anyone who scans can join this board using your invite link.'
            : 'Anyone who scans gets the same access as the link, including future boards.'}
        </DialogDescription>
      </DialogHeader>
      <QrPanel url={url} card={card} />
    </DialogContent>
  );
}
