import type { IceServer, Presence, SfuDescription } from '@mentroo/shared';
import type { Awareness } from 'y-protocols/awareness';
import { api } from './api';

type TrackName = 'audio' | 'video';

export interface Participant {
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
  private onAwareness = () => this.syncPeers();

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
   * Pull what we should receive from each person in the call; drop people who left. Audio from
   * everyone; video from the host and then the earliest joiners, up to MAX_REMOTE_VIDEOS.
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
    // The host first, then whoever we're already watching (stable), then everyone else.
    const order = [...this.pulled.keys()];
    present.sort(
      (a, b) =>
        Number(b.owner) - Number(a.owner) ||
        (order.indexOf(a.session) + 1 || 1e9) - (order.indexOf(b.session) + 1 || 1e9),
    );
    let videos = 0;
    for (const p of present) {
      const want: TrackName[] = [];
      if (p.tracks.includes('audio')) want.push('audio');
      if (p.tracks.includes('video') && videos < MAX_REMOTE_VIDEOS) {
        want.push('video');
        videos++;
      }
      const entry = this.pulled.get(p.session) ?? {
        userId: p.userId,
        mids: new Map<string, TrackName>(),
        requested: new Set<TrackName>(),
      };
      this.pulled.set(p.session, entry);
      const missing = want.filter((t) => !entry.requested.has(t));
      if (!missing.length) continue;
      for (const t of missing) entry.requested.add(t);
      void this.negotiate(() => this.pull(p.session, missing)).catch(() => {
        // Let the next awareness change try again.
        for (const t of missing) entry.requested.delete(t);
      });
    }
    const here = new Set(present.map((p) => p.session));
    for (const remote of [...this.pulled.keys()])
      if (!here.has(remote)) void this.negotiate(() => this.drop(remote));
    this.publishRemotes();
  }

  private async pull(remote: string, trackNames: TrackName[]) {
    const pc = this.pc;
    const sessionId = this.sessionId;
    if (!pc || !sessionId || !trackNames.length) return;
    const result = await api.media.pull(this.boardId, {
      sessionId,
      remoteSessionId: remote,
      trackNames,
    });
    const entry = this.pulled.get(remote);
    if (!entry) return;
    for (const t of result.tracks) if (t.mid) entry.mids.set(t.mid, t.trackName as TrackName);
    if (result.offer) {
      await pc.setRemoteDescription(result.offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await api.media.renegotiate(this.boardId, {
        sessionId,
        answer: pc.localDescription as SfuDescription,
      });
    }
    this.publishRemotes();
  }

  private async drop(remote: string) {
    const entry = this.pulled.get(remote);
    this.pulled.delete(remote);
    this.streams.delete(remote);
    this.publishRemotes();
    const pc = this.pc;
    const sessionId = this.sessionId;
    if (!entry || !pc || !sessionId || pc.signalingState === 'closed') return;
    const mids = [...entry.mids.keys()];
    if (!mids.length) return;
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
        userId: entry.userId,
        name: s?.user?.name ?? 'Someone',
        color: s?.user?.color ?? '#888',
        owner: s?.user?.owner ?? false,
        stream,
        hasVideo: stream.getVideoTracks().length > 0 && s?.media?.camOn !== false,
        hasAudio: stream.getAudioTracks().length > 0 && s?.media?.micOn !== false,
      });
    }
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
    this.queue = Promise.resolve();
  }

  private teardown() {
    this.awareness.off('change', this.onAwareness);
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
