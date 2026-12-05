import {
  CaptureUpdateAction,
  getVisibleSceneBounds,
  zoomToFitBounds,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  AppState,
  Collaborator,
  ExcalidrawImperativeAPI,
  SocketId,
} from '@excalidraw/excalidraw/types';
import type { Presence } from '@mentroo/shared';
import type { Awareness } from 'y-protocols/awareness';
import { batched, FRAME_MS } from './batch';

type Pointer = NonNullable<Presence['pointer']>;
type View = NonNullable<Presence['view']>;

const VIEW_MS = 50;
/** Selections bigger than this aren't outlined on other people's screens. */
const MAX_SELECTED = 200;

/**
 * How often to send the pointer, by how many people are on the board. Every move goes to
 * everyone, so at a fixed rate the traffic grows with the square of the group: 50 people would
 * be 75,000 messages a second. This keeps a board near 10,000 whatever its size. A laser, or the
 * person presenting, stays smooth: there are few of them and everyone is watching.
 */
export const pointerInterval = (people: number, watched: boolean) =>
  watched ? 33 : Math.min(1000, Math.max(33, (people * people) / 10));

/** Room around a slide, as a share of its size, so its edges don't touch the screen's. */
const SLIDE_MARGIN = 0.04;

export interface PresenceSnapshot {
  /** I'm presenting: the slide I'm on (0-based) and how many there are (0 = no frames). */
  presenting: { slide: number; total: number } | null;
  /** Someone else (the host) is presenting. `following`: my view is tracking theirs. */
  presenter: { name: string; slide: number; total: number; following: boolean } | null;
}

const isSlide = (e: ExcalidrawElement) =>
  (e.type === 'frame' || e.type === 'magicframe') && !e.isDeleted;

const sameView = (a: View | null | undefined, b: View | null | undefined) =>
  a === b || (!!a && !!b && a.every((v, i) => Math.abs(v - (b[i] as number)) < 0.5));

/**
 * Everything live about each person besides the drawing itself, carried in Yjs awareness:
 * pointer and laser (with the button state Excalidraw needs to draw a trail), selection,
 * away when the tab is hidden, and following someone's view (Excalidraw's own "follow" in
 * its avatar list). Others' state is turned into Excalidraw collaborators.
 */
export class PresenceSync {
  private me: number;
  private lastPointerAt = 0;
  private pointerTimer: ReturnType<typeof setTimeout> | null = null;
  private pointerNext: { pointer: Pointer; button: 'up' | 'down' } | null = null;
  private button: 'up' | 'down' = 'up';
  private selectedKey = '';
  private followers = new Set<number>();
  private following: number | null = null;
  private appliedView: View | null = null;
  private viewTimer: ReturnType<typeof setTimeout> | null = null;
  private disposers: (() => void)[] = [];

  // Presenting (me): the slide shown, and what that slide's view looked like when we put it
  // there, so followers get the slide itself (fitted to their own screen) until I move away.
  private slide = -1;
  private slideView: { bounds: View; scrollX: number; scrollY: number; zoom: number } | null = null;
  // Someone else presenting: their client id, and whether I stepped out of following them.
  private presenterId: number | null = null;
  private optedOut = false;
  /** Frame names and outlines as they were before a presentation hid them. */
  private savedFrameRendering: AppState['frameRendering'] | null = null;

  snapshot: PresenceSnapshot = { presenting: null, presenter: null };
  private listeners = new Set<() => void>();

