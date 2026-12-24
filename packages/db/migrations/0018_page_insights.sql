CREATE TABLE "page_metrics" (
	"owner_id" uuid NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "page_metrics_owner_id_day_kind_target_pk" PRIMARY KEY("owner_id","day","kind","target")
);
--> statement-breakpoint
ALTER TABLE "page_metrics" ADD CONSTRAINT "page_metrics_owner_id_public_pages_owner_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."public_pages"("owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_metrics_expiry_idx" ON "page_metrics" USING btree ("day");
--> statement-breakpoint
ALTER TABLE "page_metrics" ENABLE ROW LEVEL SECURITY;
