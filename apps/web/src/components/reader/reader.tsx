'use client';

import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import {
  DOC,
  type DocumentMeta,
  type Presence,
  type ReaderBookmark,
  type ReaderMark,
  type ReaderPosition,
} from '@mentroo/shared';
import {
  Bookmark,
  BookOpen,
  Brush,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Highlighter,
  ImagePlus,
  Library as LibraryIcon,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  MousePointer2,
  PanelLeft,
  PenLine,
  Rows3,
  Scissors,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { toast } from 'sonner';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { LaserIcon } from '@/components/board/tool-dock';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { loadBoardPdf } from '@/lib/pdf';
import type { PresenceSync } from '@/lib/presence';
import { cn } from '@/lib/utils';
import { Contents, type ContentsTab } from './contents';
import { copyToBoard } from './copy-to-board';
import { Library } from './library';
import { type Laser, PdfPage, type ReaderTool, type Size } from './pdf-page';
import { lastDocument, lastPage, savePage } from './progress';
import { useYMap } from './use-ymap';

export type ReaderLayout = 'side' | 'full';

/** Changes made here, so Ctrl/⌘+Z undoes your own marks and not other people's. */
const MINE = Symbol('reader');

const COLORS = [
  { name: 'Yellow', value: '#facc15' },
  { name: 'Green', value: '#4ade80' },
  { name: 'Blue', value: '#60a5fa' },
  { name: 'Pink', value: '#f472b6' },
  { name: 'Red', value: '#ef4444' },
  { name: 'Ink', value: '#15181e' },
] as const;

const TOOLS: { tool: ReaderTool; label: string; key: string; marks?: boolean }[] = [
  { tool: 'select', label: 'Select text', key: 'v' },
  { tool: 'highlight', label: 'Highlighter: select text to mark it', key: 'h', marks: true },
  { tool: 'pen', label: 'Pen', key: 'p', marks: true },
  { tool: 'marker', label: 'Marker', key: 'm', marks: true },
  { tool: 'eraser', label: 'Eraser', key: 'e', marks: true },
  { tool: 'laser', label: 'Laser pointer', key: 'l' },
  { tool: 'snip', label: 'Copy part of a page to the board', key: 's', marks: true },
];

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const GAP = 16;
const LETTER: Size = { w: 612, h: 792 };

const MODE_KEY = 'mentroo:reader-mode';

/** Everyone's presence on the board, as React state (batched to a frame). */
function useAwarenessStates(awareness: Awareness | null) {
  const store = useMemo(() => {
    let version = 0;
    return {
      subscribe: (cb: () => void) => {
        if (!awareness) return () => {};
        let frame = 0;
        const on = () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            version++;
            cb();
          });
        };
        awareness.on('change', on);
        return () => {
          awareness.off('change', on);
          cancelAnimationFrame(frame);
        };
      },
      get: () => version,
    };
  }, [awareness]);
  const version = useSyncExternalStore(store.subscribe, store.get, store.get);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version marks a change
  return useMemo(
    () => (awareness?.getStates() ?? new Map()) as Map<number, Partial<Presence>>,
    [awareness, version],
  );
}

/**
 * The page the person you follow is reading (someone you chose in People, or the host while
 * they present). The board opens the reader to it, and turns pages with them.
 */
export function useLeaderReading(awareness: Awareness | null, presence: PresenceSync | null) {
  const states = useAwarenessStates(awareness);
  const leader = presence?.followingId ?? null;
  const reading = leader === null ? null : (states.get(leader)?.reading ?? null);
  const doc = reading?.doc;
  const page = reading?.page;
  return useMemo(
    () => (doc && page ? { doc, page, leader: leader as number } : null),
    [doc, page, leader],
  );
}

export interface ReaderProps {
  boardId: string;
  doc: Y.Doc;
  meId: string;
  isOwner: boolean;
  canDraw: boolean;
  awareness: Awareness | null;
  presence: PresenceSync | null;
  excalidraw: ExcalidrawImperativeAPI | null;
  layout: ReaderLayout;
  /** Phones: always full screen, no side by side. */
  mobile: boolean;
  /** Who you follow is reading this. */
  leader: { doc: string; page: number } | null;
  /** Open this PDF first (from a link or the board's menu). */
  initialDocument?: string | null;
  onLayout: (layout: ReaderLayout) => void;
  onClose: () => void;
}

