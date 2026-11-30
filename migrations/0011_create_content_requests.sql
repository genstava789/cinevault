-- Community Content Requests & Upvote/Downvote tables
CREATE TABLE IF NOT EXISTS content_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_key TEXT NOT NULL,
  requester_username TEXT NOT NULL,
  tmdb_id INTEGER,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
  title TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  release_year TEXT,
  poster_url TEXT,
  backdrop_url TEXT,
  vote_average REAL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'added', 'rejected')),
  upvotes INTEGER NOT NULL DEFAULT 1,
  downvotes INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_content_requests_score
  ON content_requests (score DESC, upvotes DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_requests_created
  ON content_requests (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_content_requests_tmdb
  ON content_requests (media_type, tmdb_id);

CREATE INDEX IF NOT EXISTS idx_content_requests_norm_title
  ON content_requests (normalized_title, release_year);

CREATE TABLE IF NOT EXISTS content_request_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  account_key TEXT NOT NULL,
  vote INTEGER NOT NULL CHECK (vote IN (-1, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(request_id, account_key)
);

CREATE INDEX IF NOT EXISTS idx_request_votes_request
  ON content_request_votes (request_id, vote);

CREATE INDEX IF NOT EXISTS idx_request_votes_account
  ON content_request_votes (account_key);
