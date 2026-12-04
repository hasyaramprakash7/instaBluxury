-- Every video's own soundtrack is stored even when the creator replaced it with a library sound.
ALTER TABLE posts ADD COLUMN original_sound_id TEXT;
