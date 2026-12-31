-- REVIEW ONLY: apply explicitly before enabling Instagram Business Discovery.
-- Additive, nullable columns; existing observations remain unchanged and unverified.
BEGIN;
ALTER TABLE influencers ADD COLUMN IF NOT EXISTS instagram_account_id TEXT;
ALTER TABLE influencers ADD COLUMN IF NOT EXISTS instagram_followers_meta JSONB;
ALTER TABLE influencers ADD COLUMN IF NOT EXISTS instagram_views_meta JSONB;
COMMIT;
