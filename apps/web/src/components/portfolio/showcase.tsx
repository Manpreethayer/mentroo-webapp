'use client';

import type { WorkCard } from '@mentroo/shared';
import { LIMITS, truncateText } from '@mentroo/shared/constants';
import { ArrowLeft, CopyPlus } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { collectionPath } from '@/lib/collections';
import { supabase } from '@/lib/supabase';

const Canvas = dynamic(() => import('./viewer').then((m) => m.Viewer), {
  ssr: false,
  loading: () => <Spinner className="m-auto" />,
});

export function Showcase({ handle, name, work }: { handle: string; name: string; work: WorkCard }) {
  const [items, setItems] = useState<{ id: string; title: string }[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(work.kind === 'boards' ? work.id : '');
  useEffect(() => {
    if (work.kind === 'boards') return;
    let active = true;
    void api.pageWork(handle, work.id).then(
      (rows) => {
        if (active) {
          setItems(rows);
          setSelected(rows[0]?.id ?? '');
        }
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [handle, work.id, work.kind]);
  async function clone() {
    setBusy(true);
    try {
      const user = (await supabase().auth.getSession()).data.session?.user;
      if (!user || user.is_anonymous) {
        location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
        return;
      }
      const copy = await api.cloneWork(
        handle,
        work.kind,
        work.id,
        truncateText(`Copy of ${work.title}`, LIMITS.boardTitle),
      );
      location.assign(work.kind === 'boards' ? `/b/${copy.id}` : collectionPath(copy.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not clone work.');
      setBusy(false);
    }
  }
  return (
    <main className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-3">
        <a className="inline-flex min-h-11 min-w-0 flex-1 items-center gap-2" href={`/@${handle}`}>
          <ArrowLeft className="size-4 shrink-0" />
          <span className="truncate">{name}</span>
        </a>
        {work.allowCloning && (
          <Button disabled={busy} className="h-11" onClick={clone}>
            {busy ? <Spinner /> : <CopyPlus />}Clone{' '}
            {work.kind === 'boards' ? 'board' : 'collection'}
          </Button>
        )}
        <div className="flex w-full flex-wrap items-center gap-3">
          <h1 className="truncate font-heading text-xl">{work.title}</h1>
          {items.length > 1 && (
            <NativeSelect
              aria-label="Choose board"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
            </NativeSelect>
          )}
          <span className="ml-auto text-muted-foreground text-sm">View only</span>
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1">
        {error ? (
          <p role="alert" className="m-auto">
            This work is unavailable.
          </p>
        ) : selected ? (
          <Canvas key={selected} board={selected} work={work.id} handle={handle} />
        ) : (
          <Spinner className="m-auto" />
        )}
      </div>
    </main>
  );
}
