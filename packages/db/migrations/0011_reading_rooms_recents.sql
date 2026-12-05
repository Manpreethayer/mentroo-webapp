ALTER TABLE "board_members" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "kind" text DEFAULT 'board' NOT NULL;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "board_members_recent_idx" ON "board_members" USING btree ("user_id","opened_at");