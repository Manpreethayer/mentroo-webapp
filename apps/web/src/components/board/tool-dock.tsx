'use client';

import { CaptureUpdateAction, useDevice } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import {
  Check,
  ChevronLeft,
  ChevronUp,
  Circle,
  Diamond,
  Ellipsis,
  Frame,
  Globe,
  Hand,
  ImagePlus,
  Lock,
  LockOpen,
  type LucideIcon,
  Minus,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Plus,
  SlidersHorizontal,
  Square,
  Type,
  Workflow,
} from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { EraserArt, MarkerArt, PenArt } from './pens';

type ToolType = AppState['activeTool']['type'];
type PenKind = 'pen' | 'marker';

const SHAPES: { type: ToolType; label: string; key: string; icon: LucideIcon }[] = [
  { type: 'rectangle', label: 'Rectangle', key: 'R', icon: Square },
  { type: 'diamond', label: 'Diamond', key: 'D', icon: Diamond },
  { type: 'ellipse', label: 'Ellipse', key: 'O', icon: Circle },
  { type: 'arrow', label: 'Arrow', key: 'A', icon: MoveUpRight },
  { type: 'line', label: 'Line', key: 'L', icon: Minus },
  { type: 'frame', label: 'Frame (a slide)', key: 'F', icon: Frame },
];

/** Tools with nothing in the style panel (it shows for a selection or the other tools). */
const UNSTYLED: ToolType[] = [
  'selection',
  'hand',
  'laser',
  'eraser',
  'image',
  'embeddable',
  'frame',
];

const INKLESS: ToolType[] = ['laser', 'eraser', 'hand', 'image'];

/** Excalidraw's own colours, so they read well on the canvas in both themes. */
const QUICK = ['#1e1e1e', '#e03131', '#1971c2', '#2f9e44', '#f08c00'];
const PALETTE = [
  '#1e1e1e',
  '#495057',
  '#868e96',
  '#e03131',
  '#c2255c',
  '#9c36b5',
  '#6741d9',
  '#3b5bdb',
  '#1971c2',
  '#0c8599',
  '#099268',
  '#2f9e44',
  '#66a80f',
  '#f08c00',
  '#e8590c',
];

/**
 * A colour as Excalidraw's dark canvas shows it (it inverts the light canvas with
 * `invert(93%) hue-rotate(180deg)`), worked out once per colour with a 1px canvas.
 */
const shown = new Map<string, string>();
function asOnCanvas(color: string, dark: boolean) {
  if (!dark) return color;
  const hit = shown.get(color);
  if (hit) return hit;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return color;
  ctx.filter = 'invert(93%) hue-rotate(180deg)';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  const out = `rgb(${r}, ${g}, ${b})`;
  shown.set(color, out);
  return out;
}

/** A fine pen; a broad, see-through marker; shapes and text go back to the normal look. */
const STYLE: Record<PenKind | 'other', { strokeWidth: number; opacity: number }> = {
  pen: { strokeWidth: 1, opacity: 100 },
  marker: { strokeWidth: 4, opacity: 35 },
  other: { strokeWidth: 2, opacity: 100 },
};

/**
 * Mentroo's drawing dock, in place of Excalidraw's toolbar (hidden with CSS). It drives Excalidraw
 * through its public API (`setActiveTool`, `updateScene`) and follows its state, so keyboard
 * shortcuts keep working and the dock always shows the tool in use. Rendered as a child of
 * <Excalidraw> to know the phone layout.
 */
