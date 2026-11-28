import { z } from 'zod';

/* ---------------------------------------------------------------- limits */

export const LIMITS = {
  /** A session started by a guest (no account) ends after this. */
  guestSessionMs: 60 * 60 * 1000,
  /** A guest's board is deleted this long after it was made, unless they sign in. */
  guestBoardTtlMs: 7 * 24 * 60 * 60 * 1000,
  /** Free plan: saved boards per account. */
  freeBoards: 3,
  displayName: 40,
  boardTitle: 80,
  imageBytes: 10 * 1024 * 1024,
  audioChunkBytes: 4 * 1024 * 1024,
} as const;

/* ---------------------------------------------------------------- shared shapes */

export const DisplayName = z.string().trim().min(1).max(LIMITS.displayName);
export const Uuid = z.uuid();

export const SfuDescription = z.object({
  type: z.enum(['offer', 'answer']),
  sdp: z.string().min(1).max(200_000),
});
export type SfuDescription = z.infer<typeof SfuDescription>;

export const IceServer = z.object({
  urls: z.array(z.string()),
  username: z.string().optional(),
  credential: z.string().optional(),
});
export type IceServer = z.infer<typeof IceServer>;

/* ---------------------------------------------------------------- me */

export const Me = z.object({
  id: Uuid,
  displayName: z.string(),
  isGuest: z.boolean(),
  email: z.string().nullable(),
});
export type Me = z.infer<typeof Me>;

export const UpdateMeBody = z.object({ displayName: DisplayName });

/* ---------------------------------------------------------------- boards */

export const BoardTitle = z.string().trim().min(1).max(LIMITS.boardTitle);

/** A saved board on the owner's dashboard. */
export const BoardSummary = z.object({
  id: Uuid,
  title: z.string(),
  savedAt: z.string(),
  lastSessionAt: z.string().nullable(),
  sessionCount: z.number().int(),
});
export type BoardSummary = z.infer<typeof BoardSummary>;

/** Create a saved board, rename one, or save a quick board: all just need a title. */
export const BoardTitleBody = z.object({ title: BoardTitle });

export const BoardRole = z.enum(['owner', 'participant']);
export type BoardRole = z.infer<typeof BoardRole>;

export const Board = z.object({
  id: Uuid,
  title: z.string(),
  role: BoardRole,
  /** On the owner's dashboard; false for a quick board nobody has saved yet. */
  saved: z.boolean(),
  ownerName: z.string(),
  /** Only for the owner: the link participants join with. */
  inviteUrl: z.string().nullable(),
  expiresAt: z.string().nullable(),
  /** Off: only the owner can draw; everyone else watches (a talk, a demo). */
  everyoneCanDraw: z.boolean(),
  activeSession: z
    .object({ id: Uuid, startedAt: z.string(), endsAt: z.string().nullable() })
    .nullable(),
});
export type Board = z.infer<typeof Board>;

export const QuickBoardBody = z.object({
  title: BoardTitle.optional(),
});

export const BoardSettingsBody = z.object({ everyoneCanDraw: z.boolean() });

export const JoinBoardBody = z.object({ token: z.string().min(8).max(200) });

/* ---------------------------------------------------------------- sessions & replay */

export const Session = z.object({
  id: Uuid,
  boardId: Uuid,
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  durationMs: z.number().int().nullable(),
  hasAudio: z.boolean(),
});
export type Session = z.infer<typeof Session>;

export const AudioSegment = z.object({
  segment: z.number().int(),
  /** Milliseconds from the session start. */
  offsetMs: z.number().int(),
  mime: z.string(),
  /** Signed URLs, in order; concatenated they make one playable file. */
  chunks: z.array(z.string()),
});
export type AudioSegment = z.infer<typeof AudioSegment>;

export const Replay = z.object({
  session: Session,
  /** Base64 Yjs update: the board when the session began (empty for a fresh board). */
  startState: z.string(),
  /** [msFromStart, base64 Yjs update] */
  updates: z.array(z.tuple([z.number().int(), z.string()])),
  audio: z.array(AudioSegment),
});
export type Replay = z.infer<typeof Replay>;

/* ---------------------------------------------------------------- media (Cloudflare SFU) */

export const MediaSession = z.object({
  sessionId: z.string(),
  iceServers: z.array(IceServer),
});

