import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Raw bytes (Yjs state and updates). */
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength),
  fromDriver: (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
});

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/**
 * One row per Supabase user, created on first API call. `id` is `auth.users.id`. Guests
 * (anonymous sign-ins) get a row too; when they link an identity the id stays the same, so
 * everything they own carries over.
 */
export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(),
  displayName: text('display_name').notNull(),
  createdAt: createdAt(),
});

/** One immutable acknowledgement per policy release, including anonymous guests. */
export const agreements = pgTable(
  'agreements',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.version] })],
).enableRLS();

export const collections = pgTable(
  'collections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    allowCloning: boolean('allow_cloning').notNull().default(false),
    sharing: text('sharing', { enum: ['private', 'viewer', 'editor'] })
      .notNull()
      .default('private'),
    inviteVersion: integer('invite_version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [index('collections_owner_idx').on(t.ownerId)],
);

export const boards = pgTable(
  'boards',
  {
    collectionId: uuid('collection_id').references(() => collections.id, { onDelete: 'set null' }),
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /**
     * `board`: a drawing board. `reading`: a room for reading one book together (the call,
     * people, follow and recording of a board, with the book instead of a canvas).
     */
    kind: text('kind', { enum: ['board', 'reading'] })
      .notNull()
      .default('board'),
    /**
     * When the owner named it and put it on their dashboard. Null for a quick board, e.g. one
     * started from the landing page, until they save it.
     */
    savedAt: timestamp('saved_at', { withTimezone: true }),
    /** Hidden from the dashboard; the board and its replays are kept. */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** Off: only the owner can draw; everyone else on the board watches. */
    allowCloning: boolean('allow_cloning').notNull().default(false),
    sharing: text('sharing', { enum: ['private', 'viewer', 'editor'] })
      .notNull()
      .default('private'),
    everyoneCanDraw: boolean('everyone_can_draw').notNull().default(true),
    /** Bumped to revoke every invite link shared so far. */
    inviteVersion: integer('invite_version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    lastSessionAt: timestamp('last_session_at', { withTimezone: true }),
    /** Set while the owner is a guest: the board is deleted after this unless they sign in. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** A small picture of the drawing, for the board's card (sent by a browser that drew). */
    previewKey: text('preview_key'),
    previewAt: timestamp('preview_at', { withTimezone: true }),
  },
  (t) => [
    index('boards_collection_idx').on(t.collectionId),
    index('boards_owner_idx').on(t.ownerId),
    /** The dashboard: a host's saved boards, most recently used first (keyset pages). */
    index('boards_dashboard_idx')
      // Ascending: Postgres reads it backwards for `order by … desc, id desc`.
      .on(t.ownerId, sql`coalesce(${t.lastSessionAt}, ${t.savedAt})`, t.id)
      .where(sql`${t.savedAt} is not null and ${t.archivedAt} is null`),
    index('boards_expires_idx').on(t.expiresAt).where(sql`${t.expiresAt} is not null`),
    /** Deleted boards: the owner's list of them, and finding the ones to erase. */
    index('boards_archived_idx').on(t.archivedAt).where(sql`${t.archivedAt} is not null`),
  ],
);

// Named grants survive link resets. A pending grant is claimed by the signed-in
// recipient only. A membership without an invitation is bound to general access.
export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    boardId: uuid('board_id').references(() => boards.id, { onDelete: 'cascade' }),
    collectionId: uuid('collection_id').references(() => collections.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    permission: text('permission', { enum: ['viewer', 'editor'] }).notNull(),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    check('invitation_target', sql`num_nonnulls(${t.boardId},${t.collectionId}) = 1`),
    check('invitation_permission', sql`${t.permission} in ('viewer','editor')`),
    uniqueIndex('invitations_board_email').on(t.boardId, t.email),
    uniqueIndex('invitations_collection_email').on(t.collectionId, t.email),
    index('invitations_pending').on(t.email).where(sql`${t.userId} is null`),
    index('invitations_user').on(t.userId),
  ],
);

export const collectionMembers = pgTable(
  'collection_members',
  {
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    invitationId: uuid('invitation_id').references(() => invitations.id, { onDelete: 'cascade' }),
    joinedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.userId] }),
    index('collection_members_invite_idx').on(t.invitationId),
    index('collection_members_user_idx').on(t.userId),
  ],
);

/** The owner is shown as the host; everyone who joined with the invite link is a participant. */
export type BoardRole = 'owner' | 'participant';

export const boardMembers = pgTable(
  'board_members',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    role: text('role').$type<BoardRole>().notNull(),
    invitationId: uuid('invitation_id').references(() => invitations.id, { onDelete: 'cascade' }),
    joinedAt: createdAt(),
    /** When they last opened it: the sidebar's Recent. */
    openedAt: timestamp('opened_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.boardId, t.userId] }),
    index('board_members_invite_idx').on(t.invitationId),
    index('board_members_user_idx').on(t.userId),
    index('board_members_recent_idx').on(t.userId, t.openedAt),
  ],
);

