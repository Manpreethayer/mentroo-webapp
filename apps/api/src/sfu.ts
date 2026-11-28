import type { SfuDescription } from '@mentroo/shared';

/**
 * The Cloudflare Realtime SFU's HTTPS API (https://developers.cloudflare.com/realtime/sfu/api/),
 * just the calls Mentroo needs. The SFU has no idea what a board is: it holds one session per
 * person, and we decide which tracks and data channels each session may receive. The app
 * secret never leaves this process.
 *
 * Cloudflare requires one session's changes to be applied one at a time; callers serialize per
 * session (see `withSession` in media.ts).
 */
export interface Sfu {
  /** A new, unconnected session. */
  newSession(): Promise<string>;
  /** Your own mic and camera, offered by the browser. */
  push(
    sessionId: string,
    offer: SfuDescription,
    tracks: { mid: string; trackName: string }[],
  ): Promise<{ answer: SfuDescription }>;
  /** Other people's tracks into this session. The SFU offers; answer with `renegotiate`. */
  pull(
    sessionId: string,
    tracks: { sessionId: string; trackName: string }[],
  ): Promise<{
    offer: SfuDescription | null;
    tracks: { sessionId: string; trackName: string; mid: string | null; error: string | null }[];
  }>;
  renegotiate(sessionId: string, answer: SfuDescription): Promise<void>;
  /** With `offer`, a clean close (returns the answer); without, a forced one (no SDP). */
  closeTracks(
    sessionId: string,
    mids: string[],
    offer?: SfuDescription,
  ): Promise<SfuDescription | null>;
  /** Opens the data channel transport. The SFU offers; answer with `renegotiate`. */
  establishChannels(sessionId: string): Promise<{ offer: SfuDescription }>;
  /** Data channels: your own (`local`) or someone else's (`remote`, by their session). */
  newChannels(
    sessionId: string,
    channels: (
      | { location: 'local'; name: string; reliable: boolean }
      | { location: 'remote'; name: string; sessionId: string; reliable: boolean }
    )[],
  ): Promise<{ name: string; sessionId: string | null; id: number | null; error: string | null }[]>;
  closeChannels(sessionId: string, ids: number[]): Promise<void>;
  /** What the session holds, or null if it's gone. */
  session(sessionId: string): Promise<{
    tracks: { mid: string; status: string; location: string }[];
    channels: { id: number; status: string }[];
  } | null>;
}

export class SfuError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

type Json = Record<string, unknown>;
const description = (v: unknown): SfuDescription | null => {
  const d = v as { type?: string; sdp?: string } | undefined;
  return d?.sdp && (d.type === 'offer' || d.type === 'answer')
    ? { type: d.type, sdp: d.sdp }
    : null;
};

/** Unreliable for positions (the newest wins), reliable for reactions. */
const channelPolicy = (reliable: boolean) =>
  reliable ? { ordered: true } : { ordered: false, maxRetransmits: 0 };

