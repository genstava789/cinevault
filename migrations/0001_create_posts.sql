-- CineVault D1 Schema (Free-Tier Optimized)
-- Stores only lightweight references and required media URLs; heavy metadata comes from TMDB API.

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tmdb_id INTEGER NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  video_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  backdrop_url TEXT,
  quality_label TEXT DEFAULT 'HD',
  release_year TEXT,
  vote_average REAL,
  markdown_content TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  published_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_status_published
  ON posts (status, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_slug
  ON posts (slug);

CREATE INDEX IF NOT EXISTS idx_posts_tmdb
  ON posts (tmdb_id, media_type);

CREATE INDEX IF NOT EXISTS idx_posts_title
  ON posts (title);
