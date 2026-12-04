-- BLuxury v2 upgrade: additive migration for an existing rk-gram-db.
-- Run once:  npx wrangler d1 execute rk-gram-db --remote --file=migrations/0002_bluxury_v2.sql

-- Users
ALTER TABLE users ADD COLUMN phone TEXT;
ALTER TABLE users ADD COLUMN is_admin INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN is_private INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN website TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN category TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN interests TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN banned INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN last_active INTEGER DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone);

-- Posts (live table already has hls_key, stream_uid, transcode_status, like_count, comment_count)
ALTER TABLE posts ADD COLUMN save_count INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN share_count INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN view_count INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN hide_likes INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN comments_off INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN archived INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN pinned INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN alt_text TEXT DEFAULT '';
ALTER TABLE posts ADD COLUMN hashtags TEXT DEFAULT '';
ALTER TABLE posts ADD COLUMN music TEXT DEFAULT '';
ALTER TABLE posts ADD COLUMN close_friends INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN expires INTEGER;
ALTER TABLE posts ADD COLUMN collab_user_id TEXT;
ALTER TABLE posts ADD COLUMN collab_status TEXT;
ALTER TABLE posts ADD COLUMN thumb_key TEXT;
ALTER TABLE posts ADD COLUMN width INTEGER;
ALTER TABLE posts ADD COLUMN height INTEGER;
ALTER TABLE posts ADD COLUMN duration REAL;
ALTER TABLE posts ADD COLUMN edited INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN story_meta TEXT;
UPDATE posts SET expires = created + 86400000 WHERE type = 'story' AND expires IS NULL;

-- Comments: replies, likes, pin
ALTER TABLE comments ADD COLUMN parent_id TEXT;
ALTER TABLE comments ADD COLUMN like_count INTEGER DEFAULT 0;
ALTER TABLE comments ADD COLUMN pinned INTEGER DEFAULT 0;

-- Follows: request status for private accounts
ALTER TABLE follows ADD COLUMN status TEXT DEFAULT 'accepted';

-- Messages -> conversations
ALTER TABLE messages ADD COLUMN conversation_id TEXT;
ALTER TABLE messages ADD COLUMN kind TEXT DEFAULT 'text';
ALTER TABLE messages ADD COLUMN ref_id TEXT;
ALTER TABLE messages ADD COLUMN media_key TEXT;
ALTER TABLE messages ADD COLUMN unsent INTEGER DEFAULT 0;
ALTER TABLE messages ADD COLUMN reply_to TEXT;

-- Targeted realtime events
ALTER TABLE events ADD COLUMN target TEXT;

-- Saves: collections
ALTER TABLE saves ADD COLUMN collection_id TEXT;
