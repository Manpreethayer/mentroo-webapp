-- Universal wording: a "lesson" is now a session, students are participants, and the
-- students table (a name + archive flag per board) folds into boards.

-- lessons → sessions
ALTER TABLE "lessons" RENAME TO "sessions";--> statement-breakpoint
ALTER TABLE "sessions" RENAME CONSTRAINT "lessons_pkey" TO "sessions_pkey";--> statement-breakpoint
ALTER TABLE "sessions" RENAME CONSTRAINT "lessons_board_id_boards_id_fk" TO "sessions_board_id_boards_id_fk";--> statement-breakpoint
ALTER TABLE "sessions" RENAME CONSTRAINT "lessons_started_by_profiles_id_fk" TO "sessions_started_by_profiles_id_fk";--> statement-breakpoint
ALTER INDEX "lessons_board_idx" RENAME TO "sessions_board_idx";--> statement-breakpoint
ALTER INDEX "lessons_running_uq" RENAME TO "sessions_running_uq";--> statement-breakpoint
ALTER INDEX "lessons_ends_idx" RENAME TO "sessions_ends_idx";--> statement-breakpoint

ALTER TABLE "lesson_updates" RENAME TO "session_updates";--> statement-breakpoint
ALTER TABLE "session_updates" RENAME COLUMN "lesson_id" TO "session_id";--> statement-breakpoint
ALTER TABLE "session_updates" RENAME CONSTRAINT "lesson_updates_pkey" TO "session_updates_pkey";--> statement-breakpoint
ALTER TABLE "session_updates" RENAME CONSTRAINT "lesson_updates_lesson_id_lessons_id_fk" TO "session_updates_session_id_sessions_id_fk";--> statement-breakpoint
ALTER INDEX "lesson_updates_lesson_idx" RENAME TO "session_updates_session_idx";--> statement-breakpoint
ALTER SEQUENCE "lesson_updates_id_seq" RENAME TO "session_updates_id_seq";--> statement-breakpoint

ALTER TABLE "lesson_audio" RENAME TO "session_audio";--> statement-breakpoint
ALTER TABLE "session_audio" RENAME COLUMN "lesson_id" TO "session_id";--> statement-breakpoint
ALTER TABLE "session_audio" RENAME CONSTRAINT "lesson_audio_lesson_id_segment_chunk_pk" TO "session_audio_session_id_segment_chunk_pk";--> statement-breakpoint
ALTER TABLE "session_audio" RENAME CONSTRAINT "lesson_audio_lesson_id_lessons_id_fk" TO "session_audio_session_id_sessions_id_fk";--> statement-breakpoint

ALTER TABLE "boards" RENAME COLUMN "last_lesson_at" TO "last_session_at";--> statement-breakpoint
ALTER TABLE "boards" RENAME COLUMN "students_can_draw" TO "everyone_can_draw";--> statement-breakpoint

-- editors → participants
UPDATE "board_members" SET "role" = 'participant' WHERE "role" = 'editor';--> statement-breakpoint

-- students → boards.saved_at / boards.archived_at (the board's title already holds the name)
ALTER TABLE "boards" ADD COLUMN "saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
UPDATE "boards" AS b
SET "saved_at" = s."created_at", "archived_at" = s."archived_at", "title" = s."name"
FROM "students" AS s
WHERE b."student_id" = s."id";--> statement-breakpoint
DROP INDEX "boards_student_uq";--> statement-breakpoint
ALTER TABLE "boards" DROP CONSTRAINT "boards_student_id_students_id_fk";--> statement-breakpoint
ALTER TABLE "boards" DROP COLUMN "student_id";--> statement-breakpoint
DROP TABLE "students";
