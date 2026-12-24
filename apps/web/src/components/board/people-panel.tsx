'use client';

import type { Board, Presence } from '@mentroo/shared';
import { FEATURES, truncateText } from '@mentroo/shared/constants';
import {
  Crown,
  Eye,
  Link2,
  Mic,
  MicOff,
  MoreHorizontal,
  UserMinus,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { Awareness } from 'y-protocols/awareness';
import { ConfirmAccess, ResetInvite, type Target } from '@/components/sharing/access';
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { batched } from '@/lib/batch';
import type { Follower } from '@/lib/room-follow';

interface Person {
  id: string;
  /** One of their tabs, to follow their view. */
  clientId: number;
  name: string;
  color: string;
  owner: boolean;
  inCall: boolean;
  micOn: boolean;
  camOn: boolean;
}

/** Everyone on the board right now (a person with two tabs counts once), host first. */
function usePeople(awareness: Awareness | null): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!awareness) {
      setPeople([]);
      return;
    }
    let shown = '';
    const read = () => {
      const byId = new Map<string, Person>();
      awareness.getStates().forEach((raw, clientId) => {
        const s = raw as Partial<Presence>;
        if (!s.user) return;
        const prev = byId.get(s.user.id);
        const inCall = Boolean(s.media) || Boolean(prev?.inCall);
        byId.set(s.user.id, {
          id: s.user.id,
          clientId: prev?.clientId ?? clientId,
          name: s.user.name,
          color: s.user.color,
          owner: s.user.owner,
          inCall,
          micOn: s.media ? s.media.micOn : (prev?.micOn ?? false),
          camOn: s.media ? s.media.camOn : (prev?.camOn ?? false),
        });
      });
      const next = [...byId.values()].sort(
        (a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name),
      );
      // Awareness changes with every pointer move; who's here rarely does.
      const key = JSON.stringify(next);
      if (key === shown) return;
      shown = key;
      setPeople(next);
    };
    const update = batched(read, 200);
    awareness.on('change', update);
    read();
    return () => {
      awareness.off('change', update);
      update.cancel();
    };
  }, [awareness]);
  return people;
}

const initial = (name: string) => truncateText(name, 1).toUpperCase();

