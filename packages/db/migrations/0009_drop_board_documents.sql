-- PDFs used to belong to boards. They become books in the board owner's library, still
-- attached to that board. Private notebooks were per board; they start again per book.
INSERT INTO "books" ("id", "owner_id", "name", "key", "bytes", "pages", "ready", "created_at")
SELECT d."id", b."owner_id", d."name", d."key", d."bytes", d."pages", d."ready", d."created_at"
FROM "board_documents" d JOIN "boards" b ON b."id" = d."board_id"
WHERE d."ready";--> statement-breakpoint
INSERT INTO "board_books" ("board_id", "book_id", "added_by", "created_at")
SELECT d."board_id", d."id", d."created_by", d."created_at"
FROM "board_documents" d
WHERE d."ready";--> statement-breakpoint
DROP TABLE "board_documents" CASCADE;--> statement-breakpoint
DROP TABLE "notebooks" CASCADE;