export function createCloudflareSfu(opts: {
  appId: string;
  appSecret: string;
  baseUrl?: string;
  /** Per request; Cloudflare answers in well under a second. */
  timeoutMs?: number;
  fetch?: typeof fetch;
}): Sfu {
  const base = `${opts.baseUrl ?? 'https://rtc.live.cloudflare.com/v1'}/apps/${encodeURIComponent(opts.appId)}`;
  const doFetch = opts.fetch ?? fetch;
  async function call(method: 'GET' | 'POST' | 'PUT', path: string, body?: Json): Promise<Json> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${opts.appSecret}`,
          ...(body && { 'content-type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 6000),
      });
    } catch (err) {
      throw new SfuError('unreachable', `Cloudflare SFU unreachable: ${(err as Error).message}`);
    }
    const text = await res.text();
    let json: Json = {};
    try {
      json = text ? (JSON.parse(text) as Json) : {};
    } catch {
      throw new SfuError(
        'bad_response',
        `Cloudflare SFU answered ${res.status} with non-JSON`,
        res.status,
      );
    }
    if (!res.ok || typeof json.errorCode === 'string')
      throw new SfuError(
        String(json.errorCode ?? `http_${res.status}`),
        String(json.errorDescription ?? `Cloudflare SFU answered ${res.status}`),
        res.status,
      );
    return json;
  }
  const s = (id: string) => `/sessions/${encodeURIComponent(id)}`;

  return {
    async newSession() {
      const json = await call('POST', '/sessions/new');
      if (typeof json.sessionId !== 'string') throw new SfuError('bad_response', 'No sessionId');
      return json.sessionId;
    },
    async push(sessionId, offer, tracks) {
      const json = await call('POST', `${s(sessionId)}/tracks/new`, {
        sessionDescription: offer,
        tracks: tracks.map((t) => ({ location: 'local', mid: t.mid, trackName: t.trackName })),
      });
      const failed = (json.tracks as Json[] | undefined)?.find((t) => t.errorCode);
      if (failed)
        throw new SfuError(String(failed.errorCode), String(failed.errorDescription ?? ''));
      const answer = description(json.sessionDescription);
      if (!answer) throw new SfuError('bad_response', 'No answer to the publish offer');
      return { answer };
    },
    async pull(sessionId, tracks) {
      const json = await call('POST', `${s(sessionId)}/tracks/new`, {
        tracks: tracks.map((t) => ({
          location: 'remote',
          sessionId: t.sessionId,
          trackName: t.trackName,
        })),
      });
      const results = (json.tracks as Json[] | undefined) ?? [];
      return {
        offer: json.requiresImmediateRenegotiation ? description(json.sessionDescription) : null,
        tracks: tracks.map((t) => {
          const r = results.find((x) => x.trackName === t.trackName && x.sessionId === t.sessionId);
          return {
            ...t,
            mid: typeof r?.mid === 'string' && !r.errorCode ? r.mid : null,
            error: r ? ((r.errorCode as string | undefined) ?? null) : 'missing',
          };
        }),
      };
    },
    async renegotiate(sessionId, answer) {
      await call('PUT', `${s(sessionId)}/renegotiate`, { sessionDescription: answer });
    },
    async closeTracks(sessionId, mids, offer) {
      const json = await call('PUT', `${s(sessionId)}/tracks/close`, {
        tracks: mids.map((mid) => ({ mid })),
        force: !offer,
        ...(offer && { sessionDescription: offer }),
      });
      return description(json.sessionDescription);
    },
    async establishChannels(sessionId) {
      const json = await call('POST', `${s(sessionId)}/datachannels/establish`, {
        dataChannel: { location: 'remote', dataChannelName: 'server-events' },
      });
      const offer = description(json.sessionDescription);
      if (!offer) throw new SfuError('bad_response', 'No offer for the data channel transport');
      return { offer };
    },
    async newChannels(sessionId, channels) {
      const json = await call('POST', `${s(sessionId)}/datachannels/new`, {
        dataChannels: channels.map((c) => ({
          location: c.location,
          dataChannelName: c.name,
          ...(c.location === 'remote' && { sessionId: c.sessionId }),
          ...channelPolicy(c.reliable),
        })),
      });
      const results = (json.dataChannels as Json[] | undefined) ?? [];
      return channels.map((c, i) => {
        const r = results.at(i);
        return {
          name: c.name,
          sessionId: c.location === 'remote' ? c.sessionId : null,
          id: typeof r?.id === 'number' && !r.errorCode ? r.id : null,
          error: r ? ((r.errorCode as string | undefined) ?? null) : 'missing',
        };
      });
    },
    async closeChannels(sessionId, ids) {
      if (ids.length)
        await call('PUT', `${s(sessionId)}/datachannels/close`, {
          dataChannels: ids.map((id) => ({ id })),
        });
    },
    async session(sessionId) {
      try {
        const json = await call('GET', s(sessionId));
        return {
          tracks: ((json.tracks as Json[] | undefined) ?? []).map((t) => ({
            mid: String(t.mid ?? ''),
            status: String(t.status ?? ''),
            location: String(t.location ?? ''),
          })),
          channels: ((json.dataChannels as Json[] | undefined) ?? []).map((c) => ({
            id: Number(c.id),
            status: String(c.status ?? ''),
          })),
        };
      } catch (err) {
        if (
          err instanceof SfuError &&
          (err.code === 'not_found' || err.status === 404 || err.status === 410)
        )
          return null;
        throw err;
      }
    },
  };
}
