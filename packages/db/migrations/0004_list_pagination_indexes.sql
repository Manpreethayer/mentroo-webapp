DROP INDEX "sessions_board_idx";--> statement-breakpoint
CREATE INDEX "boards_dashboard_idx" ON "boards" USING btree ("owner_id",coalesce("last_session_at", "saved_at"),"id") WHERE "boards"."saved_at" is not null and "boards"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "sessions_board_idx" ON "sessions" USING btree ("board_id","started_at","id");