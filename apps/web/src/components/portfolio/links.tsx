'use client';
import type { LinkThumbnail, PageDraft, PageLink, PageSocial } from '@mentroo/shared';
import { fitsText, PAGE_LIMITS, truncateText } from '@mentroo/shared/constants';
import { EyeOff, Pin, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { LimitedInput } from '@/components/ui/limited-input';
import { Switch } from '@/components/ui/switch';
import { DestinationIcon, destination } from './destination';
import { LinkEditor, normalized } from './link-editor';
import { OrderedList } from './ordered-list';
import { icons } from './profile';

type Props = {
  draft: PageDraft;
  update: (patch: Partial<PageDraft>) => void;
  thumbnails: Record<string, string>;
  onThumbnail: (image: LinkThumbnail) => void;
};
export function Links({ draft, update, thumbnails, onThumbnail }: Props) {
  const [editing, setEditing] = useState<PageLink>();
  const [social, setSocial] = useState<PageSocial>();
  const [original, setOriginal] = useState<string>();
  const [error, setError] = useState('');
  const links = [...draft.links].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const address = social?.url;
  const parsed = address ? normalized(address) : undefined;
  const preview = parsed?.success ? destination(parsed.data) : undefined;
  function close() {
    setOriginal(undefined);
    setEditing(undefined);
    setSocial(undefined);
    setError('');
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed?.success || !preview) {
      setError(
        parsed?.error?.issues[0]?.code === 'too_big'
          ? parsed.error.issues[0].message
          : 'Enter a web address such as https://example.com.',
      );
      return;
    }
    if (social) {
      const network = social.network.trim() || truncateText(preview.label, PAGE_LIMITS.socialLabel);
      if (
        draft.socials.some(
          (s) => s.network !== original && s.network.toLowerCase() === network.toLowerCase(),
        )
      ) {
        setError('Choose a different label for this profile.');
        return;
      }
      if (network !== original && !fitsText(network, PAGE_LIMITS.socialLabel)) {
        setError(`Shorten the label to ${PAGE_LIMITS.socialLabel} characters.`);
        return;
      }
      const saved = { network, url: parsed.data };
      update({
        socials: original
          ? draft.socials.map((s) => (s.network === original ? saved : s))
          : [...draft.socials, saved],
      });
    }
    close();
  }
  const existing = !!original;
  const fullLinks = links.length >= PAGE_LIMITS.links;
  const fullSocials = draft.socials.length >= PAGE_LIMITS.socials;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">
          Links{' '}
          <span className="text-xs text-muted-foreground tabular-nums">
            {links.length}/{PAGE_LIMITS.links}
          </span>
        </h2>
        <Button
          className="h-11"
          disabled={fullLinks}
          onClick={() =>
            setEditing({
              id: crypto.randomUUID(),
              title: '',
              url: '',
              icon: 'link',
              pinned: false,
              hidden: false,
            })
          }
        >
          <Plus data-icon="inline-start" />
          Add link
        </Button>
      </div>
      {fullLinks && (
        <p role="status" className="text-muted-foreground text-sm">
          Remove {links.length - PAGE_LIMITS.links + 1}{' '}
          {links.length === PAGE_LIMITS.links ? 'link' : 'links'} to add another. Hidden links count
          too.
        </p>
      )}
      {!links.length && (
        <p className="text-muted-foreground text-sm">
          Add your website, résumé, newsletter or anything you want people to discover.
        </p>
      )}
      <OrderedList
        items={links}
        identify={(l) => l.id}
        label={(l) => l.title}
        group={(l) => l.pinned}
        onChange={(links) => update({ links })}
      >
        {(l) => {
          const Icon = icons[l.icon];
          return (
            <button
              type="button"
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
              onClick={() => setEditing(l)}
            >
              <Icon size={17} className="shrink-0 text-brand" />
              <span className="min-w-0">
                <strong className="block truncate font-medium text-sm">{l.title}</strong>
                <span className="block truncate text-muted-foreground text-xs">
                  {new URL(l.url).hostname} · {l.display ?? 'classic'}
                </span>
              </span>
              {l.pinned && <Pin size={15} className="shrink-0" />}
              {l.hidden && <EyeOff size={15} className="shrink-0" />}
            </button>
          );
        }}
      </OrderedList>
      {!!links.length && (
        <p className="text-muted-foreground text-xs">
          Select to edit. Drag or use the arrows to reorder within a group. Pinned links appear
          above featured work.
        </p>
      )}
      <div className="mt-2 flex items-center justify-between gap-2 border-t pt-4">
        <h2 className="font-medium">
          Social profiles{' '}
          <span className="inline-block text-xs text-muted-foreground tabular-nums">
            {draft.socials.length}/{PAGE_LIMITS.socials}
          </span>
        </h2>
        <Button
          variant="outline"
          className="h-11"
          disabled={fullSocials}
          onClick={() => setSocial({ network: '', url: '' })}
        >
          <Plus data-icon="inline-start" />
          Add social
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {fullSocials
          ? `Remove ${draft.socials.length - PAGE_LIMITS.socials + 1} ${draft.socials.length === PAGE_LIMITS.socials ? 'profile' : 'profiles'} to add another.`
          : 'For a social post with a rich preview, use Add link.'}
      </p>
      {draft.socials.length ? (
        <>
          <Field orientation="horizontal">
            <FieldLabel htmlFor="preview-cards">Show profile cards</FieldLabel>
            <Switch
              id="preview-cards"
              checked={draft.showSocialCards ?? false}
              onCheckedChange={(showSocialCards) => update({ showSocialCards })}
            />
          </Field>
          <OrderedList
            items={draft.socials}
            identify={(s) => s.network}
            label={(s) => s.network}
            onChange={(socials) => update({ socials })}
          >
            {(s) => {
              const site = destination(s.url);
              return (
                <button
                  type="button"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-1 text-left [&_svg]:shrink-0"
                  onClick={() => {
                    setOriginal(s.network);
                    setSocial(s);
                  }}
                >
                  <DestinationIcon icon={site.icon} />
                  <span className="min-w-0">
                    <strong className="block truncate text-sm font-medium">{s.network}</strong>
                    <span className="block truncate text-xs text-muted-foreground">
                      {site.address}
                    </span>
                  </span>
                </button>
              );
            }}
          </OrderedList>
          <p className="text-muted-foreground text-xs">
            Drag or use the arrows to reorder. Cards show the profile name and web address.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">
          Paste a profile from any site. Show it as an icon or a card with its web address.
        </p>
      )}
      {editing && (
        <LinkEditor
          initial={editing}
          theme={draft.theme}
          thumbnailUrl={editing.thumbnail && thumbnails[editing.thumbnail]}
          close={close}
          onThumbnail={onThumbnail}
          remove={
            links.some((l) => l.id === editing.id)
              ? () => {
                  update({ links: links.filter((l) => l.id !== editing.id) });
                  close();
                }
              : undefined
          }
          save={(saved) => {
            update({
              links: links.some((l) => l.id === saved.id)
                ? links.map((l) => (l.id === saved.id ? saved : l))
                : [...links, saved],
            });
            close();
          }}
        />
      )}
      {social && (
        <Dialog open onOpenChange={close}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto" aria-describedby={undefined}>
            <DialogTitle>{existing ? 'Edit' : 'Add'} social profile</DialogTitle>
            <form onSubmit={submit} className="flex flex-col gap-5">
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="link-url">Web address</FieldLabel>
                  <LimitedInput
                    counterAbove
                    limit={PAGE_LIMITS.url}
                    id="link-url"
                    autoFocus
                    autoComplete="off"
                    inputMode="url"
                    className="h-11"
                    autoCapitalize="none"
                    placeholder="https://example.com"
                    value={social.url}
                    onValueChange={(value) => {
                      setError('');
                      setSocial({ ...social, url: value });
                    }}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="profile-label">Profile label</FieldLabel>
                  <LimitedInput
                    counterAbove
                    limit={PAGE_LIMITS.socialLabel}
                    id="profile-label"
                    value={social.network}
                    placeholder={preview?.label || 'Use the site name'}
                    className="h-11"
                    onValueChange={(value) => {
                      setError('');
                      setSocial({ ...social, network: value });
                    }}
                  />
                </Field>
                {original && !fitsText(original, PAGE_LIMITS.socialLabel) && (
                  <p className="text-muted-foreground text-xs">
                    Keep your existing label or use up to {PAGE_LIMITS.socialLabel} characters for a
                    new one.
                  </p>
                )}
                {preview && (
                  <div className="flex min-w-0 items-center gap-3 rounded-xl border bg-secondary p-3 [&_svg]:shrink-0">
                    <DestinationIcon icon={preview.icon} />
                    <div className="min-w-0">
                      <strong className="block truncate text-sm">
                        {social.network.trim() ||
                          truncateText(preview.label, PAGE_LIMITS.socialLabel)}
                      </strong>
                      <span className="block truncate text-xs text-muted-foreground">
                        {preview.address}
                      </span>
                    </div>
                  </div>
                )}
              </FieldGroup>
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
              <DialogFooter>
                {existing && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="mr-auto h-11"
                    onClick={() => {
                      update({
                        socials: draft.socials.filter((s) => s.network !== original),
                      });
                      close();
                    }}
                  >
                    <Trash2 data-icon="inline-start" />
                    Remove
                  </Button>
                )}
                <Button type="button" variant="ghost" className="h-11" onClick={close}>
                  Cancel
                </Button>
                <Button className="h-11">Save profile</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
