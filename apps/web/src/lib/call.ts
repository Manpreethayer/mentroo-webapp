import type { IceServer, Presence, SfuDescription } from '@mentroo/shared';
import type { Awareness } from 'y-protocols/awareness';
import { api } from './api';
import { batched } from './batch';

type TrackName = 'audio' | 'video';

export interface Participant {
  /** Their connection to the call: someone on two devices is in it twice. */
  id: string;
  userId: string;
  name: string;
  color: string;
  owner: boolean;
  stream: MediaStream;
  hasVideo: boolean;
  hasAudio: boolean;
}

export interface CallState {
  status: 'idle' | 'joining' | 'joined' | 'reconnecting' | 'failed';
  error: string | null;
  micOn: boolean;
  camOn: boolean;
  local: MediaStream | null;
  remotes: Participant[];
}

/** Camera capped like Grinzu calls: small, 24 fps, ~600 kbps. Enough to see a face next to a board. */
const VIDEO: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 360 },
  frameRate: { ideal: 24, max: 24 },
};
const VIDEO_BITRATE = 600_000;
/**
 * Cameras received at once. Everyone is heard, but in a big group only this many faces are
 * pulled (the host first), which keeps each person's download near 3–4 Mbit/s and the SFU
 * bill linear in group size instead of quadratic. Same idea as Grinzu rooms' camera cap.
 */
export const MAX_REMOTE_VIDEOS = 6;

/** Cloudflare takes up to 64 tracks in one request. */
const PULL_AT_ONCE = 50;
const RETRY_MS = 2500;

/**
 * A board's call over the Cloudflare Realtime SFU. One RTCPeerConnection per participant:
 * it publishes your mic and camera, and pulls the tracks of everyone else in the call. Who is
 * in the call (and their SFU session) comes from Yjs awareness on the board document, so the
 * board's socket is also the call's signaling. Every SDP exchange goes through our API, which
 * holds the SFU secret and checks that both sessions belong to this board.
 */
export class BoardCall {
  private pc: RTCPeerConnection | null = null;
  private sessionId: string | null = null;
  private localStream: MediaStream | null = null;
  /** Serializes negotiation: one offer/answer at a time on the peer connection. */
  private queue: Promise<unknown> = Promise.resolve();
  /** remote SFU session → what we pulled from it */
  private pulled = new Map<
    string,
    { userId: string; mids: Map<string, TrackName>; requested: Set<TrackName> }
  >();
  private streams = new Map<string, MediaStream>();
  private retries = 0;
  private state: CallState = {
    status: 'idle',
    error: null,
    micOn: true,
    camOn: true,
    local: null,
    remotes: [],
  };
  private listeners = new Set<(s: CallState) => void>();
  /** Who's in the call, as last seen: awareness also changes with every pointer move. */
  private roster = '';
  private published = '';
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** How many faces are on screen, and whose must be among them. */
  private watching: { limit: number; first: string | null } = {
    limit: MAX_REMOTE_VIDEOS,
    first: null,
  };
  private onAwareness = batched(() => {
    const roster = this.readRoster();
    if (roster === this.roster) return;
    this.roster = roster;
    this.syncPeers();
  }, 100);

  constructor(
    private boardId: string,
    private awareness: Awareness,
  ) {}

