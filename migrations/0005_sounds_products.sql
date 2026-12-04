-- Audio library (sounds extracted from users' reels/videos), saved audio, and shoppable products on posts.
CREATE TABLE IF NOT EXISTS sounds (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  user_id TEXT NOT NULL,          -- creator of the original audio
  audio_key TEXT NOT NULL,        -- R2 key of the extracted audio (or the source video as fallback)
  source_post_id TEXT,            -- post the audio was extracted from
  cover_key TEXT,
  duration REAL,
  use_count INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sounds_uses ON sounds (use_count DESC);
CREATE INDEX IF NOT EXISTS idx_sounds_user ON sounds (user_id);

CREATE TABLE IF NOT EXISTS saved_sounds (
  user_id TEXT NOT NULL,
  sound_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, sound_id)
);

ALTER TABLE posts ADD COLUMN sound_id TEXT;
ALTER TABLE posts ADD COLUMN sound_start REAL;
ALTER TABLE posts ADD COLUMN products TEXT;      -- JSON: [{name, price, currency, url}]
CREATE INDEX IF NOT EXISTS idx_posts_sound ON posts (sound_id, created DESC);