export function PeoplePanel({
  board,
  meId,
  awareness,
  presence,
  onBoardChange,
  open,
  onOpenChange,
  onCopyInvite,
}: {
  board: Board;
  meId: string;
  awareness: Awareness | null;
  presence: Follower | null;
  onBoardChange: (b: Board) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopyInvite: () => void;
}) {
  const people = usePeople(awareness);
  const isOwner = board.role === 'owner';
  const [removing, setRemoving] = useState<Person | null>(null);
  const target: Target = {
    kind: 'board',
    item: board,
    changed: onBoardChange,
  };
  const others = people.filter((p) => !p.owner);

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'That didn’t work. Try again.');
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" className="h-9 gap-2 px-2 max-sm:size-11" aria-label="People">
          {people.length > 1 && (
            <span className="flex items-center gap-1 text-xs sm:hidden">
              <Users className="size-3.5" />
              {people.length}
            </span>
          )}
          <AvatarGroup
            className={
              people.length > 1
                ? 'max-sm:hidden *:data-[slot=avatar]:ring-card'
                : '*:data-[slot=avatar]:ring-card'
            }
          >
            {people.slice(0, 3).map((p) => (
              <Avatar key={p.id} className="size-6">
                <AvatarFallback
                  className="text-[10px] text-neutral-900"
                  style={{ background: p.color }}
                >
                  {initial(p.name)}
                </AvatarFallback>
              </Avatar>
            ))}
            {people.length > 3 && (
              <AvatarGroupCount className="size-6 text-[10px]">
                +{people.length - 3}
              </AvatarGroupCount>
            )}
          </AvatarGroup>
          <span className="hidden sm:inline">{people.length}</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="overflow-y-auto bg-card data-[side=right]:w-full sm:max-w-sm"
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Users className="size-4" /> People on this board
          </SheetTitle>
          <SheetDescription>
            {people.length === 1 ? 'Only you are here right now.' : `${people.length} here now.`}
          </SheetDescription>
        </SheetHeader>

        {isOwner && (
          <div className="flex flex-col gap-3 px-4">
            {board.kind === 'reading' && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    variant="outline"
                    className="h-11 flex-1"
                    aria-label="Copy invite link"
                    onClick={onCopyInvite}
                  >
                    <Link2 />{' '}
                    <span>
                      Copy <span className="max-[360px]:hidden">invite </span>link
                    </span>
                  </Button>
                  <ResetInvite target={target} />
                </div>
                <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                  <div className="grid gap-0.5">
                    <Label htmlFor="can-draw">Everyone can mark</Label>
                    <p className="text-muted-foreground text-xs">
                      {FEATURES.privateNotes
                        ? 'Only you can mark the shared PDF when this is off. Private notes still work.'
                        : 'Only you can mark the PDF when this is off.'}
                    </p>
                  </div>
                  <Switch
                    id="can-draw"
                    checked={board.everyoneCanDraw}
                    onCheckedChange={(on) =>
                      act(async () =>
                        onBoardChange(await api.updateSettings(board.id, { everyoneCanDraw: on })),
                      )
                    }
                  />
                </div>
              </>
            )}
            {FEATURES.audioCalls && others.some((p) => p.inCall && p.micOn) && (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => act(() => api.mute(board.id, 'everyone'), 'Asked everyone to mute.')}
              >
                <MicOff /> Mute everyone
              </Button>
            )}
            <Separator />
          </div>
        )}

        <ul className="flex shrink-0 flex-col gap-1 px-2 pb-4">
          {people.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60"
            >
              <Avatar className="size-8">
                <AvatarFallback
                  className="text-neutral-900 text-xs"
                  style={{ background: p.color }}
                >
                  {initial(p.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate font-medium text-sm">
                  {p.name}
                  {p.id === meId && <span className="text-muted-foreground">(you)</span>}
                  {p.owner && <Crown className="size-3.5 text-highlight" aria-label="Host" />}
                </p>
                <p className="text-muted-foreground text-xs">
                  {p.owner ? 'Host' : 'Participant'}
                  {FEATURES.audioCalls && p.inCall ? ' · in the call' : ''}
                </p>
              </div>
              {FEATURES.audioCalls && p.inCall && (
                <span className="flex items-center gap-1 text-muted-foreground">
                  {p.micOn ? (
                    <Mic className="size-4" />
                  ) : (
                    <MicOff className="size-4 text-destructive" />
                  )}
                  {FEATURES.videoCalls &&
                    (p.camOn ? <Video className="size-4" /> : <VideoOff className="size-4" />)}
                </span>
              )}
              {p.id !== meId && (
                <SheetClose asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Follow ${p.name}`}
                    title={`See what ${p.name} sees`}
                    onClick={() => presence?.follow(p.clientId)}
                  >
                    <Eye />
                  </Button>
                </SheetClose>
              )}
              {isOwner && !p.owner && (board.kind === 'reading' || FEATURES.audioCalls) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Options for ${p.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {FEATURES.audioCalls && (
                      <DropdownMenuItem
                        disabled={!p.inCall || !p.micOn}
                        onSelect={() =>
                          act(() => api.mute(board.id, p.id), `Asked ${p.name} to mute.`)
                        }
                      >
                        <MicOff /> Mute
                      </DropdownMenuItem>
                    )}
                    {board.kind === 'reading' && (
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(p)}>
                        <UserMinus /> Remove
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>

        {removing && (
          <ConfirmAccess target={target} action={removing} close={() => setRemoving(null)} />
        )}
      </SheetContent>
    </Sheet>
  );
}
