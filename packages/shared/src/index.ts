import { z } from 'zod';
import { LIMITS } from './constants';
import { textLimit } from './text-schema';

export {
  AGREEMENT_VERSION,
  DOC,
  FEATURES,
  LIMITS,
  NOTEBOOK,
  notebookName,
  resolveFeatures,
} from './constants';
export { IGNORED_ERRORS, MINIMAL_DATA_COLLECTION, scrubReport, withoutSecrets } from './scrub';

/* ---------------------------------------------------------------- shared shapes */

export const DisplayName = z
  .string()
  .trim()
  .min(1)
  .refine(...textLimit(LIMITS.displayName));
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

/* ---------------------------------------------------------------- pages */

/**
 * Lists come in pages. `cursor` is opaque: pass back the `nextCursor` of the last page; it's
 * null when there's nothing more.
 */
export const PageQuery = z.object({
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/* ---------------------------------------------------------------- boards */

export const BoardTitle = z
  .string()
  .trim()
  .min(1)
  .refine(...textLimit(LIMITS.boardTitle));

/** A saved board on the owner's dashboard. */
export const BoardSummary = z.object({
  collectionTitle: z.string().nullable().optional(),
  allowCloning: z.boolean().optional(),
  collectionId: Uuid.nullable().optional(),
  id: Uuid,
  title: z.string(),
  savedAt: z.string(),
  lastSessionAt: z.string().nullable(),
  sessionCount: z.number().int(),
  /** Everyone on the board, the owner included. */
  memberCount: z.number().int(),
  /** Who owns it: set for boards shared with you. */
  ownerName: z.string().nullable(),
  /** When it was deleted: set for deleted boards. */
  deletedAt: z.string().nullable(),
  /** A small picture of the drawing (null until someone has drawn on it). */
  previewUrl: z.string().nullable(),
});
export type BoardSummary = z.infer<typeof BoardSummary>;

/** Which boards a list shows: yours, ones you were invited to, or ones you deleted. */
export const BoardScope = z.enum(['owned', 'shared', 'deleted']);
export type BoardScope = z.infer<typeof BoardScope>;

export const BoardListQuery = PageQuery.extend({
  scope: BoardScope.optional(),
  collection: z.union([Uuid, z.literal('root')]).optional(),
  /** Search by name. */
  q: z
    .string()
    .trim()
    .refine(...textLimit(LIMITS.search))
    .optional(),
});
export type BoardListQuery = z.infer<typeof BoardListQuery>;

/** Create a saved board, rename one, or save a quick board: all just need a title. */
export const BoardTitleBody = z.object({ title: BoardTitle });

export const CollectionSharing = z.enum(['private', 'viewer', 'editor']);
export type CollectionSharing = z.infer<typeof CollectionSharing>;
export const Permission = z.enum(['viewer', 'editor']);
export type Permission = z.infer<typeof Permission>;
export const InvitePerson = z.object({
  email: z.string().trim().toLowerCase().max(LIMITS.email).pipe(z.email()),
  permission: Permission,
});
export const Collection = z.object({
  hasInvites: z.boolean().optional(),
  id: Uuid,
  title: z.string(),
  owner: z.boolean(),
  ownerName: z.string(),
  sharing: CollectionSharing,
  allowCloning: z.boolean(),
  boardCount: z.number().int(),
  previewUrl: z.string().nullable().optional(),
  inviteUrl: z.string().nullable(),
});
export type Collection = z.infer<typeof Collection>;
export const CollectionTarget = z.object({
  collectionId: Uuid.nullable(),
  expectedSharing: CollectionSharing.default('private'),
  expectedCloning: z.boolean().default(false),
  expectedInvites: z.boolean().default(false),
});
export const CreateBoardBody = BoardTitleBody.extend(CollectionTarget.partial().shape);
export const BoardRole = z.enum(['owner', 'participant']);
export type BoardRole = z.infer<typeof BoardRole>;

export const MemberQuery = PageQuery.extend({
  q: z
    .string()
    .trim()
    .refine(...textLimit(LIMITS.search))
    .optional(),
});
export type MemberQuery = z.infer<typeof MemberQuery>;
export const AccessMember = z.object({
  id: Uuid,
  name: z.string(),
  joinedAt: z.string(),
  email: z.string(),
  permission: Permission,
  pending: z.boolean(),
  viaBoard: z.boolean(),
  viaCollection: z.boolean(),
});
export type AccessMember = z.infer<typeof AccessMember>;

export const Board = z.object({
  sharing: CollectionSharing.optional(),
  id: Uuid,
  title: z.string(),
  role: BoardRole,
  collection: z
    .object({ id: Uuid, title: z.string(), shared: z.boolean().optional() })
    .nullable()
    .optional(),
  collectionViewer: z.boolean().optional(),
  /** On the owner's dashboard; false for a quick board nobody has saved yet. */
  saved: z.boolean(),
  ownerName: z.string(),
  /** Only for the owner: the link participants join with. */
  inviteUrl: z.string().nullable(),
  expiresAt: z.string().nullable(),
  /** Off: only the owner can draw; everyone else watches (a talk, a demo). */
  everyoneCanDraw: z.boolean(),
  allowCloning: z.boolean(),
  activeSession: z
    .object({ id: Uuid, startedAt: z.string(), endsAt: z.string().nullable() })
    .nullable(),
  /** A drawing board, or a room for reading one book together. */
  kind: z.enum(['board', 'reading']),
  /** A reading room's book. */
  bookId: Uuid.nullable(),
});
export type Board = z.infer<typeof Board>;

export const QuickBoardBody = z.object({
  title: BoardTitle.optional(),
});

export const BoardSettingsBody = z
  .object({
    sharing: CollectionSharing.optional(),
    everyoneCanDraw: z.boolean().optional(),
    allowCloning: z.boolean().optional(),
  })
  .refine(
    (s) =>
      s.sharing !== undefined || s.everyoneCanDraw !== undefined || s.allowCloning !== undefined,
  );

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

/** A replay in the list of all your replays: the session and which board it was on. */
export const SessionListItem = Session.extend({ boardTitle: z.string() });
export type SessionListItem = z.infer<typeof SessionListItem>;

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
  audio: z.array(AudioSegment),
});
export type Replay = z.infer<typeof Replay>;

