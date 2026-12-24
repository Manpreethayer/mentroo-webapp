CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid,
	"collection_id" uuid,
	"email" text NOT NULL,
	"permission" text NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitation_target" CHECK (num_nonnulls("invitations"."board_id","invitations"."collection_id") = 1),
	CONSTRAINT "invitation_permission" CHECK ("invitations"."permission" in ('viewer','editor'))
);
--> statement-breakpoint
ALTER TABLE "board_members" ADD COLUMN "invitation_id" uuid;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "sharing" text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_members" ADD COLUMN "invitation_id" uuid;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_board_email" ON "invitations" USING btree ("board_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_collection_email" ON "invitations" USING btree ("collection_id","email");--> statement-breakpoint
CREATE INDEX "invitations_pending" ON "invitations" USING btree ("email") WHERE "invitations"."user_id" is null;--> statement-breakpoint
CREATE INDEX "invitations_user" ON "invitations" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "board_members" ADD CONSTRAINT "board_members_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_members" ADD CONSTRAINT "collection_members_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_members_invite_idx" ON "board_members" USING btree ("invitation_id");--> statement-breakpoint
CREATE INDEX "collection_members_invite_idx" ON "collection_members" USING btree ("invitation_id");
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Every existing board had an active invite before this migration.
UPDATE "boards" SET "sharing" = CASE WHEN "everyone_can_draw" THEN 'editor' ELSE 'viewer' END;
