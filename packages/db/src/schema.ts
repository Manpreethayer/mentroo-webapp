import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  customType,
  index,
  integer,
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

export const boards = pgTable(
  'boards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /**
     * When the owner named it and put it on their dashboard. Null for a quick board, e.g. one
     * started from the landing page, until they save it.
     */
    savedAt: timestamp('saved_at', { withTimezone: true }),
    /** Hidden from the dashboard; the board and its replays are kept. */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** Off: only the owner can draw; everyone else on the board watches. */
    everyoneCanDraw: boolean('everyone_can_draw').notNull().default(true),
    /** Bumped to revoke every invite link shared so far. */
    inviteVersion: integer('invite_version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    lastSessionAt: timestamp('last_session_at', { withTimezone: true }),
    /** Set while the owner is a guest: the board is deleted after this unless they sign in. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (t) => [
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
    joinedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.boardId, t.userId] }),
    index('board_members_user_idx').on(t.userId),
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

/**
 * Each person's own notebook on a board: their private marks, reading progress and flashcards
 * (a Yjs doc, like the board's, that only they open). Gone with the board; kept if they're
 * removed, so it's back if they're invited again.
 */
export const notebooks = pgTable(
  'notebooks',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    state: bytea('state').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.userId] }), index('notebooks_user_idx').on(t.userId)],
);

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
 * PDFs (books, notes, papers) opened on a board. The browser uploads the file straight to
 * storage with a signed URL; `ready` turns true once the API has checked what arrived. The
 * board's Yjs doc lists the ready ones, with everyone's marks and bookmarks.
 */
export const boardDocuments = pgTable(
  'board_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    key: text('key').notNull(),
    bytes: integer('bytes').notNull(),
    pages: integer('pages').notNull(),
    ready: boolean('ready').notNull().default(false),
    createdBy: uuid('created_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('board_documents_board_idx').on(t.boardId)],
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