  subscribe(fn: (s: CallState) => void) {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  get snapshot() {
    return this.state;
  }

  /**
   * Only receive the video that's on screen: hiding it, or showing one face, saves the rest of
   * the download. Sound always comes from everyone.
   */
  watch(limit: number, first: string | null = null) {
    if (this.watching.limit === limit && this.watching.first === first) return;
    this.watching = { limit: Math.min(limit, MAX_REMOTE_VIDEOS), first };
    this.syncPeers();
  }

  private readRoster() {
    const people: unknown[] = [];
    this.awareness.getStates().forEach((raw, clientId) => {
      const s = raw as Partial<Presence>;
      if (clientId !== this.awareness.clientID && s.media)
        people.push([s.media, s.user?.name, s.user?.owner]);
    });
    return JSON.stringify(people);
  }

  /** Audio of everyone else, for the session recording. */
  remoteAudioTracks(): MediaStreamTrack[] {
    return [...this.streams.values()].flatMap((s) => s.getAudioTracks());
  }

  localAudioTrack(): MediaStreamTrack | null {
    return this.localStream?.getAudioTracks()[0] ?? null;
  }

  private set(patch: Partial<CallState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  async join(opts: { video: boolean } = { video: true }) {
    if (this.state.status === 'joining' || this.state.status === 'joined') return;
    this.set({ status: 'joining', error: null });
    try {
      if (!this.localStream) {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: opts.video ? VIDEO : false,
        });
      }
      await this.connect();
      this.awareness.on('change', this.onAwareness);
      this.set({
        status: 'joined',
        local: this.localStream,
        camOn: this.localStream.getVideoTracks().some((t) => t.enabled),
        micOn: this.localStream.getAudioTracks().some((t) => t.enabled),
      });
      this.syncPeers();
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Allow camera and microphone access to join the call.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No camera or microphone found.'
            : err instanceof Error
              ? err.message
              : 'Could not join the call.';
      this.teardown();
      this.set({ status: 'failed', error: message });
    }
  }

  private async connect() {
    const { sessionId, iceServers } = await api.media.session(this.boardId);
    const pc = new RTCPeerConnection({
      iceServers: iceServers as IceServer[] as RTCIceServer[],
      bundlePolicy: 'max-bundle',
    });
    this.pc = pc;
    this.sessionId = sessionId;
    pc.ontrack = (e) => this.onTrack(e);
    pc.onconnectionstatechange = () => this.onConnectionState(pc);

    const tracks: { mid: string; trackName: TrackName }[] = [];
    const transceivers: [RTCRtpTransceiver, TrackName][] = [];
    for (const track of this.localStream?.getTracks() ?? []) {
      const name = track.kind as TrackName;
      const t = pc.addTransceiver(track, {
        direction: 'sendonly',
        ...(name === 'video' && {
          sendEncodings: [{ maxBitrate: VIDEO_BITRATE, maxFramerate: 24 }],
        }),
      });
      transceivers.push([t, name]);
    }
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    for (const [t, name] of transceivers) if (t.mid) tracks.push({ mid: t.mid, trackName: name });
    const { answer } = await api.media.push(this.boardId, {
      sessionId,
      offer: pc.localDescription as SfuDescription,
      tracks,
    });
    await pc.setRemoteDescription(answer);
    this.awareness.setLocalStateField('media', {
      sessionId,
      tracks: tracks.map((t) => t.trackName),
      camOn: this.localStream?.getVideoTracks().some((t) => t.enabled) ?? false,
      micOn: this.localStream?.getAudioTracks().some((t) => t.enabled) ?? false,
    } satisfies Presence['media']);
  }

  private negotiate<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  /**
   * Receive what we should from each person in the call; drop people who left. Audio from
   * everyone; video for the faces on screen (`watch`): whoever must be shown, the host, then
   * the people already being watched. Everything missing is asked for at once, so joining a
   * call of thirty takes one exchange, not thirty.
   */
  private syncPeers() {
    if (!this.pc || !this.sessionId) return;
    const present: { session: string; userId: string; owner: boolean; tracks: TrackName[] }[] = [];
    this.awareness.getStates().forEach((raw, clientId) => {
      if (clientId === this.awareness.clientID) return;
      const s = raw as Partial<Presence>;
      if (s.media?.sessionId && s.user)
        present.push({
          session: s.media.sessionId,
          userId: s.user.id,
          owner: s.user.owner,
          tracks: s.media.tracks,
        });
    });
    const rank = (p: (typeof present)[number]) =>
      p.session === this.watching.first
        ? 0
        : p.owner
          ? 1
          : this.pulled.get(p.session)?.requested.has('video')
            ? 2
            : 3;
    present.sort((a, b) => rank(a) - rank(b));

    const missing: { session: string; track: TrackName }[] = [];
    const unseen: string[] = [];
    let videos = 0;
    for (const p of present) {
      const entry = this.pulled.get(p.session) ?? {
        userId: p.userId,
        mids: new Map<string, TrackName>(),
        requested: new Set<TrackName>(),
      };
      this.pulled.set(p.session, entry);
      const show = p.tracks.includes('video') && videos < this.watching.limit;
      if (show) videos++;
      const want: TrackName[] = [];
      if (p.tracks.includes('audio')) want.push('audio');
      if (show) want.push('video');
      for (const track of want)
        if (!entry.requested.has(track)) {
          entry.requested.add(track);
          missing.push({ session: p.session, track });
        }
      if (!show && entry.requested.has('video')) unseen.push(p.session);
    }
    for (let i = 0; i < missing.length; i += PULL_AT_ONCE) {
      const batch = missing.slice(i, i + PULL_AT_ONCE);
      void this.negotiate(() => this.pull(batch)).catch(() => this.tryAgain(batch));
    }
    for (const session of unseen) {
      this.pulled.get(session)?.requested.delete('video');
      void this.negotiate(() => this.dropVideo(session));
    }
    const here = new Set(present.map((p) => p.session));
    for (const remote of [...this.pulled.keys()])
      if (!here.has(remote)) void this.negotiate(() => this.drop(remote));
    this.publishRemotes();
  }

