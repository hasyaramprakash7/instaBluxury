-- BLuxury v2 tables (idempotent). Safe to re-run.

CREATE TABLE IF NOT EXISTS post_media (
  post_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  media_key TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'image',
  thumb_key TEXT,
  width INTEGER,
  height INTEGER,
  duration REAL,
  PRIMARY KEY (post_id, idx)
);

CREATE TABLE IF NOT EXISTS post_tags (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_post_tags_user ON post_tags(user_id);

CREATE TABLE IF NOT EXISTS post_hashtags (
  post_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (post_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_post_hashtags_tag ON post_hashtags(tag);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blocks (
  user_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS mutes (
  user_id TEXT NOT NULL,
  muted_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, muted_id)
);

CREATE TABLE IF NOT EXISTS close_friends (
  user_id TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS story_views (
  story_id TEXT NOT NULL,
  viewer_id TEXT NOT NULL,
  reaction TEXT,
  created INTEGER NOT NULL,
  PRIMARY KEY (story_id, viewer_id)
);

CREATE TABLE IF NOT EXISTS highlights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  cover_key TEXT,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS highlight_items (
  highlight_id TEXT NOT NULL,
  story_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (highlight_id, story_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  actor_id TEXT,
  type TEXT NOT NULL,
  post_id TEXT,
  text TEXT DEFAULT '',
  read INTEGER DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created DESC);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  is_group INTEGER DEFAULT 0,
  name TEXT DEFAULT '',
  avatar_key TEXT,
  created_by TEXT,
  created INTEGER NOT NULL,
  last_message_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT DEFAULT 'member',
  last_read INTEGER DEFAULT 0,
  muted INTEGER DEFAULT 0,
  joined INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_conv_members_user ON conversation_members(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

-- Recommendation signals
CREATE TABLE IF NOT EXISTS user_interests (
  user_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  score REAL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, tag)
);

CREATE TABLE IF NOT EXISTS affinity (
  user_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  score REAL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, author_id)
);

CREATE TABLE IF NOT EXISTS post_views (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  watch_ms INTEGER DEFAULT 0,
  created INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

-- Ads & boosts
CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  kind TEXT DEFAULT 'boost',
  objective TEXT DEFAULT 'engagement',
  cta_label TEXT DEFAULT 'Learn more',
  cta_url TEXT DEFAULT '',
  budget REAL NOT NULL,
  duration_days INTEGER NOT NULL,
  audience_interests TEXT DEFAULT '',
  audience_location TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  reject_reason TEXT DEFAULT '',
  payment_ref TEXT DEFAULT '',
  impressions INTEGER DEFAULT 0,
  reach INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  spend REAL DEFAULT 0,
  start_at INTEGER,
  end_at INTEGER,
  reviewed_by TEXT,
  reviewed_at INTEGER,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ads_status ON ads(status, end_at);

CREATE TABLE IF NOT EXISTS ad_reach (
  ad_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (ad_id, user_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  created INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id);
CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
CREATE INDEX IF NOT EXISTS idx_events_target ON events(seq, target);

-- Backfill: legacy 1:1 messages into deterministic DM conversations ("dm:<a>:<b>", a < b)
UPDATE messages SET conversation_id =
  CASE WHEN sender_id < receiver_id THEN 'dm:' || sender_id || ':' || receiver_id
       ELSE 'dm:' || receiver_id || ':' || sender_id END
WHERE conversation_id IS NULL;

INSERT OR IGNORE INTO conversations (id, is_group, created, last_message_at)
  SELECT conversation_id, 0, MIN(created), MAX(created) FROM messages GROUP BY conversation_id;

INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, joined, last_read)
  SELECT DISTINCT conversation_id, sender_id, MIN(created), MAX(created) FROM messages GROUP BY conversation_id, sender_id;
INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, joined, last_read)
  SELECT DISTINCT conversation_id, receiver_id, MIN(created), 0 FROM messages GROUP BY conversation_id, receiver_id;

-- Backfill hashtags + single media rows for legacy posts
INSERT OR IGNORE INTO post_media (post_id, idx, media_key, media_type)
  SELECT id, 0, media_key, media_type FROM posts;

-- Recount denormalised counters from the D1 interaction tables
UPDATE posts SET like_count = (SELECT COUNT(*) FROM likes WHERE likes.post_id = posts.id);
UPDATE posts SET comment_count = (SELECT COUNT(*) FROM comments WHERE comments.post_id = posts.id);
UPDATE posts SET save_count = (SELECT COUNT(*) FROM saves WHERE saves.post_id = posts.id);

-- Platform admin (login with phone 7893828468; password is the same number — change it after first login)
INSERT OR IGNORE INTO users (id, username, full_name, email, phone, password_hash, bio, verified, is_admin, created)
VALUES ('u_admin', 'bluxury.admin', 'BLuxury Admin', 'admin@bluxury.app', '7893828468',
        'a19c65c0ad022318bd1bfae9477ed6ea58ce77769d1c3baa07d8fa3dd4a7e2b2', 'Official BLuxury platform administration', 1, 1, 1764892800000);
UPDATE users SET is_admin = 1, verified = 1 WHERE phone = '7893828468';