/** A session's changes, in order, a page at a time (an hour of drawing can be many MB). */
export const ReplayUpdatesQuery = z.object({
  /** The `next` of the previous page; omit for the first. */
  after: z.coerce.number().int().min(0).optional(),
});
export const ReplayUpdates = z.object({
  /** [msFromStart, base64 Yjs update] */
  updates: z.array(z.tuple([z.number().int(), z.string()])),
  next: z.number().int().nullable(),
});
export type ReplayUpdates = z.infer<typeof ReplayUpdates>;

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
  /** The tracks to receive, from any number of people in the call (by their SFU session). */
  tracks: z
    .array(
      z.object({
        remoteSessionId: z.string().min(1).max(200),
        trackName: z.enum(['audio', 'video']),
      }),
    )
    .min(1)
    .max(50),
});
export const PullResult = z.object({
  offer: SfuDescription.nullable(),
  tracks: z.array(
    z.object({
      remoteSessionId: z.string(),
      trackName: z.string(),
      mid: z.string().nullable(),
      error: z.string().nullable(),
    }),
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
  /** The PDF page you're reading, so people following you turn to it too. */
  reading?: { doc: string; page: number } | null;
  /** Your pointer on a PDF page (PDF points), while you hold the laser there. */
  readerLaser?: { doc: string; page: number; x: number; y: number } | null;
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

/* ------------------------------------------------------------------ PDF reader */

export const DocumentName = z
  .string()
  .trim()
  .min(1)
  .refine(...textLimit(LIMITS.documentName));

/** Start uploading a book: the API answers with where to put the bytes. */
export const CreateBookBody = z.object({
  name: DocumentName,
  bytes: z.number().int().positive().max(LIMITS.documentBytes),
  pages: z.number().int().positive().max(20_000),
});
export type CreateBookBody = z.infer<typeof CreateBookBody>;

/** How far you are in a book, from your notebook: pages read, the last one, cards due. */
export const BookProgress = z.object({
  read: z.number().int(),
  last: z.number().int(),
  cards: z.number().int(),
  due: z.number().int(),
});
export type BookProgress = z.infer<typeof BookProgress>;

export const Book = z.object({
  id: Uuid,
  name: z.string(),
  bytes: z.number().int(),
  pages: z.number().int(),
  ownerId: Uuid,
  createdAt: z.string(),
  coverUrl: z.string().nullable(),
  /** In your own library (else you read it through a board). */
  mine: z.boolean(),
  progress: BookProgress.nullable(),
});
export type Book = z.infer<typeof Book>;

export const BookUpload = z.object({
  book: Book,
  uploadUrl: z.string(),
  /** Send these with the upload (they're part of its signature). */
  uploadHeaders: z.record(z.string(), z.string()),
});
export type BookUpload = z.infer<typeof BookUpload>;

export const RenameBookBody = z.object({ name: DocumentName });

/** A book someone invited you to read with them: their book, in its reading room. */
export const SharedBook = z.object({
  roomId: Uuid,
  ownerName: z.string(),
  book: Book,
});
export type SharedBook = z.infer<typeof SharedBook>;

/** Something you opened lately, for the sidebar: a drawing board or a book. */
export const RecentItem = z.object({
  collectionId: Uuid.nullable().optional(),
  allowCloning: z.boolean().optional(),
  kind: z.enum(['board', 'book']),
  id: Uuid,
  title: z.string(),
  /** Where it opens: a board, your book, or a book's reading room. */
  href: z.string(),
  at: z.string(),
  /** Someone else's: whose. */
  ownerName: z.string().nullable(),
});
export type RecentItem = z.infer<typeof RecentItem>;

/** What the board's doc keeps about a book on it (DOC.documents). */
export interface DocumentMeta {
  name: string;
  pages: number;
  bytes: number;
  addedBy: string;
  created: number;
}

/**
 * A mark on a PDF page, in PDF points (the page's own units, so it stays put at any zoom).
 * `rects` for a highlight over text ([x, y, w, h] each); `points` for pen and marker strokes,
 * flattened [x0, y0, x1, y1, …].
 */
export interface ReaderMark {
  doc: string;
  page: number;
  kind: 'highlight' | 'pen' | 'marker';
  color: string;
  width?: number;
  rects?: [number, number, number, number][];
  points?: number[];
  by: string;
  /** Their name when they made it (people leave boards; the list still says who). */
  name?: string;
  at: number;
  /** A highlight's words, as selected (for the notes list, export and flashcards). */
  text?: string;
  /** Your note on it. */
  note?: string;
}

export interface ReaderBookmark {
  doc: string;
  page: number;
  name: string;
  by: string;
  at: number;
}

/** How far you are in a PDF: the pages you've spent time on ("1-12,15") and the last one. */
export interface ReadingProgress {
  read: string;
  last: number;
  at: number;
}

/**
 * A flashcard, made from a highlight. Learned with a simple spaced repetition: right answers
 * move it up a box and it comes back later; a miss puts it back to the first box.
 */
export interface Flashcard {
  doc: string;
  page: number;
  /** The highlight it came from (shared or private), if it still exists. */
  mark?: string;
  front: string;
  back: string;
  box: number;
  due: number;
  created: number;
}

/** A page being read; `open: false` when the reader is closed. */
export interface ReaderPosition {
  doc: string;
  page: number;
  open: boolean;
  full?: boolean;
}

/** Stateless messages the collab server sends to everyone on a board. */
export type CollabEvent =
  | { type: 'board.cloning'; allowCloning: boolean }
  | { type: 'session.started'; sessionId: string; startedAt: string; endsAt: string | null }
  | { type: 'session.ended'; sessionId: string }
  /** Sent only to the people it's about (one person, or everyone but the owner). */
  | { type: 'call.muted' }
  | { type: 'board.permission'; canDraw: boolean }
  | { type: 'board.removed' }
  | { type: 'board.settings'; everyoneCanDraw: boolean };

/** Redis channel for the owner's actions on people: the collab server delivers them. */
export const SNAPSHOT_CHANNEL = 'mentroo:copy-snapshot';
export const PEOPLE_CHANNEL = 'mentroo:people';
export type PeopleSignal =
  | { boardId: string; action: 'board-access'; userId?: string }
  | { boardId: string; action: 'cloning'; allowCloning: boolean }
  | { action: 'account-deleted'; userId: string }
  | { action: 'collection'; collectionId: string; boardId?: string; userId?: string }
  | { boardId: string; action: 'mute'; userId: string | 'everyone' }
  | { boardId: string; action: 'remove'; userId: string }
  | { boardId: string; action: 'settings'; everyoneCanDraw: boolean }
  /** The owner deleted the board: everyone on it is shown out. */
  | { boardId: string; action: 'deleted' };

/** Redis channel the API publishes session starts/ends on; the collab server relays them. */
export const SESSION_CHANNEL = 'mentroo:sessions';

/**
 * Redis keys the collab servers keep fresh while someone is on a board that's being recorded.
 * A session whose key has run out is abandoned, and the API ends it.
 */
export const LIVE = {
  idleSeconds: 15 * 60,
  key: (sessionId: string) => `mentroo:live:${sessionId}`,
  /** When these marks began, so an emptied Redis isn't mistaken for empty boards. */
  sinceKey: 'mentroo:live:since',
} as const;
export interface SessionSignal {
  boardId: string;
  event: CollabEvent;
}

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
export * from './portfolio';
