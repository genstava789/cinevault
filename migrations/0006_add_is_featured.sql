-- Add is_featured flag for Hero Section curation
ALTER TABLE posts ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_posts_featured
  ON posts (status, is_featured, published_at DESC);
