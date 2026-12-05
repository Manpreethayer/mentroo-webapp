import type { Presence } from '@mentroo/shared';
import type { Awareness } from 'y-protocols/awareness';

/** Following someone: whose view (page) yours tracks. A board's PresenceSync is one too. */
export interface Follower {
  readonly followingId: number | null;
  follow(clientId: number | null): void;
}

type States = Map<number, Partial<Presence>>;

/**
 * Follow in a reading room, where there's no canvas (on a board, Excalidraw does this): Follow
 * someone in People and your page turns with theirs. When the host leads, everyone follows them,
 * late joiners too; anyone can step away, and follow again from People.
 */
export class RoomFollow implements Follower {
  private following: number | null = null;
  private leader: number | null = null;
  private optedOut = false;
  private listeners = new Set<() => void>();

  constructor(private awareness: Awareness) {
    awareness.on('change', this.onChange);
    this.onChange();
  }

  get followingId() {
    return this.following;
  }

  /** The host leading the reading (their client id), if one is. */
  get leaderId() {
    return this.leader;
  }

  /** I'm the host and I'm leading. */
  get leading() {
    return Boolean((this.awareness.getLocalState() as Partial<Presence> | null)?.presenting);
  }

  follow(clientId: number | null) {
    if (clientId === null && this.leader !== null && this.following === this.leader)
      this.optedOut = true;
    if (clientId !== null && clientId === this.leader) this.optedOut = false;
    this.set(clientId);
  }

  /** Host: everyone follows my page (or stop). */
  lead(on: boolean) {
    this.awareness.setLocalStateField('presenting', on ? { slide: 0, total: 0 } : null);
    this.emit();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  dispose() {
    this.awareness.off('change', this.onChange);
    if (this.leading) this.lead(false);
    this.awareness.setLocalStateField('follow', null);
  }

  private set(clientId: number | null) {
    if (this.following === clientId) return;
    this.following = clientId;
    this.awareness.setLocalStateField('follow', clientId);
    this.emit();
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  private onChange = () => {
    const states = this.awareness.getStates() as States;
    const me = this.awareness.clientID;
    let leader: number | null = null;
    for (const [id, s] of states)
      if (id !== me && s.presenting && s.user?.owner) {
        leader = id;
        break;
      }
    if (leader !== this.leader) {
      const was = this.leader;
      this.leader = leader;
      this.optedOut = false;
      if (was !== null && this.following === was) this.set(null);
      this.emit();
    }
    if (leader !== null && !this.optedOut && this.following !== leader) this.set(leader);
    // The person you follow left.
    if (this.following !== null && !states.has(this.following)) this.set(null);
  };
}
