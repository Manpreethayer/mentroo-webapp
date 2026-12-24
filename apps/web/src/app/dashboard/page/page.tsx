'use client';

import {
  type PageDraft,
  type PageEditor,
  PageHandle,
  type PublicPage,
  pageDraftFor,
  type WorkCard,
} from '@mentroo/shared';
import { PAGE_LIMITS } from '@mentroo/shared/constants';
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  Check,
  CircleCheck,
  ExternalLink,
  Eye,
  Globe,
  Link2,
  LockKeyhole,
  Pencil,
  Smartphone,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAccount } from '@/components/app/app-shell';
import { Links } from '@/components/portfolio/links';
import { PageStyle } from '@/components/portfolio/page-style';
import { Photo } from '@/components/portfolio/photo';
import { Profile } from '@/components/portfolio/profile';
import { PageShare } from '@/components/portfolio/share';
import { WorkPicker } from '@/components/portfolio/work-picker';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const Insights = dynamic(() => import('@/components/portfolio/insights'), {
  loading: () => <Spinner className="mx-auto my-16" />,
});

function Saved({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 align-middle font-medium text-emerald-800 dark:text-emerald-300">
      <CircleCheck aria-hidden className="size-4 shrink-0" />
      {children}
    </span>
  );
}

const BioEditor = dynamic(
  () => import('@/components/portfolio/bio-editor').then((m) => m.BioEditor),
  {
    ssr: false,
    loading: () => <div className="min-h-48 rounded-xl border bg-muted" aria-busy="true" />,
  },
);

const empty: PageDraft = {
  name: '',
  handle: '',
  location: '',
  title: '',
  bio: '',
  theme: 'canvas',
  links: [],
  socials: [],
  photo: null,
  work: [],
};
const sample: PublicPage = {
  ...empty,
  version: 0,
  name: 'Maya Chen',
  handle: 'maya',
  title: 'Product designer & illustrator',
  location: 'Vancouver',
  bio: 'I draw the things I’m trying to understand.',
  work: [],
  links: [
    {
      id: '1',
      title: 'Explore my design work',
      url: '#',
      icon: 'website',
      pinned: true,
      hidden: false,
    },
    {
      id: '2',
      title: 'Notes from my sketchbook',
      url: '#',
      icon: 'book',
      pinned: false,
      hidden: false,
    },
  ],
};
export default function MyPage() {
  const me = useAccount();
  const [initial, setInitial] = useState<PageEditor>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!me) return;
    let active = true;
    void api.myPage().then(
      (result) => {
        if (active) setInitial(result);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [me]);
  if (!me)
    return (
      <div className="mx-auto grid max-w-5xl items-center gap-8 px-5 py-10 lg:grid-cols-2 lg:gap-14 lg:p-12">
        <div className="flex flex-col items-start gap-5">
          <Badge variant="secondary">
            <Link2 />
            My Page
          </Badge>
          <h1 className="font-heading text-5xl leading-tight tracking-tight">
            One link for everything you do.
          </h1>
          <p className="max-w-sm text-muted-foreground leading-relaxed">
            Bring your links, social profiles and favorite work together. Start in private and
            publish when you’re ready.
          </p>
          <Button className="h-12" asChild>
            <a href="/login?next=%2Fdashboard%2Fpage">
              Sign in to create your page
              <ArrowUpRight data-icon="inline-end" />
            </a>
          </Button>
        </div>
        <div
          inert
          className="mx-auto w-full max-w-md overflow-hidden rounded-[2rem] border-4 border-card shadow-xl"
        >
          <Profile preview page={sample} />
        </div>
      </div>
    );
  if (error)
    return (
      <div className="mx-auto max-w-lg p-6">
        <Alert>
          <AlertDescription>Reconnect to load your saved page.</AlertDescription>
        </Alert>
        <Button className="mt-4" onClick={() => location.reload()}>
          Try again
        </Button>
      </div>
    );
  if (!initial) return <Spinner className="mx-auto mt-24" />;
  return <Editor userId={me.id} initial={initial} displayName={me.displayName} />;
}

