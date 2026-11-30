-- User & Admin Bookmarks and Watch History tables
CREATE TABLE IF NOT EXISTS bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_key TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
  post_slug TEXT,
  title TEXT NOT NULL,
  poster_url TEXT NOT NULL,
  backdrop_url TEXT,
  release_year TEXT,
  vote_average REAL,
  release_type TEXT,
  resolution TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(account_key, media_type, tmdb_id)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_account_created
  ON bookmarks (account_key, created_at DESC);

CREATE TABLE IF NOT EXISTS watch_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_key TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
  post_slug TEXT,
  title TEXT NOT NULL,
  poster_url TEXT NOT NULL,
  backdrop_url TEXT,
  release_year TEXT,
  vote_average REAL,
  release_type TEXT,
  resolution TEXT,
  season_number INTEGER,
  episode_number INTEGER,
  episode_title TEXT,
  position_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER,
  watched_at TEXT NOT NULL,
  UNIQUE(account_key, media_type, tmdb_id)
);

CREATE INDEX IF NOT EXISTS idx_watch_history_account_watched
  ON watch_history (account_key, watched_at DESC);
