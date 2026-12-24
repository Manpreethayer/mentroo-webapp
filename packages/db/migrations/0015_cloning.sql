ALTER TABLE "boards" ADD COLUMN "allow_cloning" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "allow_cloning" boolean DEFAULT false NOT NULL;