export function ToolDock({
  excalidraw,
  canDraw,
  dark,
}: {
  excalidraw: ExcalidrawImperativeAPI | null;
  canDraw: boolean;
  dark: boolean;
}) {
  const device = useDevice();
  const mobile = device.editor.isMobile;
  const [tool, setTool] = useState<ToolType>('selection');
  const [pen, setPen] = useState<PenKind>('pen');
  const [color, setColor] = useState('#1e1e1e');
  const [shape, setShape] = useState(SHAPES[0] as (typeof SHAPES)[number]);
  const [locked, setLocked] = useState(false);
  // The style panel: a drawer on the left edge with a pull tab (StyleToggle, globals.css). It
  // opens whenever you pick a tool or select something new; closing it only hides it for now.
  const [styleOpen, setStyleOpen] = useState(true);
  const lastSelection = useRef('');
  /** Something to style right now: a selection, or a tool that draws with a style. */
  const [stylable, setStylable] = useState(false);
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.board-canvas');
    if (!root) return;
    if (styleOpen) root.dataset.stylePanel = 'open';
    else delete root.dataset.stylePanel;
    // How far the drawer and its tab reach in, so the call panel can sit beside them.
    const drawer = canDraw && !mobile && stylable ? (styleOpen ? '15.75rem' : '1.75rem') : '0px';
    root.style.setProperty('--drawer-w', drawer);
  }, [styleOpen, stylable, canDraw, mobile]);
  const toggleStyle = () => setStyleOpen((open) => !open);
  /** Mermaid was picked in the More menu: open it once the menu has let go of focus. */
  const mermaidNext = useRef(false);
  const [pen2, setPen2] = useState({ detected: false, only: false });
  // Each pen keeps its own ink, and shapes and text theirs.
  const inks = useRef<Record<PenKind | 'other', string>>({
    pen: '#1e1e1e',
    marker: '#f08c00',
    other: '#1e1e1e',
  });
  const lastTool = useRef<ToolType>('selection');
  /** The next tool change came from the dock (which sets the look itself). */
  const fromDock = useRef(false);

  const applyLook = useCallback(
    (kind: PenKind | 'other') => {
      if (!excalidraw) return;
      excalidraw.updateScene({
        appState: {
          currentItemStrokeWidth: STYLE[kind].strokeWidth,
          currentItemOpacity: STYLE[kind].opacity,
          currentItemStrokeColor: inks.current[kind],
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    },
    [excalidraw],
  );

  useEffect(() => {
    if (!excalidraw) return;
    return excalidraw.onChange((_elements, appState) => {
      const t = appState.activeTool.type;
      const prev = lastTool.current;
      lastTool.current = t;
      const selection = Object.keys(appState.selectedElementIds).sort().join();
      if (
        (prev !== t && !UNSTYLED.includes(t)) ||
        (selection && selection !== lastSelection.current)
      )
        setStyleOpen(true);
      lastSelection.current = selection;
      // Tools also change from the keyboard (P, R, T…). Keep each tool's look either way: the
      // marker's thick, see-through ink must not carry over to the next rectangle.
      if (prev !== t && !fromDock.current) {
        if (t === 'freedraw') applyLook('pen');
        else if (prev === 'freedraw') applyLook('other');
      }
      fromDock.current = false;
      // Colour changes made in Excalidraw's own panel belong to the tool in use.
      if (t === 'freedraw')
        inks.current[appState.currentItemOpacity < 100 ? 'marker' : 'pen'] =
          appState.currentItemStrokeColor;
      else if (prev === t) inks.current.other = appState.currentItemStrokeColor;
      setTool(t);
      setStylable(Object.keys(appState.selectedElementIds).length > 0 || !UNSTYLED.includes(t));
      setLocked(appState.activeTool.locked);
      setPen2((p) =>
        p.detected === appState.penDetected && p.only === appState.penMode
          ? p
          : { detected: appState.penDetected, only: appState.penMode },
      );
      setColor(appState.currentItemStrokeColor);
      if (t === 'freedraw') setPen(appState.currentItemOpacity < 100 ? 'marker' : 'pen');
      const s = SHAPES.find((x) => x.type === t);
      if (s) setShape(s);
    });
  }, [excalidraw, applyLook]);

  const choose = useCallback(
    (next: ToolType, kind?: PenKind) => {
      if (!excalidraw) return;
      if (kind) applyLook(kind);
      else if (excalidraw.getAppState().activeTool.type === 'freedraw') applyLook('other');
      fromDock.current = true;
      excalidraw.setActiveTool({ type: next } as Parameters<typeof excalidraw.setActiveTool>[0]);
      if (kind) setPen(kind);
      if (!UNSTYLED.includes(next)) setStyleOpen(true);
    },
    [excalidraw, applyLook],
  );

  /**
   * The padlock, as in Excalidraw: locked, a tool stays on after each use (and stays locked
   * across tools); unlocking goes back to Select. Q does the same from the keyboard.
   */
  const toggleLock = () => {
    if (!excalidraw) return;
    const { type } = excalidraw.getAppState().activeTool;
    excalidraw.setActiveTool({
      type: locked ? 'selection' : type,
      locked: !locked,
    } as Parameters<typeof excalidraw.setActiveTool>[0]);
  };

  const openMermaid = () => {
    excalidraw?.updateScene({
      appState: { openDialog: { name: 'ttd', tab: 'mermaid' } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    // Excalidraw doesn't focus it, so Escape (its only close on desktop) would do nothing.
    let tries = 0;
    const focusBox = () => {
      const box = document.querySelector<HTMLElement>('.ttd-dialog textarea');
      if (box) box.focus();
      else if (++tries < 20) window.setTimeout(focusBox, 50);
    };
    window.setTimeout(focusBox, 0);
  };

  const setPenOnly = (only: boolean) =>
    excalidraw?.updateScene({
      appState: { penMode: only, penDetected: true },
      captureUpdate: CaptureUpdateAction.NEVER,
    });

  const pick = useCallback(
    (c: string) => {
      if (!excalidraw) return;
      const state = excalidraw.getAppState();
      inks.current[state.activeTool.type === 'freedraw' ? pen : 'other'] = c;
      excalidraw.updateScene({
        appState: { currentItemStrokeColor: c },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      // With something selected, recolour it too (undoable), as Excalidraw's panel would.
      const selected = state.selectedElementIds;
      if (Object.keys(selected).length) {
        const elements = excalidraw.getSceneElementsIncludingDeleted().map((el) =>
          selected[el.id] && !el.isDeleted
            ? ({
                ...el,
                strokeColor: c,
                version: el.version + 1,
                versionNonce: Math.floor(Math.random() * 2 ** 31),
                updated: Date.now(),
              } as ExcalidrawElement)
            : el,
        );
        excalidraw.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      }
    },
    [excalidraw, pen],
  );

  if (!excalidraw) return null;

  // Each colour as it will look on the canvas (dark mode inverts it).
  const swatchStyle = (c: string): CSSProperties => ({ background: asOnCanvas(c, dark) });

  const drawing = tool === 'freedraw';
  const ShapeIcon = shape.icon;
  const shapeActive = SHAPES.some((s) => s.type === tool);
  // Tools that draw nothing coloured. The colours stay put (so the dock doesn't shift under
  // the pointer) but fade out and stop taking clicks.
  const inkless = INKLESS.includes(tool);

  const shapeList = (
    <DropdownMenuContent side="top" align="center" className="min-w-44">
      {SHAPES.map((s) => (
        <DropdownMenuItem key={s.type} onSelect={() => choose(s.type)}>
          <s.icon /> {s.label}
          <span className="ml-auto flex items-center gap-2 text-muted-foreground text-xs">
            {s.type === shape.type && <Check className="size-3.5 text-foreground" />}
            {s.key}
          </span>
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );

  // View-only: no drawing, but people can still move around and point.
  if (!canDraw)
    return (
      <Dock mobile={mobile}>
        <ToolButton
          label="Hand"
          keyHint="H"
          active={tool === 'hand'}
          onClick={() => choose('hand')}
        >
          <Hand />
        </ToolButton>
        <ToolButton
          label="Laser pointer"
          keyHint="K"
          active={tool === 'laser'}
          onClick={() => choose('laser')}
        >
          <LaserIcon on={tool === 'laser'} />
        </ToolButton>
      </Dock>
    );

  return (
    <>
      {/* The style panel's pull tab, on the left edge (not on phones, where Excalidraw has its
          own palette button). */}
      {!mobile && stylable && <StyleToggle open={styleOpen} onToggle={toggleStyle} />}
      <Dock mobile={mobile}>
        <ToolButton
          label="Keep selected tool active after drawing"
          keyHint="Q"
          active={locked}
          onClick={toggleLock}
        >
          {locked ? <Lock /> : <LockOpen />}
        </ToolButton>
        {!mobile && <Divider />}
        <ToolButton
          label="Select"
          keyHint="V"
          active={tool === 'selection'}
          onClick={() => choose('selection')}
        >
          <MousePointer2 />
        </ToolButton>
        {/* On phones two fingers pan the board, so the hand would only take room. */}
        {!mobile && (
          <ToolButton
            label="Hand"
            keyHint="H"
            active={tool === 'hand'}
            onClick={() => choose('hand')}
          >
            <Hand />
          </ToolButton>
        )}

        <Divider />

        {/* The pens: they stand in the dock, and the one in use rises. */}
        <div
          className={cn(
            'flex items-end self-stretch',
            mobile ? 'h-12 gap-1 px-0.5' : 'h-14 gap-1.5 px-1',
          )}
          style={{ clipPath: 'inset(-48px -6px 0 -6px)' }}
        >
          <PenButton
            label="Pen"
            keyHint="P"
            active={drawing && pen === 'pen'}
            mobile={mobile}
            onClick={() => choose('freedraw', 'pen')}
          >
            <PenArt ink={asOnCanvas(inks.current.pen, dark)} />
          </PenButton>
          <PenButton
            label="Marker"
            active={drawing && pen === 'marker'}
            mobile={mobile}
            onClick={() => choose('freedraw', 'marker')}
          >
            <MarkerArt ink={asOnCanvas(inks.current.marker, dark)} />
          </PenButton>
          <PenButton
            label="Eraser"
            keyHint="E"
            active={tool === 'eraser'}
            mobile={mobile}
            onClick={() => choose('eraser')}
          >
            <EraserArt />
          </PenButton>
        </div>

        <Divider />

        {mobile ? (
          // On phones a 16px chevron is too small for a finger: the shape opens the list itself.
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Shapes: ${shape.label}`}
                className={cn(
                  toolClass(shapeActive),
                  'aria-expanded:bg-accent aria-expanded:text-foreground',
                )}
              >
                <ShapeIcon />
              </button>
            </DropdownMenuTrigger>
            {shapeList}
          </DropdownMenu>
        ) : (
          // Split button: the shape uses the last one picked; the chevron opens the list.
          <div className="flex shrink-0">
            <ToolButton
              label={shape.label}
              keyHint={shape.key}
              active={shapeActive}
              onClick={() => choose(shape.type)}
              className="rounded-r-none"
            >
              <ShapeIcon />
            </ToolButton>
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="More shapes"
                      className={cn(
                        'inline-flex h-9 w-4 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground',
                        shapeActive && 'bg-secondary text-secondary-foreground hover:bg-secondary',
                      )}
                    >
                      <ChevronUp className="size-3" />
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>More shapes</TooltipContent>
              </Tooltip>
              {shapeList}
            </DropdownMenu>
          </div>
        )}
        <ToolButton
          label="Text"
          keyHint="T"
          active={tool === 'text'}
          onClick={() => choose('text')}
        >
          <Type />
        </ToolButton>
        <ToolButton
          label="Laser pointer"
          keyHint="K"
          active={tool === 'laser'}
          onClick={() => choose('laser')}
        >
          <LaserIcon on={tool === 'laser'} />
        </ToolButton>
        {!mobile && (
          <ToolButton
            label="Image"
            keyHint="9"
            active={tool === 'image'}
            onClick={() => choose('image')}
          >
            <ImagePlus />
          </ToolButton>
        )}
        {/* Excalidraw turns this on by itself the first time a stylus touches the board. */}
        {pen2.detected && (
          <ToolButton
            label={pen2.only ? 'Stylus only: fingers pan' : 'Stylus and fingers draw'}
            active={pen2.only}
            onClick={() => setPenOnly(!pen2.only)}
          >
            <PenLine />
          </ToolButton>
        )}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="More tools"
                  className={cn(
                    toolClass(tool === 'embeddable'),
                    'aria-expanded:bg-accent aria-expanded:text-foreground',
                  )}
                >
                  <Ellipsis />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>More tools</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            side="top"
            align="center"
            className="w-64"
            // The menu holds focus until it has fully closed, so the Mermaid dialog opens then.
            onCloseAutoFocus={(e) => {
              if (!mermaidNext.current) return;
              mermaidNext.current = false;
              e.preventDefault();
              openMermaid();
            }}
          >
            <DropdownMenuItem onSelect={() => choose('embeddable')}>
              <Globe /> Web embed
              <span className="ml-auto text-muted-foreground text-xs">YouTube, Figma…</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                mermaidNext.current = true;
              }}
            >
              <Workflow /> Diagram from Mermaid code
            </DropdownMenuItem>
            {pen2.detected && <DropdownMenuSeparator />}
            {pen2.detected && (
              <DropdownMenuCheckboxItem
                checked={pen2.only}
                onCheckedChange={(on) => setPenOnly(on === true)}
              >
                Stylus only (fingers pan)
              </DropdownMenuCheckboxItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <Divider />

        {/* Colours: a few one tap away, the rest in a palette. */}
        <div
          inert={inkless}
          aria-disabled={inkless || undefined}
          className={cn(
            'flex items-center gap-1.5 px-1 transition-opacity',
            inkless && 'opacity-30 grayscale',
          )}
        >
          {!mobile &&
            QUICK.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
                onClick={() => pick(c)}
                className={cn(
                  'size-6 shrink-0 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-110',
                  color === c ? 'ring-2 ring-primary' : 'ring-1 ring-border',
                )}
                style={swatchStyle(c)}
              />
            ))}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  {mobile || !QUICK.includes(color) ? (
                    <button
                      type="button"
                      aria-label="More colours"
                      className="size-6 shrink-0 rounded-full ring-2 ring-primary ring-offset-2 ring-offset-card"
                      style={swatchStyle(color)}
                    />
                  ) : (
                    <button
                      type="button"
                      aria-label="More colours"
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[conic-gradient(#e03131,#f08c00,#2f9e44,#1971c2,#9c36b5,#e03131)] text-white"
                    >
                      <Plus className="size-3.5 drop-shadow" />
                    </button>
                  )}
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>More colours</TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="top" align="end" className="w-52 p-3">
              <div className="grid grid-cols-5 gap-2">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Colour ${c}`}
                    onClick={() => pick(c)}
                    className={cn(
                      'size-7 rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110',
                      color === c ? 'ring-2 ring-primary' : 'ring-1 ring-border',
                    )}
                    style={swatchStyle(c)}
                  />
                ))}
              </div>
              <label className="mt-3 flex cursor-pointer items-center justify-between gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent">
                Custom colour
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#1e1e1e'}
                  onChange={(e) => pick(e.target.value)}
                  className="size-6 cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </label>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Dock>
    </>
  );
}

function Dock({ mobile, children }: { mobile: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Below ~1180px of board the dock would cover Excalidraw's undo/redo (bottom left). The
  // board's width, not the window's: the reader beside it can make it narrow.
  const [wide, setWide] = useState(true);
  // Tell the page where the dock is, so the style panel and the call stay clear of it.
  useEffect(() => {
    const el = ref.current;
    const root = document.querySelector<HTMLElement>('.board-canvas');
    if (!el || !root) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      root.style.setProperty('--dock-top', `${Math.round(window.innerHeight - r.top)}px`);
      // A banner above the board (a guest's, say) pushes it down the window.
      const board = el.offsetParent?.getBoundingClientRect().top ?? 0;
      root.style.setProperty('--board-top', `${Math.round(board)}px`);
      root.style.setProperty('--dock-left', `${Math.round(r.left)}px`);
      root.style.setProperty('--dock-right', `${Math.round(window.innerWidth - r.right)}px`);
      setWide((el.offsetParent?.clientWidth ?? window.innerWidth) >= 1180);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Docking the Library narrows the board and moves the dock without resizing it.
    if (el.offsetParent) ro.observe(el.offsetParent);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Drawing tools"
      className={cn(
        '-translate-x-1/2 pointer-events-auto absolute left-1/2 z-10 flex items-center rounded-2xl border bg-card px-1.5 shadow-lg',
        mobile
          ? // Tool buttons a little smaller on phones, so the whole dock fits a 375px screen.
            'bottom-16 h-12 max-w-[calc(100vw-1rem)] gap-0.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&>button]:size-8'
          : // On a narrow board it sits just above the undo/redo row.
            cn('h-14 gap-1', wide ? 'bottom-3' : 'bottom-16'),
      )}
    >
      {children}
    </div>
  );
}

const toolClass = (active: boolean) =>
  cn(
    'relative inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-[18px]',
    active && 'bg-secondary text-secondary-foreground hover:bg-secondary',
  );

function ToolButton({
  label,
  keyHint,
  active,
  onClick,
  className,
  children,
}: {
  label: string;
  keyHint?: string;
  active: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={cn(toolClass(active), className)}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {keyHint && <span className="ml-2 opacity-60">{keyHint}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

function PenButton({
  label,
  keyHint,
  active,
  mobile,
  onClick,
  children,
}: {
  label: string;
  keyHint?: string;
  active: boolean;
  mobile: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={cn(
            'shrink-0 transition-transform duration-200 ease-out hover:-translate-y-1.5 focus-visible:outline-2 focus-visible:outline-ring',
            mobile ? 'h-14 w-6' : 'h-[4.5rem] w-8',
            active ? '-translate-y-1 drop-shadow-md hover:-translate-y-1' : 'translate-y-3',
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {keyHint && <span className="ml-2 opacity-60">{keyHint}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

function Divider() {
  return <span className="mx-0.5 h-6 w-px shrink-0 bg-border" aria-hidden />;
}

/** A laser pen in the dock's outline style; the tip lights red while the laser is on. */
export function LaserIcon({ on }: { on: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* the pen, held at an angle */}
      <path d="M3.5 20.5 2.8 19.8a2 2 0 0 1 0-2.8L11 8.8l4.2 4.2L7 21.2a2 2 0 0 1-2.8 0Z" />
      <path d="m6 15.8 1.4 1.4" />
      {/* the dot it throws, and its glow */}
      <circle
        cx="18.5"
        cy="5.5"
        r="1.6"
        fill={on ? '#ff3b3b' : 'currentColor'}
        stroke={on ? '#ff3b3b' : 'currentColor'}
      />
      <path d="M18.5 1.5v.5M22.5 5.5H22M21.3 2.7l-.4.4M15.7 2.7l.4.4M21.3 8.3l-.4-.4" />
    </svg>
  );
}

/**
 * The style panel's pull tab: attached to the left edge of the screen, it slides the panel out
 * and rides along its outer edge while it's open (globals.css moves the panel).
 */
function StyleToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const label = open ? 'Hide style options' : 'Style options';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          onClick={onToggle}
          className={cn(
            'pointer-events-auto absolute top-[5.25rem] z-30 flex h-14 w-7 items-center justify-center rounded-r-xl border border-l-0 bg-card text-muted-foreground shadow-md transition-[left,color,background-color] duration-200 ease-out hover:bg-accent hover:text-foreground motion-reduce:transition-none [&_svg]:size-4',
            open ? 'left-56' : 'left-0',
          )}
        >
          {open ? <ChevronLeft /> : <SlidersHorizontal />}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
