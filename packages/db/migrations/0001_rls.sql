-- The API and collab services connect as the database owner, which bypasses RLS. Nothing should
-- be reachable through Supabase's Data API (anon / authenticated keys), so every table has RLS
-- on and no policies: deny all.
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "students" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "boards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board_docs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lessons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lesson_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lesson_audio" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