/** The board's Yjs document, written by the collab server (debounced). */
export const boardDocs = pgTable('board_docs', {
  boardId: uuid('board_id')
    .primaryKey()
    .references(() => boards.id, { onDelete: 'cascade' }),
  state: bytea('state').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Images on a board. The element stores `fileId`; the bytes live in object storage. */
export const boardFiles = pgTable(
  'board_files',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    fileId: text('file_id').notNull(),
    key: text('key').notNull(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.fileId] })],
);

/**
 * Books (PDFs: textbooks, notes, papers) in someone's library. The browser uploads the file
 * straight to storage with a signed URL; `ready` turns true once the API has checked what
 * arrived. A cover (page one, small) sits beside it, for the library page.
 */
export const books = pgTable(
  'books',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    key: text('key').notNull(),
    coverKey: text('cover_key'),
    bytes: integer('bytes').notNull(),
    pages: integer('pages').notNull(),
    ready: boolean('ready').notNull().default(false),
    createdAt: createdAt(),
    /** When its owner last opened it: the sidebar's Recent. */
    openedAt: timestamp('opened_at', { withTimezone: true }),
  },
  (t) => [index('books_owner_idx').on(t.ownerId, t.createdAt)],
);

/**
 * A book brought onto a board to read together. Everyone on the board can then read it, and
 * the board's Yjs doc holds the shared marks and bookmarks on it.
 */
export const boardBooks = pgTable(
  'board_books',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    addedBy: uuid('added_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.boardId, t.bookId] }),
    index('board_books_book_idx').on(t.bookId),
  ],
);

/**
 * Each person's own notebook on a book: their private marks, notes, progress, flashcards and
 * bookmarks (a Yjs doc only they open). The same whether they read alone or on a board.
 */
export const bookNotebooks = pgTable(
  'book_notebooks',
  {
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    state: bytea('state').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.bookId, t.userId] }),
    index('book_notebooks_user_idx').on(t.userId),
  ],
);

/**
 * One session: from "Start session" to "End session". Replay = `start_state` plus every update
 * in `session_updates`, in order, alongside the audio in `session_audio`.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    startedBy: uuid('started_by')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    /** Guests' sessions end on their own at this time; null for accounts. */
    endsAt: timestamp('ends_at', { withTimezone: true }),
    /** The board as it was when the session started (written by the collab server). */
    startState: bytea('start_state'),
  },
  (t) => [
    /** A board's sessions, newest first, in keyset pages. */
    index('sessions_board_idx').on(t.boardId, t.startedAt, t.id),
    /** At most one running session per board. */
    uniqueIndex('sessions_running_uq').on(t.boardId).where(sql`${t.endedAt} is null`),
    /** Running sessions, to find the abandoned ones. */
    index('sessions_live_idx').on(t.id).where(sql`${t.endedAt} is null`),
    index('sessions_ends_idx')
      .on(t.endsAt)
      .where(sql`${t.endedAt} is null and ${t.endsAt} is not null`),
  ],
);

export const sessionUpdates = pgTable(
  'session_updates',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    at: timestamp('at', { withTimezone: true, precision: 3 }).notNull(),
    update: bytea('update').notNull(),
  },
  (t) => [index('session_updates_session_idx').on(t.sessionId, t.id)],
);

/**
 * Session audio, recorded in the owner's browser. A recording that restarts (a reload) starts
 * a new `segment`; chunks within a segment concatenate into one playable file.
 */
export const sessionAudio = pgTable(
  'session_audio',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    segment: integer('segment').notNull(),
    chunk: integer('chunk').notNull(),
    /** When this segment began recording; chunk 0's value is the segment's offset in the session. */
    segmentStartedAt: timestamp('segment_started_at', {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    mime: text('mime').notNull(),
    key: text('key').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.segment, t.chunk] })],
);

// Separate rows keep edits completely independent of the live projection.
// The public lookup uses the unique handle index and never selects the private draft.
export const pageDrafts = pgTable('page_drafts', {
  ownerId: uuid('owner_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  data: jsonb('data').notNull(),
  revision: integer('revision').notNull(),
});
export const publicPages = pgTable('public_pages', {
  ownerId: uuid('owner_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  handle: text('handle').notNull().unique(),
  visible: boolean('visible').notNull().default(false),
  data: jsonb('data').notNull(),
  photo: bytea('photo'),
  revision: integer('revision').notNull(),
});

// Only aggregate public activity. Targets are published IDs or hashes, never visitor data.
export const pageMetrics = pgTable(
  'page_metrics',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => publicPages.ownerId, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    kind: text('kind', { enum: ['views', 'clicks', 'opens'] }).notNull(),
    target: text('target').notNull(),
    count: integer('count').notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.day, t.kind, t.target] }),
    index('page_metrics_expiry_idx').on(t.day),
  ],
);
