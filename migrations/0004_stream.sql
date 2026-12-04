-- Cloudflare Stream (HLS adaptive streaming) for post videos.
-- R2 keeps the original MP4 as the fallback while Stream is encoding or when Stream is not configured.
ALTER TABLE post_media ADD COLUMN stream_uid TEXT;
ALTER TABLE post_media ADD COLUMN stream_status TEXT;
ALTER TABLE post_media ADD COLUMN stream_hls TEXT;
ALTER TABLE post_media ADD COLUMN stream_checked INTEGER;
CREATE INDEX IF NOT EXISTS idx_post_media_stream ON post_media (stream_status, stream_checked);