/**
 * Reading PDFs together, beside the board or over it. The board's PDFs, then the one you open:
 * pages, marks, bookmarks, and everyone's lasers.
 */
export function Reader(props: ReaderProps) {
  const { boardId, doc, leader, initialDocument } = props;
  const documents = useYMap<DocumentMeta>(doc, DOC.documents);
  const [documentId, setDocumentId] = useState<string | null>(() => {
    const ids = new Set(doc.getMap(DOC.documents).keys());
    const want = leader?.doc ?? initialDocument ?? lastDocument(boardId);
    return want && ids.has(want) ? want : null;
  });

  // Follow whoever you follow into the PDF they're reading.
  useEffect(() => {
    if (leader && leader.doc !== documentId && documents.some(([id]) => id === leader.doc))
      setDocumentId(leader.doc);
  }, [leader, documentId, documents]);

  const meta = documents.find(([id]) => id === documentId)?.[1];
  // Removed while open (by someone else): back to the list.
  useEffect(() => {
    if (documentId && documents.length && !meta) setDocumentId(null);
  }, [documentId, documents, meta]);

  if (!documentId || !meta)
    return (
      <Shell {...props} title="PDFs">
        <Library
          boardId={boardId}
          doc={doc}
          meId={props.meId}
          isOwner={props.isOwner}
          canDraw={props.canDraw}
          onOpen={setDocumentId}
        />
      </Shell>
    );

  return (
    <DocumentView
      key={documentId}
      {...props}
      documentId={documentId}
      meta={meta}
      onLibrary={() => setDocumentId(null)}
    />
  );
}