export const PushBody = z.object({
  sessionId: z.string().min(1).max(200),
  offer: SfuDescription,
  tracks: z
    .array(z.object({ mid: z.string().min(1).max(20), trackName: z.enum(['audio', 'video']) }))
    .min(1)
    .max(2),
});

export const PullBody = z.object({
  sessionId: z.string().min(1).max(200),
  /** The other participant's SFU session and the tracks to receive from it. */
  remoteSessionId: z.string().min(1).max(200),
  trackNames: z
    .array(z.enum(['audio', 'video']))
    .min(1)
    .max(2),
});
export const PullResult = z.object({
  offer: SfuDescription.nullable(),
  tracks: z.array(
    z.object({ trackName: z.string(), mid: z.string().nullable(), error: z.string().nullable() }),
  ),
});

export const RenegotiateBody = z.object({
  sessionId: z.string().min(1).max(200),
  answer: SfuDescription,
});

export const CloseTracksBody = z.object({
  sessionId: z.string().min(1).max(200),
  mids: z.array(z.string().min(1).max(20)).min(1).max(20),
  offer: SfuDescription.optional(),
});

/* ---------------------------------------------------------------- collab awareness */

/**
 * What each participant shares through Yjs awareness on the board document: who they are,
 * where their pointer is, and which SFU tracks others can pull to see and hear them.
 */
export interface Presence {
  user: { id: string; name: string; color: string; owner: boolean };
  pointer?: { x: number; y: number; tool: 'pointer' | 'laser' } | null;
  /** Mouse or pen pressed: other people draw your laser trail only while it's down. */
  button?: 'up' | 'down';
  /** What you have selected, so others see it outlined in your colour. */
  selected?: Record<string, true>;
  /** 'away' while the tab is hidden: your cursor fades on other screens. */
  userState?: 'active' | 'away';
  /** The awareness client id you're following, if any. */
  follow?: number | null;
  /** The part of the board you can see, [minX, minY, maxX, maxY]; only while someone follows you. */
  view?: [number, number, number, number] | null;
  /** Presenting (hosts only): everyone else follows your view; `slide` is 0-based. */
  presenting?: { slide: number; total: number } | null;
  /** `tracks` are what was published (pull all of them); `camOn`/`micOn` are the toggles. */
  media?: {
    sessionId: string;
    tracks: ('audio' | 'video')[];
    camOn: boolean;
    micOn: boolean;
  } | null;
}

/** Stateless messages the collab server sends to everyone on a board. */
export type CollabEvent =
  | { type: 'session.started'; sessionId: string; startedAt: string; endsAt: string | null }
  | { type: 'session.ended'; sessionId: string }
  /** Sent only to the people it's about (one person, or everyone but the owner). */
  | { type: 'call.muted' }
  | { type: 'board.removed' }
  | { type: 'board.settings'; everyoneCanDraw: boolean };

/** Redis channel for the owner's actions on people: the collab server delivers them. */
export const PEOPLE_CHANNEL = 'mentroo:people';
export type PeopleSignal =
  | { boardId: string; action: 'mute'; userId: string | 'everyone' }
  | { boardId: string; action: 'remove'; userId: string }
  | { boardId: string; action: 'settings'; everyoneCanDraw: boolean };

/** Redis channel the API publishes session starts/ends on; the collab server relays them. */
export const SESSION_CHANNEL = 'mentroo:sessions';
export interface SessionSignal {
  boardId: string;
  event: CollabEvent;
}

/** The Yjs document layout every client and the server agree on. */
export const DOC = {
  /** Y.Map<elementId, ExcalidrawElement as JSON> */
  elements: 'elements',
  /** Y.Map<fileId, { mimeType, created }> — bytes are fetched from the API. */
  files: 'files',
} as const;

/**
 * A person's colour, from their user id: the same formula Excalidraw uses for cursors,
 * so the avatar in the People panel and the call matches their cursor on the board.
 * Light pastel: put dark text on it.
 */
export const colorFor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = ((h << 5) - h + id.charCodeAt(i)) | 0;
  return `hsl(${(Math.abs(h) % 37) * 10}, 100%, 83%)`;
};

export const b64 = {
  encode(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  decode(s: string): Uint8Array {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};