function Editor({
  userId,
  initial,
  displayName,
}: {
  userId: string;
  initial: PageEditor;
  displayName: string;
}) {
  const [record, setRecord] = useState(initial);
  const [draft, setDraft] = useState<PageDraft>(initial.draft ?? { ...empty, name: displayName });
  const [cards, setCards] = useState<WorkCard[]>(initial.cards ?? []);
  const [thumbnails, setThumbnails] = useState(initial.thumbnails ?? {});
  const [tab, setTab] = useState('profile');
  const [preview, setPreview] = useState(false);
  const previewToggle = useRef<HTMLButtonElement>(null);
  const quickPreview = useRef<HTMLButtonElement>(null);
  const returnToEditor = useRef(false);
  useEffect(() => {
    if (!returnToEditor.current) return;
    const target = preview ? previewToggle.current : quickPreview.current;
    target?.scrollIntoView({ block: preview ? 'start' : 'end' });
    target?.focus({ preventScroll: true });
    if (!preview) returnToEditor.current = false;
  }, [preview]);
  const [dialog, setDialog] = useState<'publish' | 'unpublish'>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState('');
  const lock = useRef(false);
  const change = useRef(0);
  const live = record.published;
  const insights = tab === 'insights';
  // Editor mounts after the private draft loads in the browser. Match the
  // actual link, QR and share sheet, including local ports and preview hosts.
  const host = window.location.host;
  const schema = useMemo(() => pageDraftFor(record.draft), [record.draft]);
  const validation = useMemo(() => schema.safeParse(draft), [schema, draft]);
  const handleIssue = draft.handle && PageHandle.safeParse(draft.handle).error?.issues[0]?.message;
  const update = (patch: Partial<PageDraft>) => {
    change.current++;
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
    setError('');
    setInvalid('');
  };
  const save = useCallback(
    async (mode: 'draft' | 'publish' | 'unpublish') => {
      if (lock.current) return;
      if (mode !== 'unpublish') {
        const valid = validation;
        if (!valid.success || (mode === 'publish' && (!draft.name.trim() || !draft.handle))) {
          setInvalid(
            !valid.success
              ? (valid.error.issues[0]?.message ?? 'Check your details.')
              : 'Choose a username and display name first.',
          );
          setTab(
            !valid.success && ['links', 'socials'].includes(String(valid.error.issues[0]?.path[0]))
              ? 'links'
              : 'profile',
          );
          setPreview(false);
          setDialog(undefined);
          return;
        }
      }
      lock.current = true;
      const generation = change.current;
      setBusy(true);
      setError('');
      try {
        const result =
          mode === 'unpublish'
            ? await api.unpublish(userId, record.revision)
            : await api.savePage(userId, draft, record.revision, mode === 'publish');
        setRecord(result);
        if (mode !== 'unpublish' && change.current === generation) setDirty(false);
        if (mode !== 'draft')
          toast.success(mode === 'publish' ? 'Your page is live' : 'Your page is private');
      } catch (e) {
        setError(
          e instanceof TypeError
            ? 'Check your connection and try again.'
            : e instanceof Error
              ? e.message
              : 'Could not save your page.',
        );
      } finally {
        lock.current = false;
        setBusy(false);
        setDialog(undefined);
      }
    },
    [userId, draft, record.revision, validation],
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    const timer =
      !error && !dialog && !busy && validation.success
        ? setTimeout(() => void save('draft'), 1400)
        : undefined;
    return () => {
      window.removeEventListener('beforeunload', warn);
      clearTimeout(timer);
    };
  }, [dirty, save, error, busy, dialog, validation]);
  // A Next.js sidebar navigation does not trigger beforeunload. Flush a pending
  // debounce on unmount, using the same revision check as a manual save.
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => {
    pending.current =
      dirty && !busy && !error && !invalid && validation.success
        ? () => {
            if (!lock.current)
              void api.savePage(userId, draft, record.revision, false).catch(() => {
                toast.error('Your last page changes could not be saved.');
              });
          }
        : null;
  }, [userId, dirty, busy, draft, error, invalid, record.revision, validation]);
  useEffect(() => () => pending.current?.(), []);
  const page: PublicPage = { ...draft, work: cards, thumbnails, version: 0 };
  const changed =
    dirty || (record.hasUnpublishedChanges ?? record.liveRevision !== record.revision);
  // Republishing refreshes which boards are included in featured collections.
  const refreshWork = live && !changed && cards.some((card) => card.kind === 'collections');
  const saveStatus = busy ? (
    'Saving…'
  ) : dirty ? (
    'Unsaved changes'
  ) : record.draft ? (
    <Saved>Draft saved</Saved>
  ) : (
    'Private draft'
  );
  return (
    <div className="mx-auto w-full max-w-[1260px] px-4 py-5 sm:px-7 sm:py-8 xl:px-12">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-6">
        <div className="flex items-center gap-3">
          <h1 className="font-heading text-3xl font-medium tracking-tight sm:text-4xl">My Page</h1>
          <Badge
            variant="secondary"
            className={cn(
              'h-6',
              live && 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
            )}
          >
            {live ? (
              <>
                <Globe />
                Live
              </>
            ) : (
              <>
                <LockKeyhole />
                Private draft
              </>
            )}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-[380px]:gap-1">
          {!insights && (
            <Button
              variant="outline"
              className="h-11 scroll-mt-24 rounded-xl"
              ref={previewToggle}
              onClick={() => setPreview(!preview)}
            >
              {preview ? <Pencil /> : <Eye />}
              {preview ? 'Edit' : 'Preview'}
            </Button>
          )}
          {live && <PageShare handle={live} loadProfile={api.publicPage} />}
          {!insights && (
            <Button
              className="h-11 rounded-xl"
              onClick={() => setDialog('publish')}
              disabled={busy || (!!live && !changed && !refreshWork)}
            >
              {refreshWork ? 'Republish' : live ? 'Publish changes' : 'Publish'}
              <ArrowUpRight data-icon="inline-end" className="max-[480px]:hidden" />
            </Button>
          )}
        </div>
      </header>
      {live && (
        <div className="mb-4 rounded-xl border bg-card">
          <div className="flex items-center justify-between gap-2 py-1 pr-1 pl-3">
            <a
              target="_blank"
              rel="noreferrer"
              href={`/@${live}`}
              title="Open live page"
              className="inline-flex min-h-11 min-w-0 items-center gap-2 text-brand text-sm hover:underline"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {host}/<wbr />@{live}
              </span>
              <ExternalLink size={15} className="shrink-0" />
            </a>
            {!insights && (
              <Button
                variant="ghost"
                className="h-11 text-muted-foreground"
                disabled={busy}
                onClick={() => setDialog('unpublish')}
              >
                Unpublish
              </Button>
            )}
          </div>
          <div
            role="status"
            aria-atomic="true"
            className={cn(
              'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-b-xl border-t px-3 py-2 text-sm',
              changed ? 'bg-amber-500/10' : 'bg-muted/30',
            )}
          >
            {changed ? (
              <>
                <span className="inline-flex items-center gap-2 font-medium text-amber-900 dark:text-amber-200">
                  <span aria-hidden className="size-2 rounded-full bg-amber-500" />
                  Unpublished changes
                </span>
                <span className="text-muted-foreground text-xs">
                  {saveStatus} · Your live page hasn’t changed.
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
                <Check size={15} /> Your live page is up to date
              </span>
            )}
          </div>
        </div>
      )}
      {(error || invalid) && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error || invalid}</AlertDescription>
        </Alert>
      )}
      <div
        className={cn(
          'grid grid-cols-1 items-start gap-7',
          !preview &&
            !insights &&
            'min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(350px,0.94fr)] xl:gap-10',
        )}
      >
        <div hidden={preview} className="min-w-0">
          <Tabs value={tab} onValueChange={setTab} className="gap-5">
            <TabsList
              aria-label="My Page"
              className="w-full max-w-xl rounded-xl group-data-horizontal/tabs:h-12 max-[380px]:[&>button]:px-0 max-[380px]:[&>button]:text-xs"
            >
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="links">Links</TabsTrigger>
              <TabsTrigger value="style">Style</TabsTrigger>
              <TabsTrigger value="work">Work</TabsTrigger>
              <TabsTrigger value="insights">
                <ChartNoAxesColumn aria-hidden className="hidden min-[470px]:block" />
                Insights
              </TabsTrigger>
            </TabsList>
            <TabsContent value="insights">
              <Insights live={!!live} edit={() => setTab('profile')} />
            </TabsContent>
            <div hidden={insights} className="rounded-2xl border bg-card p-4 shadow-xs sm:p-6">
              <TabsContent value="profile">
                <FieldGroup>
                  <Photo photo={draft.photo} change={(photo) => update({ photo })} />
                  <Field>
                    <FieldLabel htmlFor="username">Username</FieldLabel>
                    <div className="flex items-center rounded-lg border bg-background pl-3 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                      <span className="hidden max-w-[48%] truncate sm:inline" title={host}>
                        {host}/
                      </span>
                      <span>@</span>
                      <LimitedInput
                        counterAbove
                        limit={PAGE_LIMITS.username}
                        id="username"
                        wrapperClassName="flex-1"
                        normalize={(value) => value.toLowerCase().trim().replace(/^@/, '')}
                        aria-invalid={!!handleIssue}
                        aria-describedby={handleIssue ? 'handle-hint' : undefined}
                        placeholder="you"
                        autoComplete="off"
                        autoCapitalize="none"
                        className="h-11 border-0 pl-0 text-foreground shadow-none focus-visible:ring-0"
                        value={draft.handle}
                        onValueChange={(value) => update({ handle: value })}
                      />
                    </div>
                    {handleIssue && (
                      <p id="handle-hint" className="text-sm text-destructive">
                        {handleIssue}
                      </p>
                    )}
                  </Field>
                  {(
                    [
                      ['name', 'Display name', PAGE_LIMITS.name, 'Your name'],
                      ['title', 'Job title', PAGE_LIMITS.title, 'e.g. Product designer'],
                      ['location', 'Location', PAGE_LIMITS.location, 'City or region'],
                    ] as const
                  ).map(([key, label, max, hint]) => (
                    <Field key={key}>
                      <FieldLabel htmlFor={key}>{label}</FieldLabel>
                      <LimitedInput
                        counterAbove
                        limit={max}
                        id={key}
                        placeholder={hint}
                        className="h-11"
                        value={draft[key]}
                        onValueChange={(value) => update({ [key]: value })}
                      />
                    </Field>
                  ))}
                  <BioEditor value={draft} change={update} />
                </FieldGroup>
              </TabsContent>
              <TabsContent value="links">
                <Links
                  draft={draft}
                  update={update}
                  thumbnails={thumbnails}
                  onThumbnail={({ id, url }) =>
                    setThumbnails((current) => ({ ...current, [id]: url }))
                  }
                />
              </TabsContent>
              <TabsContent value="style">
                <PageStyle draft={draft} update={update} />
              </TabsContent>
              <TabsContent value="work">
                <WorkPicker
                  selected={cards}
                  change={(next) => {
                    setCards(next);
                    update({ work: next.map(({ id, kind }) => ({ id, kind })) });
                  }}
                />
              </TabsContent>
            </div>
          </Tabs>
          {!insights && (
            <>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
                <span role={live ? undefined : 'status'}>
                  {live && !dirty && !busy ? (
                    <Saved>{changed ? 'Saved privately' : 'Published'}</Saved>
                  ) : (
                    saveStatus
                  )}
                </span>
                <Button
                  variant="ghost"
                  className="h-11"
                  disabled={busy || (!dirty && !!record.draft)}
                  onClick={() => void save('draft')}
                >
                  Save draft
                </Button>
              </div>
              <Button
                variant="outline"
                ref={quickPreview}
                className="mt-2 h-11 w-full scroll-mb-5 rounded-xl min-[1100px]:hidden"
                onClick={() => {
                  returnToEditor.current = true;
                  setPreview(true);
                }}
              >
                <Eye /> Preview page
              </Button>
            </>
          )}
        </div>
        {!insights && (
          <div className={cn('min-w-0', !preview && 'sticky top-6 hidden min-[1100px]:block')}>
            {!preview && (
              <div className="mb-5 flex h-12 items-center justify-center gap-2 text-muted-foreground text-sm">
                <Smartphone size={16} />
                Draft preview
              </div>
            )}
            <div
              className={cn(
                'mx-auto overflow-hidden rounded-[2rem] border bg-card shadow-lg',
                !preview && 'max-w-[412px] border-[6px] border-card ring-1 ring-border',
              )}
            >
              <div className={cn(!preview && 'max-h-[calc(100dvh-215px)] overflow-y-auto')}>
                <div inert={!preview}>
                  <Profile key={preview ? 'full' : 'phone'} page={page} preview />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      {dialog && (
        <Dialog
          open
          onOpenChange={() => {
            if (!busy) setDialog(undefined);
          }}
        >
          <DialogContent className="max-h-[92dvh] overflow-y-auto" showCloseButton={!busy}>
            <DialogTitle>
              {dialog === 'unpublish'
                ? 'Unpublish page?'
                : live
                  ? 'Publish your changes?'
                  : 'Publish your page?'}
            </DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {dialog === 'unpublish' ? (
                'The public link will stop working. Your private draft and username will be kept.'
              ) : (
                <>
                  Anyone can find{' '}
                  <strong>
                    {host}/@{draft.handle}
                  </strong>{' '}
                  and see your profile and visible links.{' '}
                  {cards.length > 0 &&
                    'Featured work includes current drawings and future edits. Collections include all their current boards. Cloning follows your sharing settings.'}{' '}
                  {cards.some((card) => card.allowCloning) && (
                    <strong>
                      Signed-in visitors can clone the items where you’ve enabled cloning.{' '}
                    </strong>
                  )}
                  {live &&
                    live !== draft.handle &&
                    'Your old link will stop working and the old username will become available.'}
                </>
              )}
            </DialogDescription>
            <DialogFooter>
              <Button
                className="h-11"
                disabled={busy}
                variant="ghost"
                onClick={() => setDialog(undefined)}
              >
                Cancel
              </Button>
              <Button className="h-11" disabled={busy} onClick={() => void save(dialog)}>
                {busy && <Spinner />}
                {dialog === 'unpublish' ? 'Unpublish page' : 'Publish page'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