/** The frame around the reader: its own header, then the content. */
function Shell({
  title,
  layout,
  mobile,
  onLayout,
  onClose,
  left,
  right,
  children,
}: ReaderProps & {
  title: React.ReactNode;
  left?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
        {left}
        <div className="min-w-0 flex-1 truncate px-1 font-medium text-sm">{title}</div>
        {right}
        {!mobile && (
          <IconButton
            label={layout === 'full' ? 'Read beside the board' : 'Read full screen'}
            onClick={() => onLayout(layout === 'full' ? 'side' : 'full')}
          >
            {layout === 'full' ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
        )}
        <IconButton label="Close the reader" onClick={onClose}>
          <X />
        </IconButton>
      </header>
      {children}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  active,
  disabled,
  children,
  side = 'bottom',
}: {
  label: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  side?: 'top' | 'bottom';
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={active ? 'secondary' : 'ghost'}
          size="icon-sm"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

function DocumentView(
  props: ReaderProps & { documentId: string; meta: DocumentMeta; onLibrary: () => void },
) {
  const {
    boardId,
    doc,
    meId,
    isOwner,
    canDraw,
    awareness,
    presence,
    excalidraw,
    layout,
    mobile,
    leader,
    documentId,
    meta,
    onLayout,
    onLibrary,
  } = props;

  /* ------------------------------------------------------------ the PDF */

  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    void attempt;
    let cancelled = false;
    setFailed(false);
    loadBoardPdf(boardId, documentId).then(
      (p) => !cancelled && setPdf(p),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [boardId, documentId, attempt]);
  const pages = pdf?.numPages ?? meta.pages;
  const pageNumbers = useMemo(() => Array.from({ length: pages }, (_, i) => i + 1), [pages]);

  const [sizes, setSizes] = useState<Record<number, Size>>({});
  const onSize = useCallback(
    (n: number, s: Size) =>
      setSizes((all) => (all[n]?.w === s.w && all[n]?.h === s.h ? all : { ...all, [n]: s })),
    [],
  );
  // The first page's size stands in for pages not loaded yet (most books are uniform).
  useEffect(() => {
    if (!pdf) return;
    void pdf.getPage(1).then((p) => {
      const v = p.getViewport({ scale: 1 });
      onSize(1, { w: v.width, h: v.height });
    });
  }, [pdf, onSize]);
  const base = sizes[1] ?? LETTER;
  const sizeOf = useCallback((n: number) => sizes[n] ?? base, [sizes, base]);

  /* ------------------------------------------------------------ how it's shown */

  const [mode, setModeState] = useState<'scroll' | 'pages'>(() =>
    typeof localStorage !== 'undefined' && localStorage.getItem(MODE_KEY) === 'pages'
      ? 'pages'
      : 'scroll',
  );
  const setMode = (m: 'scroll' | 'pages') => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
  };
  const [zoom, setZoom] = useState(1);
  const [contents, setContents] = useState<ContentsTab | null>(
    layout === 'full' && !mobile ? 'pages' : null,
  );
  const [query, setQuery] = useState('');
  const [tool, setTool] = useState<ReaderTool>('select');
  const [colors, setColors] = useState({ highlight: '#facc15', pen: '#15181e', marker: '#facc15' });
  const colorKey = tool === 'pen' || tool === 'marker' || tool === 'highlight' ? tool : null;
  const color = colorKey ? colors[colorKey] : '#ef4444';

  const scroller = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const scrollRef = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el;
    setScrollEl(el);
  }, []);
  const [view, setView] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!scrollEl) return;
    const measure = () => setView({ w: scrollEl.clientWidth, h: scrollEl.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scrollEl);
    return () => ro.disconnect();
  }, [scrollEl]);

  const spread =
    mode === 'pages' && layout === 'full' && !mobile && pages > 1 && view.w > view.h * 1.3;
  const fit = useMemo(() => {
    if (!view.w) return 1;
    const pad = mobile ? 16 : 48;
    if (mode === 'scroll') return Math.max(0.1, (view.w - pad) / base.w);
    const w = spread ? base.w * 2 + GAP : base.w;
    return Math.max(0.1, Math.min((view.w - pad) / w, (view.h - 104) / base.h));
  }, [view, base, mode, spread, mobile]);
  const scale = fit * zoom;

  // Scroll mode: where each page starts.
  const offsets = useMemo(() => {
    const out: number[] = [];
    let y = GAP;
    for (let n = 1; n <= pages; n++) {
      out.push(y);
      y += sizeOf(n).h * scale + GAP;
    }
    out.push(y + 80); // room for the toolbar under the last page
    return out;
  }, [pages, sizeOf, scale]);

  /* ------------------------------------------------------------ where you are */

  const [page, setPage] = useState(() =>
    Math.min(leader?.doc === documentId ? leader.page : lastPage(boardId, documentId), meta.pages),
  );
  const [scrollTop, setScrollTop] = useState(0);
  const frac = useRef(0);
  const programmatic = useRef(false);
  const turn = useRef<'next' | 'prev'>('next');

  const scrollToPage = useCallback(
    (n: number, within = 0) => {
      const el = scroller.current;
      if (!el) return;
      programmatic.current = true;
      el.scrollTop = (offsets[n - 1] ?? 0) - GAP / 2 + within * sizeOf(n).h * scale;
      setScrollTop(el.scrollTop);
      requestAnimationFrame(() => {
        programmatic.current = false;
      });
    },
    [offsets, sizeOf, scale],
  );

  /** Go to a page. `you`: you turned it yourself (which stops following someone else). */
  const goTo = useCallback(
    (n: number, you = true) => {
      const target = Math.max(1, Math.min(pages, n));
      if (you && leader && presence?.followingId != null) presence.follow(null);
      turn.current = target >= page ? 'next' : 'prev';
      setPage(target);
      if (mode === 'scroll') scrollToPage(target);
    },
    [pages, page, mode, scrollToPage, leader, presence],
  );

  // Open where you left off (or where the person you follow is).
  const placed = useRef(false);
  useLayoutEffect(() => {
    // Once the pages are there to scroll to.
    if (placed.current || !view.h || !pdf || mode !== 'scroll') return;
    placed.current = true;
    scrollToPage(page);
  }, [view.h, pdf, mode, page, scrollToPage]);

  // Switching modes or zooming keeps you on the same spot of the same page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the layout changes
  useLayoutEffect(() => {
    if (mode === 'scroll' && placed.current) scrollToPage(page, frac.current);
  }, [mode, scale]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el || mode !== 'scroll') return;
    setScrollTop(el.scrollTop);
    const probe = el.scrollTop + el.clientHeight * 0.3;
    let lo = 0;
    let hi = pages - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((offsets[mid] ?? 0) <= probe) lo = mid;
      else hi = mid - 1;
    }
    const n = lo + 1;
    frac.current = Math.max(0, (el.scrollTop - (offsets[lo] ?? 0)) / (sizeOf(n).h * scale));
    if (n !== page) {
      setPage(n);
      if (!programmatic.current && leader && presence?.followingId != null) presence.follow(null);
    }
  };

  // Follow the leader's page turns.
  useEffect(() => {
    if (!leader || leader.doc !== documentId || leader.page === page) return;
    goTo(leader.page, false);
  }, [leader, documentId, page, goTo]);

  // Remember the place; tell everyone where you are; the host's place goes into recordings.
  useEffect(() => {
    savePage(boardId, documentId, page);
    awareness?.setLocalStateField('reading', { doc: documentId, page });
  }, [awareness, boardId, documentId, page]);
  useEffect(
    () => () => {
      awareness?.setLocalStateField('reading', null);
      awareness?.setLocalStateField('readerLaser', null);
    },
    [awareness],
  );
  useEffect(() => {
    if (!isOwner) return;
    const t = setTimeout(
      () =>
        doc.getMap<ReaderPosition>(DOC.reading).set('host', {
          doc: documentId,
          page,
          open: true,
          full: layout === 'full',
        }),
      400,
    );
    return () => clearTimeout(t);
  }, [isOwner, doc, documentId, page, layout]);
  useEffect(() => {
    if (!isOwner) return;
    const map = doc.getMap<ReaderPosition>(DOC.reading);
    return () => {
      const at = map.get('host');
      if (at?.open) map.set('host', { ...at, open: false });
    };
  }, [isOwner, doc]);

  /* ------------------------------------------------------------ marks and bookmarks */

  const marksMap = useMemo(() => doc.getMap<ReaderMark>(DOC.marks), [doc]);
  const allMarks = useYMap<ReaderMark>(doc, DOC.marks);
  const marksByPage = useMemo(() => {
    const m = new Map<number, [string, ReaderMark][]>();
    for (const e of allMarks) {
      if (e[1].doc !== documentId) continue;
      const list = m.get(e[1].page);
      if (list) list.push(e);
      else m.set(e[1].page, [e]);
    }
    for (const list of m.values()) list.sort((a, b) => a[1].at - b[1].at);
    return m;
  }, [allMarks, documentId]);
  const undo = useMemo(
    () => new Y.UndoManager(marksMap, { trackedOrigins: new Set([MINE]), captureTimeout: 0 }),
    [marksMap],
  );
  useEffect(() => () => undo.destroy(), [undo]);

  const addMark = useCallback(
    (n: number) => (m: Pick<ReaderMark, 'kind' | 'color' | 'width' | 'rects' | 'points'>) =>
      doc.transact(
        () =>
          marksMap.set(crypto.randomUUID(), {
            ...m,
            doc: documentId,
            page: n,
            by: meId,
            at: Date.now(),
          }),
        MINE,
      ),
    [doc, marksMap, documentId, meId],
  );
  const removeMarks = useCallback(
    (ids: string[]) =>
      doc.transact(() => {
        for (const id of ids) marksMap.delete(id);
      }, MINE),
    [doc, marksMap],
  );

  const bookmarksMap = useMemo(() => doc.getMap<ReaderBookmark>(DOC.bookmarks), [doc]);
  const bookmarks = useYMap<ReaderBookmark>(doc, DOC.bookmarks)
    .filter(([, b]) => b.doc === documentId)
    .sort((a, b) => a[1].page - b[1].page);
  const shown = spread ? [page, page + 1].filter((n) => n <= pages) : [page];
  const bookmarkHere = bookmarks.find(([, b]) => shown.includes(b.page));
  const toggleBookmark = () => {
    if (bookmarkHere) bookmarksMap.delete(bookmarkHere[0]);
    else {
      bookmarksMap.set(crypto.randomUUID(), {
        doc: documentId,
        page,
        name: `Page ${page}`,
        by: meId,
        at: Date.now(),
      });
      toast.message(`Bookmarked page ${page}`, {
        description: 'Name it in Bookmarks, in the contents on the left.',
        action: { label: 'Bookmarks', onClick: () => setContents('bookmarks') },
      });
    }
  };

  /* ------------------------------------------------------------ lasers */

  const states = useAwarenessStates(awareness);
  const [myLaser, setMyLaser] = useState<{ page: number; x: number; y: number } | null>(null);
  const lastSent = useRef(0);
  const laserTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendLaser = useCallback(
    (at: { page: number; x: number; y: number } | null) => {
      setMyLaser(at);
      if (laserTimer.current) clearTimeout(laserTimer.current);
      const send = () => {
        lastSent.current = Date.now();
        awareness?.setLocalStateField('readerLaser', at && { doc: documentId, ...at });
      };
      // About 25 a second, and always the last position.
      const wait = 40 - (Date.now() - lastSent.current);
      if (!at || wait <= 0) send();
      else laserTimer.current = setTimeout(send, wait);
    },
    [awareness, documentId],
  );
  useEffect(() => {
    if (tool !== 'laser') sendLaser(null);
  }, [tool, sendLaser]);
  const lasersOn = (n: number): Laser[] => {
    const out: Laser[] = [];
    for (const [id, s] of states) {
      if (id === awareness?.clientID) continue;
      const l = s.readerLaser;
      if (l && l.doc === documentId && l.page === n)
        out.push({ id, color: s.user?.color ?? '#ef4444', x: l.x, y: l.y });
    }
    if (myLaser?.page === n) out.push({ id: -1, color: '#ef4444', x: myLaser.x, y: myLaser.y });
    return out;
  };
  const readers = useMemo(() => {
    let n = 0;
    for (const [id, s] of states)
      if (id !== awareness?.clientID && s.reading?.doc === documentId) n++;
    return n;
  }, [states, awareness, documentId]);

  /* ------------------------------------------------------------ copy to the board */

  const copy = async (n: number, region?: { x: number; y: number; w: number; h: number }) => {
    if (!excalidraw || !pdf) return;
    const id = toast.loading(region ? 'Copying to the board…' : `Copying page ${n} to the board…`);
    try {
      await copyToBoard(
        excalidraw,
        pdf,
        n,
        region,
        (marksByPage.get(n) ?? []).map(([, m]) => m),
      );
      toast.success(region ? 'Copied to the board' : `Page ${n} is on the board`, {
        id,
        ...(layout === 'full' && {
          action: { label: 'Show', onClick: () => onLayout('side') },
        }),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not copy it.', { id });
    }
  };

  /* ------------------------------------------------------------ keys */

  const root = useRef<HTMLDivElement>(null);
  const step = spread ? 2 : 1;
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    // The board's shortcuts stay on the board.
    e.stopPropagation();
    if (t.closest('input, textarea, [contenteditable="true"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) undo.redo();
      else undo.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setContents('search');
      return;
    }
    if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      setZoom((z) => ZOOMS.find((v) => v > z) ?? z);
      return;
    }
    if (mod && e.key === '-') {
      e.preventDefault();
      setZoom((z) => [...ZOOMS].reverse().find((v) => v < z) ?? z);
      return;
    }
    if (mod && e.key === '0') {
      e.preventDefault();
      setZoom(1);
      return;
    }
    if (mod || e.altKey) return;
    const next = () => goTo(page + step);
    const prev = () => goTo(page - step);
    const keys = new Map<string, () => void>([
      ['PageDown', next],
      ['PageUp', prev],
      ['Home', () => goTo(1)],
      ['End', () => goTo(pages)],
      ['Escape', () => setTool('select')],
    ]);
    if (mode === 'pages')
      for (const [k, run] of [
        ['ArrowRight', next],
        ['ArrowDown', next],
        [' ', next],
        ['ArrowLeft', prev],
        ['ArrowUp', prev],
      ] as const)
        keys.set(k, run);
    // Space on a focused button presses it.
    if (e.key === ' ' && t.closest('button')) return;
    const run = keys.get(e.key);
    if (run) {
      e.preventDefault();
      run();
      return;
    }
    const pick = TOOLS.find((x) => x.key === e.key.toLowerCase());
    if (pick && (canDraw || !pick.marks)) setTool(pick.tool);
  };

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms the pages, not the browser.
  useEffect(() => {
    const el = scrollEl;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(4, Math.max(0.5, z * Math.exp(-e.deltaY * 0.01))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scrollEl]);

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  // Swipe to turn a page (touch, in Pages mode).
  const swipe = useRef<{ x: number; y: number } | null>(null);

  /* ------------------------------------------------------------ the pages */

  const pageProps = (n: number) => ({
    pdf: pdf as PDFDocumentProxy,
    number: n,
    scale,
    size: sizeOf(n),
    marks: marksByPage.get(n) ?? [],
    tool: canDraw || tool === 'select' || tool === 'laser' ? tool : 'select',
    color,
    query: contents === 'search' ? query : undefined,
    lasers: lasersOn(n),
    onSize,
    onAdd: canDraw ? addMark(n) : undefined,
    onRemove: canDraw ? removeMarks : undefined,
    onLaser: (at: { x: number; y: number } | null) => sendLaser(at && { page: n, ...at }),
    onSnip: canDraw
      ? (r: { x: number; y: number; w: number; h: number }) => {
          setTool('select');
          void copy(n, r);
        }
      : undefined,
  });

  let body: React.ReactNode = null;
  if (failed)
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-muted-foreground text-sm">This PDF couldn’t be opened.</p>
        <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)}>
          Try again
        </Button>
      </div>
    );
  else if (!pdf || !view.w)
    body = (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  else if (mode === 'scroll') {
    const top = scrollTop - view.h;
    const bottom = scrollTop + view.h * 2;
    body = (
      <div className="relative" style={{ height: offsets[pages] }}>
        {pageNumbers.map((n) => {
          const y = offsets[n - 1] ?? 0;
          const h = sizeOf(n).h * scale;
          if (y + h < top || y > bottom) return null;
          return (
            <div
              key={n}
              className="absolute left-0 flex w-full min-w-max justify-center px-2"
              style={{ top: y }}
            >
              <PdfPage {...pageProps(n)} visible />
            </div>
          );
        })}
      </div>
    );
  } else
    body = (
      <div
        className="flex min-h-full min-w-max items-center justify-center gap-4 px-2 pt-4 pb-24"
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' && tool === 'select')
            swipe.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 60 && Math.abs(e.clientY - s.y) < 60)
            goTo(page + (dx < 0 ? step : -step));
        }}
      >
        {shown.map((n) => (
          <PdfPage
            key={n}
            {...pageProps(n)}
            visible
            className={turn.current === 'next' ? 'reader-turn-next' : 'reader-turn-prev'}
          />
        ))}
      </div>
    );

  const zoomLabel = `${Math.round(zoom * 100)}%`;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard shortcuts for reading
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="h-full outline-none">
      <Shell
        {...props}
        title={
          <span className="flex items-center gap-2">
            <span className="truncate">{meta.name}</span>
            {readers > 0 && (
              <span className="shrink-0 rounded-full bg-secondary px-1.5 py-0.5 font-normal text-secondary-foreground text-xs">
                {readers} reading
              </span>
            )}
          </span>
        }
        left={
          <>
            <IconButton label="All PDFs on this board" onClick={onLibrary}>
              <LibraryIcon />
            </IconButton>
            <IconButton
              label={contents ? 'Hide contents' : 'Pages, search and bookmarks'}
              active={Boolean(contents)}
              onClick={() => setContents((c) => (c ? null : 'pages'))}
            >
              <PanelLeft />
            </IconButton>
          </>
        }
        right={
          <>
            {canDraw && (
              <IconButton
                label={bookmarkHere ? 'Remove bookmark' : 'Bookmark this page'}
                active={Boolean(bookmarkHere)}
                onClick={toggleBookmark}
              >
                <Bookmark className={cn(bookmarkHere && 'fill-current')} />
              </IconButton>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Reading options">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuRadioGroup
                  value={mode}
                  onValueChange={(v) => setMode(v as 'scroll' | 'pages')}
                >
                  <DropdownMenuRadioItem value="scroll">
                    <Rows3 /> Scroll through pages
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="pages">
                    <BookOpen /> Turn pages like a book
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                {canDraw && excalidraw && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => void copy(page)}>
                      <ImagePlus /> Copy page {page} to the board
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setTool('snip')}>
                      <Scissors /> Copy part of a page…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      >
        <div className="relative flex min-h-0 flex-1">
          {contents && pdf && (
            <Contents
              tab={contents}
              onTab={setContents}
              pdf={pdf}
              page={page}
              bookmarks={bookmarks}
              canEdit={canDraw}
              query={query}
              onQuery={setQuery}
              onGo={(n) => {
                goTo(n);
                if (mobile) setContents(null);
              }}
              onRename={(id, name) => {
                const b = bookmarksMap.get(id);
                if (b) bookmarksMap.set(id, { ...b, name });
              }}
              onRemove={(id) => bookmarksMap.delete(id)}
            />
          )}
          <div className="relative min-w-0 flex-1">
            <div
              ref={scrollRef}
              onScroll={onScroll}
              className="reader-scroll absolute inset-0 overflow-auto bg-muted/60"
            >
              {body}
            </div>
            {pdf && (
              <Toolbar
                tool={tool}
                onTool={setTool}
                canDraw={canDraw}
                color={colorKey ? color : null}
                onColor={(c) => colorKey && setColors((all) => ({ ...all, [colorKey]: c }))}
                page={page}
                pages={pages}
                onPage={(n) => goTo(n)}
                step={step}
                zoomLabel={zoomLabel}
                onZoomIn={() => setZoom((z) => ZOOMS.find((v) => v > z + 0.001) ?? z)}
                onZoomOut={() =>
                  setZoom((z) => [...ZOOMS].reverse().find((v) => v < z - 0.001) ?? z)
                }
                onZoomFit={() => setZoom(1)}
              />
            )}
          </div>
        </div>
      </Shell>
    </div>
  );
}

