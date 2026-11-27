-- Add original_language for Language/Region filtering on /movies and /tv
ALTER TABLE posts ADD COLUMN original_language TEXT;
