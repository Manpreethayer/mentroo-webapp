import { and, boardMembers, eq, inArray } from '@mentroo/db';
import {
  CloseTracksBody,
  MediaSession,
  PullBody,
  PullResult,
  PushBody,
  RenegotiateBody,
  Uuid,
} from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, requireBoard } from '../access';
import { HttpError } from '../app';
import { isGone, SessionBusyError } from '../media';
import { SfuError } from '../sfu';

const Params = z.object({ id: Uuid });

/**
 * The call on a board, over the Cloudflare SFU. Every participant holds one SFU session on one
 * RTCPeerConnection: they push their mic and camera, and pull the tracks of the others on the
 * same board (whose session ids they learn from Yjs awareness). The app secret stays here.
 */
export const mediaRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, turn } = app.deps;
  const media = () => {
    if (!app.deps.media)
      throw new HttpError(503, 'calls_unavailable', 'Calls are not set up on this server yet.');
    return app.deps.media;
  };

  /** The caller's own SFU session, on this board. */
  async function own(boardId: string, userId: string, sessionId: string) {
    const owner = await media().owner(sessionId);
    if (!owner || owner.boardId !== boardId || owner.userId !== userId)
      throw new HttpError(
        404,
        'session_not_found',
        'Your call connection expired. Rejoin the call.',
      );
  }

  const sfuCall = async <T>(sessionId: string, fn: () => Promise<T>) => {
    try {
      return await media().withSession(sessionId, fn);
    } catch (err) {
      if (err instanceof SessionBusyError) throw new HttpError(409, 'busy', err.message);
      if (err instanceof SfuError) {
        app.log.warn({ code: err.code, status: err.status }, 'sfu call failed');
        throw new HttpError(502, 'sfu_error', 'The call service did not answer. Try again.');
      }
      throw err;
    }
  };

  app.post(
    '/boards/:id/media/session',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { params: Params, response: { 200: MediaSession } },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const m = media();
      let sessionId: string;
      try {
        sessionId = await m.sfu.newSession();
      } catch (err) {
        app.log.warn({ err }, 'sfu session failed');
        throw new HttpError(502, 'sfu_error', 'The call service did not answer. Try again.');
      }
      await m.register(sessionId, { boardId: req.params.id, userId: user.id });
      const iceServers = await turn.iceServers().catch((err) => {
        app.log.warn({ err }, 'TURN credentials failed; continuing with STUN only');
        return [{ urls: ['stun:stun.cloudflare.com:3478'] }];
      });
      return { sessionId, iceServers };
    },
  );

  app.post(
    '/boards/:id/media/push',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: Params,
        body: PushBody.refine(
          (body) => FEATURES.videoCalls || body.tracks.every((t) => t.trackName === 'audio'),
        ),
        response: {
          200: z.object({
            answer: z.object({ type: z.enum(['offer', 'answer']), sdp: z.string() }),
          }),
        },
      },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      await own(req.params.id, user.id, req.body.sessionId);
      const { sessionId, offer, tracks } = req.body;
      return sfuCall(sessionId, () => media().sfu.push(sessionId, offer, tracks));
    },
  );

  app.post(
    '/boards/:id/media/pull',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: Params,
        body: PullBody.refine(
          (body) => FEATURES.videoCalls || body.tracks.every((t) => t.trackName === 'audio'),
        ),
        response: { 200: PullResult },
      },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      await own(req.params.id, user.id, req.body.sessionId);
      const { sessionId, tracks } = req.body;
      // Only tracks of people on this same board, and still on it. Anyone else is reported back
      // as gone: one person leaving mustn't cost you the rest of the call.
      const owners = await media().owners([...new Set(tracks.map((t) => t.remoteSessionId))]);
      const userIds = [...owners.values()]
        .filter((o) => o.boardId === req.params.id)
        .map((o) => o.userId);
      const members = new Set(
        userIds.length
          ? (
              await db
                .select({ id: boardMembers.userId })
                .from(boardMembers)
                .where(
                  and(
                    eq(boardMembers.boardId, req.params.id),
                    inArray(boardMembers.userId, userIds),
                  ),
                )
            ).map((m) => m.id)
          : [],
      );
      const allowed = tracks.filter((t) => {
        const o = owners.get(t.remoteSessionId);
        return o?.boardId === req.params.id && members.has(o.userId);
      });
      const gone = tracks
        .filter((t) => !allowed.includes(t))
        .map((t) => ({ ...t, mid: null, error: 'gone' }));
      if (!allowed.length) return { offer: null, tracks: gone };
      const result = await sfuCall(sessionId, () =>
        media().sfu.pull(
          sessionId,
          allowed.map((t) => ({ sessionId: t.remoteSessionId, trackName: t.trackName })),
        ),
      );
      return {
        offer: result.offer,
        tracks: [
          ...result.tracks.map((t) => ({
            remoteSessionId: t.sessionId,
            trackName: t.trackName,
            mid: t.mid,
            error: t.error,
          })),
          ...gone,
        ],
      };
    },
  );

  app.post(
    '/boards/:id/media/renegotiate',
    { onRequest: app.authenticateGuest, schema: { params: Params, body: RenegotiateBody } },
    async (req) => {
      const user = currentUser(req);
      await own(req.params.id, user.id, req.body.sessionId);
      const { sessionId, answer } = req.body;
      await sfuCall(sessionId, () => media().sfu.renegotiate(sessionId, answer));
      return { ok: true };
    },
  );

  app.post(
    '/boards/:id/media/close',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: Params,
        body: CloseTracksBody,
        response: {
          200: z.object({
            answer: z.object({ type: z.enum(['offer', 'answer']), sdp: z.string() }).nullable(),
          }),
        },
      },
    },
    async (req) => {
      const user = currentUser(req);
      await own(req.params.id, user.id, req.body.sessionId);
      const { sessionId, mids, offer } = req.body;
      try {
        const answer = await media().withSession(sessionId, () =>
          media().sfu.closeTracks(sessionId, mids, offer),
        );
        return { answer };
      } catch (err) {
        if (isGone(err)) return { answer: null };
        throw err;
      }
    },
  );
};
