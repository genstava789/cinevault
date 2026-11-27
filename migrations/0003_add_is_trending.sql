-- Add is_trending curation toggle for CMS Trending section
ALTER TABLE posts ADD COLUMN is_trending INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_posts_trending
  ON posts (status, is_trending, published_at DESC);