  /** Tracks that didn't come (a blip, or they were still connecting): ask again shortly. */
  private tryAgain(tracks: { session: string; track: TrackName }[]) {
    for (const t of tracks) this.pulled.get(t.session)?.requested.delete(t.track);
    this.retry ??= setTimeout(() => {
      this.retry = null;
      this.syncPeers();
    }, RETRY_MS);
  }

  private async pull(wanted: { session: string; track: TrackName }[]) {
    const pc = this.pc;
    const sessionId = this.sessionId;
    // People may have left, or stopped being on screen, while this waited its turn.
    const tracks = wanted.filter((t) => this.pulled.get(t.session)?.requested.has(t.track));
    if (!pc || !sessionId || !tracks.length) return;
    const result = await api.media.pull(this.boardId, {
      sessionId,
      tracks: tracks.map((t) => ({ remoteSessionId: t.session, trackName: t.track })),
    });
    const failed: typeof tracks = [];
    for (const t of result.tracks) {
      const track = t.trackName as TrackName;
      if (t.mid) this.pulled.get(t.remoteSessionId)?.mids.set(t.mid, track);
      else failed.push({ session: t.remoteSessionId, track });
    }
    if (failed.length) this.tryAgain(failed);
    if (result.offer) {
      await pc.setRemoteDescription(result.offer);
      // The SFU can reuse a line we switched off earlier; answering would leave it off.
      const mids = new Set(result.tracks.map((t) => t.mid));
      for (const t of pc.getTransceivers())
        if (t.mid && mids.has(t.mid) && t.direction === 'inactive') t.direction = 'recvonly';
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await api.media.renegotiate(this.boardId, {
        sessionId,
        answer: pc.localDescription as SfuDescription,
      });
    }
    this.publishRemotes();
  }

  /** Someone left. */
  private async drop(remote: string) {
    const entry = this.pulled.get(remote);
    if (!entry) return;
    this.pulled.delete(remote);
    this.streams.delete(remote);
    this.publishRemotes();
    await this.close([...entry.mids.keys()]);
  }

  /** Someone's face is off screen: stop receiving it. Their sound carries on. */
  private async dropVideo(remote: string) {
    const entry = this.pulled.get(remote);
    // Gone, or wanted again while this waited its turn.
    if (!entry || entry.requested.has('video')) return;
    const mids = [...entry.mids].filter(([, name]) => name === 'video').map(([mid]) => mid);
    const stream = this.streams.get(remote);
    for (const t of stream?.getVideoTracks() ?? []) stream?.removeTrack(t);
    for (const mid of mids) entry.mids.delete(mid);
    this.publishRemotes();
    await this.close(mids);
  }

