-- BLuxury base schema (fresh database). Then apply, in order:
--   migrations/0002_bluxury_v2.sql   (columns)
--   migrations/0003_bluxury_tables.sql (tables, backfills, admin account)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_key TEXT,
  bio TEXT DEFAULT '',
  verified INTEGER DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'post',
  media_key TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'image',
  caption TEXT DEFAULT '',
  location TEXT DEFAULT '',
  created INTEGER NOT NULL,
  hls_key TEXT, stream_uid TEXT, transcode_status TEXT DEFAULT 'ready',
  like_count INTEGER DEFAULT 0, comment_count INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS likes (user_id TEXT NOT NULL, post_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, post_id));
CREATE TABLE IF NOT EXISTS saves (user_id TEXT NOT NULL, post_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, post_id));
CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, user_id TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS follows (follower_id TEXT NOT NULL, following_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (follower_id, following_id));
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, sender_id TEXT NOT NULL, receiver_id TEXT NOT NULL, text TEXT NOT NULL, seen INTEGER DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_posts_type_created ON posts(type, created DESC);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, created DESC);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created ASC);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_id, receiver_id, created ASC);
