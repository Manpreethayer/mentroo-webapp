import { api } from './api';
import { serverNow } from './server-clock';

/** Speech at 32 kbps Opus: about 14 MB per hour. */
const BITRATE = 32_000;
const CHUNK_MS = 10_000;

const pickMime = () =>
  ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
    MediaRecorder.isTypeSupported(m),
  ) ?? '';

/**
 * Records a session's audio in the owner's browser: their mic plus everyone they hear, mixed
 * with WebAudio into one track, uploaded in 10 s chunks as they're made (closing the tab loses
 * at most the last chunk). A restart (reload, rejoining) begins a new segment; the replay
 * places each segment at its offset from the session start.
 */
export class SessionRecorder {
  private ctx: AudioContext | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  private sources = new Map<string, MediaStreamAudioSourceNode>();
  private recorder: MediaRecorder | null = null;
  private uploads: Promise<unknown> = Promise.resolve();
  private chunk = 0;
  private failed = 0;

  constructor(
    private sessionId: string,
    private sessionStartedAt: number,
    private onError: (message: string) => void,
  ) {}

  get recording() {
    return this.recorder?.state === 'recording';
  }

  start(tracks: MediaStreamTrack[]) {
    if (this.recorder || typeof MediaRecorder === 'undefined') return;
    const mime = pickMime();
    this.ctx = new AudioContext();
    this.dest = this.ctx.createMediaStreamDestination();
    this.setTracks(tracks);
    // The server's clock: the replay lines this up with strokes the servers timestamped.
    const startedAt = serverNow();
    // Tenths of a second into the session: in order, and different for every restart.
    const segment = Math.max(0, Math.floor((startedAt - this.sessionStartedAt) / 100));
    const recorder = new MediaRecorder(this.dest.stream, {
      ...(mime && { mimeType: mime }),
      audioBitsPerSecond: BITRATE,
    });
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      const n = this.chunk++;
      const blob = e.data;
      // In order, one at a time, so the chunks of a segment concatenate correctly.
      this.uploads = this.uploads.then(() => this.upload(segment, n, startedAt, blob));
    };
    recorder.start(CHUNK_MS);
    this.recorder = recorder;
  }

  private async upload(segment: number, chunk: number, startedAt: number, blob: Blob) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await api.uploadAudio(this.sessionId, segment, chunk, startedAt, blob);
        this.failed = 0;
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    if (++this.failed === 1) this.onError('Part of the recording’s sound could not be saved.');
  }

  /** Keeps the mix in step with who's in the call. */
  setTracks(tracks: MediaStreamTrack[]) {
    const ctx = this.ctx;
    const dest = this.dest;
    if (!ctx || !dest) return;
    const live = new Set(tracks.filter((t) => t.readyState === 'live').map((t) => t.id));
    for (const [id, node] of this.sources)
      if (!live.has(id)) {
        node.disconnect();
        this.sources.delete(id);
      }
    for (const track of tracks)
      if (live.has(track.id) && !this.sources.has(track.id)) {
        const node = ctx.createMediaStreamSource(new MediaStream([track]));
        node.connect(dest);
        this.sources.set(track.id, node);
      }
  }

  /** Stops and waits for the last chunk to upload. */
  async stop() {
    const recorder = this.recorder;
    this.recorder = null;
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder.addEventListener('stop', () => resolve(), { once: true });
        recorder.stop();
      });
    }
    await this.uploads;
    for (const node of this.sources.values()) node.disconnect();
    this.sources.clear();
    await this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.dest = null;
  }
}
