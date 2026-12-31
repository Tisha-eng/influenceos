-- Additive, nullable stable YouTube channel binding. Existing rows and counts remain unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path TO public;
ALTER TABLE influencers ADD COLUMN IF NOT EXISTS youtube_channel_id TEXT;
COMMIT;
