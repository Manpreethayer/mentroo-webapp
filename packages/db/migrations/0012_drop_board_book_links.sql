-- Books are read together in reading rooms now, not on drawing boards. Links from drawing
-- boards would still let those boards' members read the book with no way to see or undo it.
DELETE FROM "board_books" bb USING "boards" b
WHERE b."id" = bb."board_id" AND b."kind" = 'board';