/** The reader's floating toolbar: tools and colours, the page, the zoom. */
function Toolbar({
  tool,
  onTool,
  canDraw,
  color,
  onColor,
  page,
  pages,
  onPage,
  step,
  zoomLabel,
  onZoomIn,
  onZoomOut,
  onZoomFit,
}: {
  tool: ReaderTool;
  onTool: (t: ReaderTool) => void;
  canDraw: boolean;
  color: string | null;
  onColor: (c: string) => void;
  page: number;
  pages: number;
  onPage: (n: number) => void;
  step: number;
  zoomLabel: string;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const icons: Record<ReaderTool, React.ReactNode> = {
    select: <MousePointer2 />,
    highlight: <Highlighter />,
    pen: <PenLine />,
    marker: <Brush />,
    eraser: <Eraser />,
    laser: <LaserIcon on={tool === 'laser'} />,
    snip: <Scissors />,
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-2">
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border bg-card/95 p-1 shadow-lg backdrop-blur">
        <fieldset className="flex items-center gap-0.5" aria-label="Reading tools">
          {TOOLS.filter((t) => canDraw || !t.marks).map((t) => (
            <IconButton
              key={t.tool}
              side="top"
              label={`${t.label} (${t.key.toUpperCase()})`}
              active={tool === t.tool}
              onClick={() => onTool(t.tool)}
            >
              {icons[t.tool]}
            </IconButton>
          ))}
        </fieldset>
        {color && (
          <>
            <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />
            <fieldset className="flex items-center gap-1 px-0.5" aria-label="Colour">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={c.name}
                  aria-pressed={c.value === color}
                  title={c.name}
                  onClick={() => onColor(c.value)}
                  className={cn(
                    'size-5 rounded-full border border-black/15 ring-offset-2 ring-offset-card transition-transform hover:scale-110 dark:border-white/25',
                    c.value === color && 'ring-2 ring-foreground/70',
                  )}
                  style={{ background: c.value }}
                />
              ))}
            </fieldset>
          </>
        )}
        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />
        <div className="flex items-center gap-0.5">
          <IconButton
            side="top"
            label="Previous page"
            disabled={page <= 1}
            onClick={() => onPage(page - step)}
          >
            <ChevronLeft />
          </IconButton>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(typed);
              if (Number.isFinite(n)) onPage(n);
              setTyped(null);
              (document.activeElement as HTMLElement | null)?.blur();
            }}
            className="flex items-center gap-1 text-muted-foreground text-xs tabular-nums"
          >
            <input
              aria-label="Page"
              inputMode="numeric"
              value={typed ?? String(page)}
              onFocus={(e) => {
                setTyped(String(page));
                e.target.select();
              }}
              onBlur={() => setTyped(null)}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
              className="h-7 rounded-md border bg-background text-center text-foreground text-xs outline-none focus:ring-2 focus:ring-ring"
              style={{ width: `${String(pages).length + 2.5}ch` }}
            />
            / {pages}
          </form>
          <IconButton
            side="top"
            label="Next page"
            disabled={page >= pages}
            onClick={() => onPage(page + step)}
          >
            <ChevronRight />
          </IconButton>
        </div>
        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />
        <div className="flex items-center gap-0.5">
          <IconButton side="top" label="Zoom out (Ctrl/⌘ −)" onClick={onZoomOut}>
            <ZoomOut />
          </IconButton>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onZoomFit}
                className="h-7 min-w-11 rounded-md px-1 text-muted-foreground text-xs tabular-nums hover:bg-accent hover:text-foreground"
              >
                {zoomLabel}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">Fit (Ctrl/⌘ 0)</TooltipContent>
          </Tooltip>
          <IconButton side="top" label="Zoom in (Ctrl/⌘ +)" onClick={onZoomIn}>
            <ZoomIn />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
