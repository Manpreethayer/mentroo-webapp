'use client';

import type { Me } from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import { ArchiveRestore, DownloadCloud, Monitor, Moon, Sun, Trash2 } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import { useBackup } from '@/components/local/backup';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { DeleteAccountDialog } from './delete-account-dialog';

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

/** Keep destructive actions away from the menu used to switch accounts. */
export function AccountSettings({
  account,
  open,
  onOpenChange,
}: {
  account: Me | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { theme, setTheme } = useTheme();
  const backup = useBackup();
  const [deleting, setDeleting] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto rounded-2xl p-4 sm:max-w-md sm:gap-5 sm:p-6">
        <DialogHeader className="min-w-0 pr-7">
          <DialogTitle className="font-heading text-2xl tracking-tight">
            {account ? 'Account settings' : 'Settings'}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {account ? account.email || account.displayName : 'Preferences for this browser.'}
          </DialogDescription>
        </DialogHeader>
        <fieldset className="min-w-0">
          <legend className="mb-2 font-medium">Theme</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl border bg-muted/60 p-1">
            {THEMES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
                className={cn(
                  'flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg py-1.5 text-xs transition-colors sm:flex-row sm:gap-2 sm:text-sm',
                  theme === value
                    ? 'bg-card font-medium shadow-sm ring-1 ring-border [&_svg]:text-brand'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </button>
            ))}
          </div>
        </fieldset>
        <section className="grid min-w-0 gap-1.5 border-t pt-4">
          <h3 className="font-medium">Device backup</h3>
          <p className="text-muted-foreground text-sm">
            {FEATURES.books
              ? 'Back up local boards and PDFs.'
              : 'Back up boards saved in this browser.'}{' '}
            Restore keeps existing work.
          </p>
          {backup.input}
          <div className="mt-2 grid gap-2 min-[455px]:grid-cols-2">
            <Button
              variant="outline"
              className="h-11"
              disabled={!!backup.busy}
              onClick={() => void backup.backUp()}
            >
              <DownloadCloud /> {backup.busy === 'export' ? 'Preparing…' : 'Back up this device'}
            </Button>
            <Button
              variant="outline"
              className="h-11"
              disabled={!!backup.busy}
              onClick={backup.restore}
            >
              <ArchiveRestore /> {backup.busy === 'import' ? 'Restoring…' : 'Restore a backup'}
            </Button>
          </div>
        </section>
        {account && (
          <section className="min-w-0 border-t pt-4">
            <h3 className="font-medium">Account deletion</h3>
            <p className="mt-1.5 text-muted-foreground text-sm">
              Permanently removes your account, cloud boards, collections and page.{' '}
              <a
                href="/delete-account"
                target="_blank"
                rel="noopener noreferrer"
                className="text-foreground underline underline-offset-2"
              >
                What happens to my data?
              </a>
            </p>
            <Button variant="destructive" className="mt-3 h-10" onClick={() => setDeleting(true)}>
              <Trash2 /> Delete account
            </Button>
            <DeleteAccountDialog userId={account.id} open={deleting} onOpenChange={setDeleting} />
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
