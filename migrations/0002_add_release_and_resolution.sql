-- Add separate release_type and resolution columns for MovieCard & Hero metadata
ALTER TABLE posts ADD COLUMN release_type TEXT DEFAULT 'WEB-DL';
ALTER TABLE posts ADD COLUMN resolution TEXT DEFAULT '1080p';
