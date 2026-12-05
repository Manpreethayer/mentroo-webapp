'use client';

import { ArchiveRestore, DownloadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Export: everything on this device as one zip (a backup, or to move to another browser).
 * Import: bring one back; boards and books already here are merged, not replaced.
 */
export function BackupButtons({ empty }: { empty: boolean }) {
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    setBusy('export');
    const id = toast.loading('Preparing your backup…');
    try {
      const { exportDevice } = await import('@/lib/local/backup');
      const { zip, boards, books } = await exportDevice((f) =>
        toast.loading(`Preparing your backup… ${Math.round(f * 100)}%`, { id }),
      );
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zip);
      a.download = `Mentroo backup ${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      toast.success(`Backup saved: ${plural(boards, 'board')} and ${plural(books, 'book')}`, {
        id,
        description: 'Keep it somewhere safe. Import it here or in another browser.',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The backup could not be made.', { id });
    } finally {
      setBusy(null);
    }
  };

  const doImport = async (file: File | undefined) => {
    if (!file) return;
    setBusy('import');
    const id = toast.loading('Importing…');
    try {
      const { importBackup } = await import('@/lib/local/backup');
      const r = await importBackup(file);
      const added = r.added.boards + r.added.books;
      const merged = r.merged.boards + r.merged.books;
      toast.success(
        added || merged
          ? capitalize(
              [
                added &&
                  `Added ${[r.added.boards && plural(r.added.boards, 'board'), r.added.books && plural(r.added.books, 'book')].filter(Boolean).join(' and ')}`,
                merged &&
                  `updated ${[r.merged.boards && plural(r.merged.boards, 'board'), r.merged.books && plural(r.merged.books, 'book')].filter(Boolean).join(' and ')} already here`,
              ]
                .filter(Boolean)
                .join(', '),
            )
          : 'Nothing to import in that backup',
        { id },
      );
    } catch (err) {
      const quota = (err as Error).name === 'QuotaExceededError';
      toast.error(
        quota
          ? 'This browser is out of space. Delete something, or sign in to keep books in your account.'
          : err instanceof Error
            ? err.message
            : 'That backup could not be imported.',
        { id },
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          void doImport(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" onClick={() => input.current?.click()} disabled={busy !== null}>
            <ArchiveRestore /> <span className="hidden sm:inline">Import</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Bring back a backup (merges with what’s here)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" onClick={doExport} disabled={busy !== null || empty}>
            <DownloadCloud /> <span className="hidden sm:inline">Export</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Download everything here as a backup</TooltipContent>
      </Tooltip>
    </>
  );
}
