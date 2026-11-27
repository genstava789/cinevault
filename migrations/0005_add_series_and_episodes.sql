-- Add series_status on posts and relational episodes table for TV Shows
ALTER TABLE posts ADD COLUMN series_status TEXT CHECK (series_status IN ('Ongoing', 'Complete'));

CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  season_number INTEGER NOT NULL,
  episode_number INTEGER NOT NULL,
  title TEXT,
  video_url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_episodes_post_season_ep
  ON episodes (post_id, season_number, episode_number);

CREATE UNIQUE INDEX IF NOT EXISTS idx_episodes_unique_slot
  ON episodes (post_id, season_number, episode_number);
