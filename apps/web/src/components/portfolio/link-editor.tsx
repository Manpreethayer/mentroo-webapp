'use client';

import {
  type LinkPreview,
  type LinkThumbnail,
  type PageDraft,
  type PageLink,
  PageUrl,
} from '@mentroo/shared';
import { PAGE_LIMITS, truncateText } from '@mentroo/shared/constants';
import { ChevronDown, ImagePlus, Trash2 } from 'lucide-react';
import { ToggleGroup } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { LimitedInput, LimitedTextarea } from '@/components/ui/limited-input';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { DestinationIcon, destination } from './destination';
import { icons, LinkExample } from './profile';

export function normalized(value: string) {
  const text = value.trim();
  return PageUrl.safeParse(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
}

type Props = {
  initial: PageLink;
  theme: PageDraft['theme'];
  thumbnailUrl?: string;
  onThumbnail: (value: LinkThumbnail) => void;
  save: (value: PageLink) => void;
  remove?: () => void;
  close: () => void;
};

export function LinkEditor({
  initial,
  theme,
  thumbnailUrl,
  onThumbnail,
  save,
  remove,
  close,
}: Props) {
  const [link, setLink] = useState(initial);
  // Suggestions are separate from edits, including an intentionally cleared caption or image.
  const [title, setTitle] = useState<string | undefined>(initial.title || undefined);
  const [caption, setCaption] = useState<string | undefined>(initial.caption);
  const [display, setDisplay] = useState<PageLink['display']>(
    remove ? (initial.display ?? 'classic') : undefined,
  );
  const [image, setImage] = useState<LinkThumbnail | null | undefined>(
    thumbnailUrl && initial.thumbnail ? { id: initial.thumbnail, url: thumbnailUrl } : undefined,
  );
  const [suggestion, setSuggestion] = useState<LinkPreview>();
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);

  const parsed = normalized(link.url);
  const url = parsed.success ? parsed.data : '';
  const site = url ? destination(url) : null;
  const canPreview = !!url && new URL(url).hostname.includes('.');
  const lookup =
    canPreview &&
    (!display || display === 'rich') &&
    (retry || !remove || url !== initial.url || initial.display !== 'rich') &&
    !suggestion;

  useEffect(() => {
    if (!lookup) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const preview = await api
        .linkPreview(url, AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]))
        .catch(() => ({}));
      if (!controller.signal.aborted) setSuggestion(preview);
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, lookup]);

  const found = !!(suggestion?.image || suggestion?.title || suggestion?.description);
  const style = display ?? (found ? 'rich' : 'classic');
  const rich = style === 'rich';
  const picture = image === undefined ? suggestion?.image : image;
  const linkTitle = title ?? suggestion?.title ?? '';
  const description = caption ?? (rich ? suggestion?.description : undefined);
  const waiting = uploading || (lookup && !image && (rich || !title?.trim()));
  const result: PageLink = {
    ...link,
    url,
    display: style,
    title:
      linkTitle.trim() || truncateText(site?.label ?? '', PAGE_LIMITS.linkTitle) || 'Your link',
    caption: description?.trim() || undefined,
    thumbnail: rich || image ? picture?.id : undefined,
  };

  async function uploadFile(file: File) {
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) ||
      file.size > 8 * 1024 * 1024
    ) {
      setError('Choose a JPG, PNG, WebP or GIF up to 8 MB.');
      return;
    }
    upload.current?.abort();
    const controller = new AbortController();
    upload.current = controller;
    setUploading(true);
    setError('');
    try {
      const uploaded = await api.linkThumbnail(
        file,
        AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      );
      if (!controller.signal.aborted) setImage(uploaded);
    } catch {
      if (!controller.signal.aborted)
        setError('Could not upload this image. Try a smaller JPG, PNG, WebP or GIF.');
    } finally {
      if (!controller.signal.aborted) setUploading(false);
    }
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (waiting) return;
    if (!url) {
      setError(
        parsed.error?.issues[0]?.code === 'too_big'
          ? parsed.error.issues[0].message
          : 'Enter a web address such as https://example.com.',
      );
      return;
    }
    if (result.thumbnail && picture) onThumbnail(picture);
    save(result);
  }
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)] overflow-hidden sm:max-w-md">
        <div className="flex flex-col gap-1 pr-5">
          <DialogTitle>{remove ? 'Edit' : 'Add'} link</DialogTitle>
          <DialogDescription>
            Paste a public URL to load a preview, or choose Compact or Classic first to skip it.
          </DialogDescription>
        </div>
        <form className="flex min-h-0 min-w-0 flex-col" onSubmit={submit}>
          <div className="-mx-4 min-w-0 overflow-y-auto px-4 pb-4">
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="link-url">Web address</FieldLabel>
                <LimitedInput
                  counterAbove
                  limit={PAGE_LIMITS.url}
                  id="link-url"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  inputMode="url"
                  placeholder="https://example.com"
                  className="h-11"
                  value={link.url}
                  onValueChange={(value) => {
                    const next = normalized(value);
                    if ((next.success ? next.data : '') !== url) {
                      setSuggestion(undefined);
                      setRetry(false);
                      setImage(
                        next.success &&
                          next.data === initial.url &&
                          initial.thumbnail &&
                          thumbnailUrl
                          ? { id: initial.thumbnail, url: thumbnailUrl }
                          : undefined,
                      );
                      upload.current?.abort();
                      setUploading(false);
                    }
                    setError('');
                    setLink({ ...link, url: value });
                  }}
                />
              </Field>
              <Field>
                <FieldLabel id="link-style">Display style</FieldLabel>
                <ToggleGroup.Root
                  type="single"
                  aria-labelledby="link-style"
                  className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1"
                  value={display ?? (!url || lookup ? '' : style)}
                  onValueChange={(v) => {
                    if (v === 'classic' || v === 'compact' || v === 'rich') setDisplay(v);
                    else if (!v) setDisplay(style);
                  }}
                >
                  {(['compact', 'classic', 'rich'] as const).map((value) => (
                    <ToggleGroup.Item
                      className="min-h-11 rounded-lg px-1 text-xs font-medium data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
                      key={value}
                      value={value}
                    >
                      {value === 'rich'
                        ? 'Rich preview'
                        : value === 'classic'
                          ? 'Classic'
                          : 'Compact'}
                    </ToggleGroup.Item>
                  ))}
                </ToggleGroup.Root>
                <span role="status" className="text-muted-foreground text-xs">
                  {lookup
                    ? 'Looking for a preview…'
                    : suggestion && !found && (rich || !display)
                      ? 'No preview found. You can still add your own details.'
                      : rich
                        ? 'Domain, title and optional image and description.'
                        : style === 'compact'
                          ? 'Icon and title only.'
                          : 'Icon, title and optional description.'}
                </span>
                {url && <LinkExample link={result} theme={theme} image={picture?.url} />}
                {rich && url && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      hidden
                      type="file"
                      aria-label="Preview image"
                      ref={input}
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadFile(file);
                        e.target.value = '';
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      disabled={uploading}
                      onClick={() => input.current?.click()}
                    >
                      <ImagePlus data-icon="inline-start" />
                      {uploading ? 'Uploading…' : picture ? 'Replace image' : 'Add image'}
                    </Button>
                    {picture && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-11"
                        disabled={uploading}
                        onClick={() => {
                          setImage(null);
                          setError('');
                        }}
                      >
                        Remove image
                      </Button>
                    )}
                    {!picture && suggestion?.image && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-11"
                        onClick={() => setImage(undefined)}
                      >
                        Use site image
                      </Button>
                    )}
                    {!picture && !lookup && canPreview && !suggestion?.image && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-11"
                        disabled={uploading}
                        onClick={() => {
                          setImage(undefined);
                          setRetry(true);
                          setSuggestion(undefined);
                        }}
                      >
                        Find site image
                      </Button>
                    )}
                  </div>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="link-title">Link title</FieldLabel>
                <LimitedInput
                  counterAbove
                  limit={PAGE_LIMITS.linkTitle}
                  id="link-title"
                  className="h-11"
                  value={linkTitle}
                  placeholder={site?.label || 'My latest article'}
                  onValueChange={setTitle}
                />
              </Field>
              {style !== 'compact' && (
                <Field>
                  <FieldLabel htmlFor="link-caption">Description (optional)</FieldLabel>
                  <LimitedTextarea
                    counterAbove
                    limit={PAGE_LIMITS.caption}
                    id="link-caption"
                    rows={2}
                    value={description ?? ''}
                    placeholder="What will people find here?"
                    onValueChange={setCaption}
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="link-icon">Icon</FieldLabel>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      id="link-icon"
                      type="button"
                      variant="outline"
                      className="h-11 w-full justify-start"
                    >
                      <IconOption name={link.icon} site={site} />
                      <ChevronDown className="ml-auto" data-icon="inline-end" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-(--radix-dropdown-menu-trigger-width)"
                  >
                    <DropdownMenuRadioGroup
                      value={link.icon}
                      onValueChange={(name) => setLink({ ...link, icon: name as PageLink['icon'] })}
                    >
                      {(Object.keys(icons) as PageLink['icon'][]).map((name) => (
                        <DropdownMenuRadioItem
                          key={name}
                          value={name}
                          className="max-md:min-h-11 pointer-coarse:min-h-11"
                        >
                          <IconOption name={name} site={site} />
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="pin">Pin to top</FieldLabel>
                <Switch
                  id="pin"
                  checked={link.pinned}
                  onCheckedChange={(pinned) => setLink({ ...link, pinned })}
                />
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="hide">Hide from page</FieldLabel>
                <Switch
                  id="hide"
                  checked={link.hidden}
                  onCheckedChange={(hidden) => setLink({ ...link, hidden })}
                />
              </Field>
            </FieldGroup>
          </div>
          {error && (
            <p role="alert" className="py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="flex-row items-center p-3">
            {remove && (
              <Button
                type="button"
                aria-label="Remove"
                variant="ghost"
                className="mr-auto size-11"
                onClick={remove}
              >
                <Trash2 />
              </Button>
            )}
            <Button type="button" variant="ghost" className="h-11" onClick={close}>
              Cancel
            </Button>
            <Button className="h-11" disabled={waiting}>
              Save link
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function IconOption({
  name,
  site,
}: {
  name: PageLink['icon'];
  site: ReturnType<typeof destination> | null;
}) {
  const Icon = icons[name];
  const automatic = name === 'link';
  return (
    <>
      {automatic && site?.icon ? (
        <DestinationIcon icon={site.icon} />
      ) : (
        <Icon aria-hidden data-icon="inline-start" />
      )}
      {automatic
        ? 'Automatic'
        : name === 'resume'
          ? 'Résumé'
          : name.charAt(0).toUpperCase() + name.slice(1)}
    </>
  );
}