  constructor(
    private api: ExcalidrawImperativeAPI,
    private awareness: Awareness,
  ) {
    this.me = awareness.clientID;

    const onAwareness = batched(() => this.onAwareness(), FRAME_MS);
    awareness.on('change', onAwareness);
    this.disposers.push(() => {
      awareness.off('change', onAwareness);
      onAwareness.cancel();
    });

    this.disposers.push(
      api.onChange((elements, appState) => {
        this.onSelection(appState);
        if (this.slide >= 0) this.onSlidesChanged(elements);
      }),
      api.onScrollChange(() => this.queueView()),
      api.onUserFollow(({ userToFollow, action }) => {
        const id = Number(userToFollow.socketId);
        // Scrolling or zooming yourself stops a follow (Excalidraw does that); during a
        // presentation that means "let me look around", until they choose to follow again.
        if (action === 'UNFOLLOW' && id === this.presenterId) this.optedOut = true;
        this.following = action === 'FOLLOW' ? id : null;
        this.appliedView = null;
        awareness.setLocalStateField('follow', this.following);
        this.applyFollowedView();
        this.emit();
      }),
    );

    const onVisibility = () =>
      awareness.setLocalStateField('userState', document.hidden ? 'away' : 'active');
    document.addEventListener('visibilitychange', onVisibility);
    this.disposers.push(() => document.removeEventListener('visibilitychange', onVisibility));
    onVisibility();

    const onResize = () => this.queueView();
    window.addEventListener('resize', onResize);
    this.disposers.push(() => window.removeEventListener('resize', onResize));

    this.onAwareness();
  }

  /** Excalidraw's onPointerUpdate. Moves are paced (pointerInterval); presses and releases go at once. */
  pointer(pointer: Pointer, button: 'up' | 'down') {
    this.pointerNext = { pointer, button };
    const pressChanged = button !== this.button;
    this.button = button;
    const watched = this.slide >= 0 || (pointer.tool === 'laser' && button === 'down');
    const every = pointerInterval(this.awareness.getStates().size, watched);
    const wait = every - (Date.now() - this.lastPointerAt);
    if (pressChanged || wait <= 0) return this.sendPointer();
    this.pointerTimer ??= setTimeout(() => this.sendPointer(), wait);
  }

  private sendPointer() {
    if (this.pointerTimer) clearTimeout(this.pointerTimer);
    this.pointerTimer = null;
    if (!this.pointerNext) return;
    this.lastPointerAt = Date.now();
    const state = this.awareness.getLocalState() ?? {};
    // One update for both fields, so a trail never starts at a stale point.
    this.awareness.setLocalState({ ...state, ...this.pointerNext });
    this.pointerNext = null;
  }

  private onSelection(appState: AppState) {
    const ids = Object.keys(appState.selectedElementIds).filter(
      (id) => appState.selectedElementIds[id],
    );
    const key = ids.sort().join(',');
    if (key === this.selectedKey) return;
    this.selectedKey = key;
    this.awareness.setLocalStateField(
      'selected',
      // It travels with every pointer move, so a whole board selected isn't worth sending.
      ids.length > MAX_SELECTED ? {} : Object.fromEntries(ids.map((id) => [id, true as const])),
    );
  }