  private async close(mids: string[]) {
    const pc = this.pc;
    const sessionId = this.sessionId;
    if (!mids.length || !pc || !sessionId || pc.signalingState === 'closed') return;
    for (const t of pc.getTransceivers())
      if (t.mid && mids.includes(t.mid)) t.direction = 'inactive';
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const { answer } = await api.media.close(this.boardId, {
        sessionId,
        mids,
        offer: pc.localDescription as SfuDescription,
      });
      if (answer) await pc.setRemoteDescription(answer);
    } catch {
      // The tracks are inactive locally either way; the SFU drops them with the session.
    }
  }

  private onTrack(e: RTCTrackEvent) {
    const mid = e.transceiver.mid;
    if (!mid) return;
    for (const [remote, entry] of this.pulled) {
      if (!entry.mids.has(mid)) continue;
      const stream = this.streams.get(remote) ?? new MediaStream();
      stream.addTrack(e.track);
      this.streams.set(remote, stream);
      e.track.onended = () => {
        stream.removeTrack(e.track);
        this.publishRemotes();
      };
      this.publishRemotes();
      return;
    }
  }

  private publishRemotes() {
    const states = new Map<string, Partial<Presence>>();
    this.awareness.getStates().forEach((raw) => {
      const s = raw as Partial<Presence>;
      if (s.media?.sessionId) states.set(s.media.sessionId, s);
    });
    const remotes: Participant[] = [];
    for (const [remote, entry] of this.pulled) {
      const s = states.get(remote);
      const stream = this.streams.get(remote) ?? new MediaStream();
      remotes.push({
        id: remote,
        userId: entry.userId,
        name: s?.user?.name ?? 'Someone',
        color: s?.user?.color ?? '#888',
        owner: s?.user?.owner ?? false,
        stream,
        hasVideo: stream.getVideoTracks().length > 0 && s?.media?.camOn !== false,
        hasAudio: stream.getAudioTracks().length > 0 && s?.media?.micOn !== false,
      });
    }
    // Only when something on screen would change: every update redraws the call.
    const published = JSON.stringify(
      remotes.map(({ stream, ...p }) => [p, stream.getTracks().map((t) => t.id)]),
    );
    if (published === this.published) return;
    this.published = published;
    this.set({ remotes });
  }

  private onConnectionState(pc: RTCPeerConnection) {
    if (pc !== this.pc) return;
    if (pc.connectionState === 'connected') this.retries = 0;
    if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      // Give a brief network blip a moment, then rebuild the connection (new SFU session).
      setTimeout(
        () => {
          if (pc !== this.pc || pc.connectionState === 'connected') return;
          void this.reconnect();
        },
        pc.connectionState === 'failed' ? 0 : 4000,
      );
    }
  }

  private async reconnect() {
    if (this.retries >= 3) {
      this.leave();
      this.set({ status: 'failed', error: 'The call connection dropped. Rejoin the call.' });
      return;
    }
    this.retries++;
    this.set({ status: 'reconnecting' });
    this.closePeer();
    try {
      await this.connect();
      this.set({ status: 'joined' });
      this.syncPeers();
    } catch {
      setTimeout(() => void this.reconnect(), 2000 * this.retries);
    }
  }

  setMic(on: boolean) {
    for (const t of this.localStream?.getAudioTracks() ?? []) t.enabled = on;
    this.shareToggles({ micOn: on });
    this.set({ micOn: on });
  }

  setCam(on: boolean) {
    for (const t of this.localStream?.getVideoTracks() ?? []) t.enabled = on;
    this.shareToggles({ camOn: on });
    this.set({ camOn: on });
  }

  private shareToggles(patch: { micOn?: boolean; camOn?: boolean }) {
    const media = (this.awareness.getLocalState() as Partial<Presence> | null)?.media;
    if (media) this.awareness.setLocalStateField('media', { ...media, ...patch });
  }

  private closePeer() {
    this.pc?.close();
    this.pc = null;
    this.sessionId = null;
    this.pulled.clear();
    this.streams.clear();
    this.roster = '';
    this.published = '';
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.queue = Promise.resolve();
  }

  private teardown() {
    this.awareness.off('change', this.onAwareness);
    this.onAwareness.cancel();
    this.awareness.setLocalStateField('media', null);
    this.closePeer();
    for (const t of this.localStream?.getTracks() ?? []) t.stop();
    this.localStream = null;
  }

  leave() {
    this.teardown();
    this.set({ status: 'idle', local: null, remotes: [], error: null });
  }
}
