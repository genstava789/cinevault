-- Track explicit edit timestamp so CMS UI can clearly distinguish edited vs newly published posts
ALTER TABLE posts ADD COLUMN edited_at TEXT;