  private onAwareness() {
    const states = this.awareness.getStates() as Map<number, Partial<Presence>>;

    // Who follows me: Excalidraw shows it, and they need my view while they do.
    const followers = new Set<number>();
    states.forEach((s, id) => {
      if (id !== this.me && s.follow === this.me) followers.add(id);
    });
    const changed =
      followers.size !== this.followers.size || [...followers].some((f) => !this.followers.has(f));
    if (changed) {
      const hadNone = this.followers.size === 0;
      this.followers = followers;
      this.api.updateScene({
        appState: { followedBy: new Set([...followers].map((f) => String(f) as SocketId)) },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      if (followers.size === 0) this.awareness.setLocalStateField('view', null);
      else if (hadNone) this.publishView();
    }

    if (this.following !== null) {
      const them = states.get(this.following);
      // They left, or we follow each other (each view would keep re-fitting the other's, a
      // feedback loop): stop. In a mutual follow the higher client id lets go, so one remains.
      if (!them || (them.follow === this.me && this.me > this.following)) {
        this.following = null;
        this.awareness.setLocalStateField('follow', null);
        this.api.updateScene({
          appState: { userToFollow: null },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      } else this.applyFollowedView();
    }

    this.watchPresenter(states);
    this.emit();
  }

  /* ---------------------------------------------------------------- someone presenting */

  /**
   * While the host presents, everyone follows their view, including people who join late.
   * Only a host's presentation counts: the collab server checks the `owner` flag.
   */
  private watchPresenter(states: Map<number, Partial<Presence>>) {
    let presenter: number | null = null;
    states.forEach((s, id) => {
      if (presenter === null && id !== this.me && s.presenting && s.user?.owner) presenter = id;
    });
    if (presenter !== this.presenterId) {
      const ended = this.presenterId;
      this.presenterId = presenter;
      this.optedOut = false;
      if (ended !== null && this.following === ended) this.setUserToFollow(null);
      this.cleanFrames(presenter !== null);
    }
    if (presenter !== null && !this.optedOut && this.following !== presenter)
      this.setUserToFollow(presenter);
  }

  /** Whose view I'm following (their awareness client id), if anyone's. */
  get followingId() {
    return this.following;
  }

  /** Follow someone's view (or stop, with null): the People panel's "Follow". */
  follow(clientId: number | null) {
    this.setUserToFollow(clientId);
  }

  /** Follow the presenter again after looking around. */
  followPresenter() {
    if (this.presenterId === null) return;
    this.optedOut = false;
    this.setUserToFollow(this.presenterId);
  }

  /** Goes through Excalidraw, which shows "Following …" and calls onUserFollow. */
  private setUserToFollow(id: number | null) {
    const s =
      id === null ? null : (this.awareness.getStates() as Map<number, Partial<Presence>>).get(id);
    this.api.updateScene({
      appState: {
        userToFollow:
          id === null || !s?.user
            ? null
            : { socketId: String(id) as SocketId, username: s.user.name },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }

  /* ---------------------------------------------------------------- presenting myself */

  /** Frames are the slides, in the order they were made (the board's layer order). */
  private slides() {
    return this.api
      .getSceneElements()
      .filter(isSlide)
      .sort((a, b) => (a.index ?? '').localeCompare(b.index ?? ''));
  }

  /** Start presenting: everyone else follows. With no frames it's just "follow me". */
  present() {
    if (this.slide >= 0) return;
    if (this.following !== null) this.setUserToFollow(null);
    this.slide = 0;
    this.cleanFrames(true);
    this.goTo(0);
  }

  stopPresenting() {
    if (this.slide < 0) return;
    this.slide = -1;
    this.slideView = null;
    this.cleanFrames(false);
    this.awareness.setLocalStateField('presenting', null);
    this.emit();
  }

  next() {
    if (this.slide >= 0) this.goTo(this.slide + 1);
  }

  prev() {
    if (this.slide >= 0) this.goTo(this.slide - 1);
  }

  goTo(index: number) {
    if (this.slide < 0) return;
    const frames = this.slides();
    if (!frames.length) {
      this.slide = 0;
      this.slideView = null;
      this.awareness.setLocalStateField('presenting', { slide: 0, total: 0 });
      this.publishView();
      return this.emit();
    }
    this.slide = Math.max(0, Math.min(index, frames.length - 1));
    const f = frames[this.slide] as ExcalidrawElement;
    const mx = f.width * SLIDE_MARGIN;
    const my = f.height * SLIDE_MARGIN;
    const bounds: View = [f.x - mx, f.y - my, f.x + f.width + mx, f.y + f.height + my];
    const { appState } = zoomToFitBounds({
      bounds,
      appState: this.api.getAppState(),
      fitToViewport: true,
      viewportZoomFactor: 1,
    });
    this.slideView = {
      bounds,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom.value,
    };
    this.api.updateScene({
      appState: { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    this.awareness.setLocalStateField('presenting', {
      slide: this.slide,
      total: frames.length,
    });
    this.publishView();
    this.emit();
  }

  /** Frames added or removed mid-presentation: keep the count (and slide) right. */
  private onSlidesChanged(elements: readonly ExcalidrawElement[]) {
    let total = 0;
    for (const e of elements) if (isSlide(e)) total++;
    const current = this.snapshot.presenting;
    if (current && current.total !== total) {
      const slide = Math.min(this.slide, Math.max(0, total - 1));
      this.slide = slide;
      this.awareness.setLocalStateField('presenting', { slide, total });
      this.emit();
    }
  }

  /** Slides look like slides: no frame names or outlines while presenting or watching. */
  private cleanFrames(on: boolean) {
    const presenting = this.slide >= 0 || this.presenterId !== null;
    if (on && !this.savedFrameRendering) {
      const current = this.api.getAppState().frameRendering;
      this.savedFrameRendering = current;
      this.api.updateScene({
        appState: { frameRendering: { ...current, name: false, outline: false } },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    } else if (!on && !presenting && this.savedFrameRendering) {
      this.api.updateScene({
        appState: { frameRendering: this.savedFrameRendering },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      this.savedFrameRendering = null;
    }
  }

  /* ---------------------------------------------------------------- for React */

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit() {
    const presenting =
      this.slide >= 0
        ? ((this.awareness.getLocalState() as Partial<Presence> | null)?.presenting ?? {
            slide: 0,
            total: 0,
          })
        : null;
    let presenter: PresenceSnapshot['presenter'] = null;
    if (this.presenterId !== null) {
      const s = (this.awareness.getStates() as Map<number, Partial<Presence>>).get(
        this.presenterId,
      );
      if (s?.user && s.presenting)
        presenter = {
          name: s.user.name,
          slide: s.presenting.slide,
          total: s.presenting.total,
          following: this.following === this.presenterId,
        };
    }
    const prev = this.snapshot;
    if (
      JSON.stringify(prev.presenting) === JSON.stringify(presenting) &&
      JSON.stringify(prev.presenter) === JSON.stringify(presenter)
    )
      return;
    this.snapshot = { presenting, presenter };
    for (const l of this.listeners) l();
  }

  private applyFollowedView() {
    if (this.following === null) return;
    const s = (this.awareness.getStates() as Map<number, Partial<Presence>>).get(this.following);
    const view = s?.view;
    if (!view || sameView(view, this.appliedView)) return;
    this.appliedView = view;
    const [minX, minY, maxX, maxY] = view;
    const { appState } = zoomToFitBounds({
      bounds: [minX, minY, maxX, maxY],
      appState: this.api.getAppState(),
      fitToViewport: true,
      viewportZoomFactor: 1,
    });
    this.api.updateScene({
      appState: { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }

  private queueView() {
    if (this.followers.size === 0 || this.viewTimer) return;
    this.viewTimer = setTimeout(() => {
      this.viewTimer = null;
      this.publishView();
    }, VIEW_MS);
  }

  private publishView() {
    if (this.followers.size === 0) return;
    const appState = this.api.getAppState();
    // Still exactly where the slide put us: send the slide, so each follower fits it to their
    // own screen. Once I pan or zoom (to point at a detail), send what I actually see.
    const sv = this.slideView;
    if (
      sv &&
      sv.scrollX === appState.scrollX &&
      sv.scrollY === appState.scrollY &&
      sv.zoom === appState.zoom.value
    ) {
      this.awareness.setLocalStateField('view', sv.bounds);
      return;
    }
    const [minX, minY, maxX, maxY] = getVisibleSceneBounds(appState);
    this.awareness.setLocalStateField('view', [minX, minY, maxX, maxY] satisfies View);
  }

  dispose() {
    if (this.slide >= 0) this.awareness.setLocalStateField('presenting', null);
    if (this.pointerTimer) clearTimeout(this.pointerTimer);
    if (this.viewTimer) clearTimeout(this.viewTimer);
    for (const d of this.disposers) d();
  }
}

/** Other people as Excalidraw collaborators: cursor, laser trail, selection, call state. */
export function collaboratorsFrom(awareness: Awareness): Map<SocketId, Collaborator> {
  const map = new Map<SocketId, Collaborator>();
  awareness.getStates().forEach((raw, clientId) => {
    if (clientId === awareness.clientID) return;
    const s = raw as Partial<Presence>;
    if (!s.user) return;
    map.set(String(clientId) as SocketId, {
      id: s.user.id,
      socketId: String(clientId) as SocketId,
      username: s.user.name,
      color: { background: s.user.color, stroke: s.user.color },
      ...(s.pointer && { pointer: s.pointer }),
      button: s.button ?? 'up',
      selectedElementIds: (s.selected ?? {}) as Collaborator['selectedElementIds'],
      userState: s.userState === 'away' ? ('away' as Collaborator['userState']) : undefined,
      isInCall: Boolean(s.media),
      isMuted: s.media ? !s.media.micOn : undefined,
    });
  });
  return map;
}
