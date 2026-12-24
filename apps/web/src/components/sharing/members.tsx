'use client';

import type { CollectionSharing, Permission } from '@mentroo/shared';
import { LIMITS } from '@mentroo/shared/constants';
import { Check, ChevronDown, Globe, Link2, LockKeyhole, Settings2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAccount } from '@/components/local/account';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { LimitedInput } from '@/components/ui/limited-input';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { collectionPath } from '@/lib/collections';
import { usePages } from '@/lib/use-pages';
import { type AccessAction, ConfirmAccess, type Target } from './access';
import { InviteQrButton } from './qr-panel';

function Role({
  value,
  label,
  disabled,
  change,
  remove,
}: {
  value: Permission;
  label: string;
  disabled: boolean;
  change: (p: Permission) => void;
  remove?: () => void;
}) {
  return (
    <NativeSelect
      className="min-w-26 shrink-0"
      aria-label={label}
      disabled={disabled}
      value={value}
      onChange={(e) =>
        e.target.value === 'remove' ? remove?.() : change(e.target.value as Permission)
      }
    >
      <option value="viewer">Viewer</option>
      <option value="editor">Editor</option>
      {remove && <option value="remove">Remove</option>}
    </NativeSelect>
  );
}

export default function MembersDialog({ target, close }: { target: Target; close: () => void }) {
  const account = useAccount();
  const [email, setEmail] = useState('');
  const [permission, setPermission] = useState<Permission>('viewer');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const [copied, setCopied] = useState('');
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [action, setAction] = useState<AccessAction | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const { kind, item } = target;
  const folder = target.kind === 'board' ? target.item.collection : null;
  const sharing = item.sharing ?? 'private';
  const next = kind === 'board' ? `/b/${item.id}` : collectionPath(item.id);
  const login = `/login?next=${encodeURIComponent(next)}`;
  const general = sharing !== 'private';
  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 220);
    return () => clearTimeout(t);
  }, [input]);
  const fetchPage = useCallback(
    (cursor?: string) => api.members(kind, item.id, q, cursor),
    [kind, item.id, q],
  );
  const list = usePages(fetchPage);
  const { reload } = list;
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [reload]);
  async function update(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setSent(null);
    setManual('');
    setCopied('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update sharing. Try again.');
    } finally {
      setBusy(false);
    }
  }
  function settings(patch: { sharing: CollectionSharing } | { allowCloning: boolean }) {
    void update(async () => {
      if (target.kind === 'board') target.changed(await api.updateSettings(item.id, patch));
      else target.changed(await api.updateCollection(item.id, patch));
    });
  }
  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setManual('');
      toast.success('Link copied');
    } catch {
      setManual(url);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="flex max-h-[94dvh] flex-col gap-3 overflow-y-auto overscroll-contain p-4 *:shrink-0 sm:max-w-lg sm:gap-4 sm:p-6"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          title.current?.focus();
        }}
      >
        <DialogHeader className="min-w-0 pr-7 text-left">
          <DialogTitle
            className="truncate outline-none"
            ref={title}
            tabIndex={-1}
            title={item.title}
          >
            Share “{item.title}”
          </DialogTitle>
          <DialogDescription>
            {kind === 'collection'
              ? 'Access applies to all current and future boards in this collection.'
              : 'Choose who can view or edit this board.'}
          </DialogDescription>
        </DialogHeader>
        {account ? (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void update(async () => {
                const { sent } = await api.invitePerson(kind, item.id, email.trim(), permission);
                if (target.kind === 'collection')
                  target.changed({ ...target.item, hasInvites: true });
                setEmail('');
                setPermission('viewer');
                setInput('');
                setSent(sent);
                await reload();
              });
            }}
          >
            <LimitedInput
              limit={LIMITS.email}
              type="email"
              aria-label="Email address"
              placeholder="Email address"
              required
              autoComplete="off"
              value={email}
              disabled={busy}
              onValueChange={setEmail}
              wrapperClassName="basis-full sm:flex-1"
              className="h-11"
            />
            <Role
              label="Invitation role"
              disabled={busy}
              value={permission}
              change={setPermission}
            />
            <Button className="h-11 grow sm:grow-0" disabled={busy || !email.trim()} type="submit">
              Invite
            </Button>
          </form>
        ) : account === null ? (
          <Link className="text-sm underline" href={login}>
            Sign in to invite people by email
          </Link>
        ) : null}
        {sent !== null && (
          <div role="status" className="text-sm">
            {sent
              ? 'Invitation sent.'
              : 'Access saved, but no email was sent. Share the sign-in link with the person you invited.'}{' '}
            {!sent && (
              <button
                type="button"
                className="underline"
                onClick={() => void copy(new URL(login, location.origin).href)}
              >
                Copy sign-in link
              </button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <section className="grid min-w-0 gap-2 text-sm">
          <h3 className="font-semibold">People with access</h3>
          {input || q || list.hasMore || (list.items?.length ?? 0) > 6 ? (
            <LimitedInput
              limit={LIMITS.search}
              type="search"
              placeholder="Find a name or email"
              aria-label="Search people"
              value={input}
              onValueChange={setInput}
            />
          ) : null}
          <div className="-mx-1 max-h-52 overflow-y-auto px-1">
            {!q && (
              <div className="flex min-h-10 items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{item.ownerName} (you)</span>
                <span className="px-3 text-muted-foreground">Owner</span>
              </div>
            )}
            {list.items?.map((m) => (
              <div key={m.id} className="flex items-center gap-2 py-1">
                <div className="min-w-0 flex-1">
                  <div className="break-all">{m.name}</div>
                  {m.name !== m.email && (
                    <div className="break-all text-muted-foreground text-xs">{m.email}</div>
                  )}
                  {m.pending && <span className="text-muted-foreground text-xs">Pending</span>}
                </div>
                {kind === 'board' && m.viaCollection ? (
                  <span className="text-right text-muted-foreground text-xs">
                    Via collection
                    <br />
                    {m.permission === 'editor' ? 'Editor' : 'Viewer'}
                  </span>
                ) : (
                  <Role
                    value={m.permission}
                    label={`Role for ${m.email}`}
                    disabled={busy}
                    remove={() => setAction(m)}
                    change={(role) =>
                      void update(async () => {
                        await api.changeRole(kind, item.id, m.id, role);
                        await reload();
                      })
                    }
                  />
                )}
              </div>
            ))}
            {list.error ? (
              <Button variant="link" onClick={() => void reload()}>
                Retry loading people
              </Button>
            ) : q && list.items?.length === 0 ? (
              <p>No matches</p>
            ) : null}
            {list.hasMore && (
              <Button
                variant="link"
                disabled={list.loadingMore}
                onClick={() => void list.loadMore()}
              >
                Show more
              </Button>
            )}
          </div>
          {folder?.shared && (
            <Link
              className="text-xs underline [overflow-wrap:anywhere]"
              href={`${collectionPath(folder.id)}&members=1`}
            >
              Manage inherited access in {folder.title}
            </Link>
          )}
        </section>
        <section className="grid min-w-0 gap-2 border-t pt-4 text-sm">
          <h3 className="flex items-center gap-2 font-semibold">
            {general ? <Globe className="size-4" /> : <LockKeyhole className="size-4" />}General
            access
          </h3>
          <div className="flex flex-wrap gap-2 max-[399px]:*:grow">
            <NativeSelect
              disabled={busy}
              className="grow"
              aria-label="General access"
              value={general ? 'link' : 'private'}
              onChange={(e) =>
                settings({ sharing: e.target.value === 'link' ? 'viewer' : 'private' })
              }
            >
              <option value="private">Restricted</option>
              <option value="link">Anyone with the link</option>
            </NativeSelect>
            {sharing !== 'private' && (
              <Role
                label="Link role"
                value={sharing}
                disabled={busy}
                change={(role) => settings({ sharing: role })}
              />
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            {general
              ? 'Anyone with the link or QR code can open it. Email invitations keep their own roles.'
              : folder?.shared
                ? 'Only invited people and people with collection access can open this board.'
                : 'Only people with access can open this link.'}
          </p>
        </section>
        <details className="group/settings text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            <Settings2 className="size-4" />
            Access settings
            <ChevronDown
              aria-hidden="true"
              className="ml-auto mr-3 size-4 text-muted-foreground motion-safe:transition-transform group-open/settings:rotate-180"
            />
          </summary>
          <div className="mt-2 flex items-center gap-3">
            <label className="flex-1" htmlFor="can-clone">
              Allow cloning
              <span className="block text-muted-foreground text-xs">
                People with access can save a separate copy of{' '}
                {kind === 'board' ? 'this board' : 'all boards in this collection'}.
              </span>
            </label>
            <Switch
              id="can-clone"
              disabled={busy}
              checked={item.allowCloning}
              onCheckedChange={(allowCloning) => settings({ allowCloning })}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {item.inviteUrl && (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => setAction('reset')}
              >
                Reset link
              </Button>
            )}
            <Button
              variant="ghost"
              className="min-h-11 text-destructive"
              disabled={busy}
              onClick={() => setAction('revoke')}
            >
              Revoke all access
            </Button>
          </div>
        </details>
        {manual && (
          <Input
            aria-label="Select and copy link"
            readOnly
            value={manual}
            onFocus={(e) => e.target.select()}
          />
        )}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3 max-[359px]:gap-1 max-[359px]:[&>button]:px-2">
          <Button
            variant="outline"
            className="h-11 grow"
            disabled={busy}
            onClick={() => void copy(item.inviteUrl ?? new URL(login, location.origin).href)}
          >
            {copied && (copied === item.inviteUrl || !general) ? (
              <Check className="max-[359px]:hidden" />
            ) : (
              <Link2 className="max-[359px]:hidden" />
            )}
            Copy link
          </Button>
          {item.inviteUrl && <InviteQrButton kind={kind} title={item.title} url={item.inviteUrl} />}
          <Button disabled={busy} className="h-11 grow" onClick={close}>
            Done
          </Button>
        </div>
        {action && (
          <ConfirmAccess
            target={target}
            action={action}
            close={() => setAction(null)}
            done={() => {
              setCopied('');
              setManual('');
              setSent(null);
              void reload();
              if (target.kind === 'collection' && typeof action === 'object')
                void update(async () => target.changed(await api.collection(item.id)));
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
