'use client';

import { Copy, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CardProfile } from '@/components/sharing/qr-art';
import { QrPanel } from '@/components/sharing/qr-panel';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

type ShareSource = { handle: string } & (
  | { profile: CardProfile; loadProfile?: never }
  | { profile?: never; loadProfile: (handle: string, signal: AbortSignal) => Promise<CardProfile> }
);

function ProfileImages({ url, handle, profile, loadProfile }: ShareSource & { url: string }) {
  // The editor may contain unpublished changes. Only load the live page here.
  const [published, setPublished] = useState<CardProfile | null>();
  useEffect(() => {
    if (!loadProfile) return;
    const controller = new AbortController();
    loadProfile(handle, AbortSignal.any([controller.signal, AbortSignal.timeout(9000)])).then(
      (result) => {
        if (!controller.signal.aborted) setPublished(result);
      },
      () => {
        if (!controller.signal.aborted) setPublished(null);
      },
    );
    return () => controller.abort();
  }, [handle, loadProfile]);
  const card = profile ?? published;
  return <QrPanel url={url} card={card} />;
}

export function PageShare(props: ShareSource & { compact?: boolean }) {
  const { handle, profile, compact } = props;
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const url = open ? new URL(`/@${handle}`, location.origin).href : '';
  return (
    <>
      <Button
        variant="outline"
        size={compact ? 'icon-lg' : 'default'}
        className={
          compact
            ? 'size-11 rounded-full border-white/70 bg-white/85 text-slate-900 shadow-[0_3px_12px_#12213222] backdrop-blur-md hover:bg-white hover:text-slate-950 focus-visible:ring-slate-900 motion-reduce:transition-none'
            : 'h-11 min-w-11'
        }
        title="Share page"
        aria-label="Share page"
        onClick={() => setOpen(true)}
      >
        <Share2 className={compact ? 'size-[18px]' : undefined} />
        {!compact && <span className="max-[410px]:sr-only">Share</span>}
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent
            className="max-h-[94dvh] gap-4 overflow-y-auto sm:max-w-[400px]"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              title.current?.focus();
            }}
          >
            <DialogTitle ref={title} tabIndex={-1} className="outline-none">
              Share page
            </DialogTitle>
            <DialogDescription className="sr-only">
              Share your published page by link, personalized card or QR code.
            </DialogDescription>
            <div className="flex min-w-0 gap-2">
              <Input
                className="h-11 min-w-0 flex-1"
                aria-label="Public page link"
                value={url}
                readOnly
                onFocus={(e) => e.target.select()}
              />
              <Button
                variant="outline"
                className="h-11"
                aria-label="Copy link"
                title="Copy link"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    toast.success('Page link copied');
                  } catch {
                    toast.error('Select and copy your link above.');
                  }
                }}
              >
                <Copy />
                <span className="max-[360px]:sr-only">Copy</span>
              </Button>
              {typeof navigator.share === 'function' && (
                <Button
                  variant="outline"
                  size="icon-lg"
                  className="size-11"
                  aria-label="Share link"
                  title="Share link"
                  onClick={async () => {
                    try {
                      await navigator.share({
                        url,
                        title: profile?.name || `@${handle} on Mentroo`,
                      });
                    } catch (e) {
                      if (!(e instanceof Error && e.name === 'AbortError'))
                        toast.error('Could not share. Try copying the link.');
                    }
                  }}
                >
                  <Share2 />
                </Button>
              )}
            </div>
            <ProfileImages key={url} {...props} url={url} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
