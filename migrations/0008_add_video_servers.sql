-- Add optional backup streaming servers (Server 2-5 JSON array) for posts and episodes
ALTER TABLE posts ADD COLUMN video_servers TEXT;
ALTER TABLE episodes ADD COLUMN video_servers TEXT;
