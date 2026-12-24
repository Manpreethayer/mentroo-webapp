'use client';

import { ContactRound, Download, FolderOpen, PenLine, QrCode, Share2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { markSvg } from '@/components/logo';
import { Cover } from '@/components/portfolio/cover';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cardDetails, qrFile, type ShareCard } from './qr-art';

export default function ShareImages({
  url,
  card,
}: {
  url: string;
  card: ShareCard | null | undefined;
}) {
  const details = useMemo(() => card && cardDetails(card), [card]);
  const kind = details?.kind ?? 'profile';
  // Invite URLs contain secrets. Use only the resource type in file names.
  const stem = kind === 'profile' ? `${new URL(url).pathname.slice(2)}-mentroo` : `mentroo-${kind}`;
  const Icon = kind === 'board' ? PenLine : kind === 'collection' ? FolderOpen : ContactRound;
  return (
    <Tabs defaultValue="card" className="min-w-0 gap-3">
      <TabsList aria-label="Share format" className="w-full group-data-horizontal/tabs:h-12">
        <TabsTrigger value="card">
          <Icon /> {details?.label ?? 'Profile'} card
        </TabsTrigger>
        <TabsTrigger value="qr">
          <QrCode /> QR code
        </TabsTrigger>
      </TabsList>
      <TabsContent value="card" className="grid">
        {details ? (
          <Artwork url={url} filename={`${stem}-card.png`} details={details} />
        ) : card === null ? (
          <p role="alert" className="m-auto p-5 text-center">
            Couldn’t load the published profile. You can still use the QR code or copy the link.
          </p>
        ) : (
          <Spinner className="m-auto" />
        )}
      </TabsContent>
      <TabsContent value="qr">
        <Artwork url={url} filename={`${stem}.png`} />
      </TabsContent>
    </Tabs>
  );
}

function Artwork({
  url,
  filename,
  details,
}: {
  url: string;
  filename: string;
  details?: ReturnType<typeof cardDetails>;
}) {
  const Badge = details?.kind === 'board' ? PenLine : FolderOpen;
  const source = useRef<HTMLDivElement>(null);
  const [asset, setAsset] = useState<{ src: string; file: File } | null>();
  useEffect(() => {
    if (!source.current) return;
    let active = true;
    let src: string | undefined;
    qrFile(source.current, url, filename, details).then(
      (file) => {
        if (!active) return;
        src = URL.createObjectURL(file);
        setAsset({ file, src });
      },
      () => {
        if (active) setAsset(null);
      },
    );
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [url, filename, details]);
  const label = details ? 'card' : 'QR code';
  const files = asset ? [asset.file] : [];
  const canShare =
    asset && typeof navigator.share === 'function' && navigator.canShare?.({ files });
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div hidden ref={source}>
        <QRCodeSVG value={url} level="H" marginSize={4} fgColor="#102d29" />
        {markSvg(192)}
        {details && <Cover theme={details.theme} design={details.cover} />}
        {details && details.kind !== 'profile' && <Badge color="#143735" strokeWidth={1.8} />}
      </div>
      <div className="grid h-(--preview) place-items-center rounded-2xl bg-muted p-3">
        {asset ? (
          // biome-ignore lint/performance/noImgElement: local PNG is also the download and native share payload
          <img
            alt={details ? `${details.label} card for ${details.name}` : 'Mentroo QR code'}
            src={asset.src}
            className="max-h-[calc(var(--preview)-1.5rem)] max-w-full rounded-xl shadow-md"
          />
        ) : asset === null ? (
          <p role="alert" className="text-center">
            Couldn’t create the {label}. Try reopening the dialog.
          </p>
        ) : (
          <Spinner />
        )}
      </div>
      <div className="flex gap-2">
        <Button
          disabled={!asset}
          variant={canShare ? 'outline' : 'default'}
          className="h-11 flex-1"
          aria-label={`Download ${label}`}
          onClick={() => {
            if (!asset) return;
            const a = document.createElement('a');
            a.href = asset.src;
            a.download = asset.file.name;
            a.click();
          }}
        >
          <Download data-icon="inline-start" /> {canShare ? 'Download' : `Download ${label}`}
        </Button>
        {canShare && (
          <Button
            className="h-11 flex-1"
            onClick={async () => {
              try {
                await navigator.share({ files });
              } catch (e) {
                if (!(e instanceof Error && e.name === 'AbortError'))
                  toast.error('Could not share. Download the image instead.');
              }
            }}
          >
            <Share2 data-icon="inline-start" /> Share {label}
          </Button>
        )}
      </div>
    </div>
  );
}
