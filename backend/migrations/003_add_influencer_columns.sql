-- Safe additive migration: add new influencer columns to the existing table.
-- Run this if 001_simplify_influencers.sql has NOT been run yet and the old
-- wide schema is still in place. This adds only the missing columns so the
-- app stops throwing "column does not exist" errors, without dropping any data.
--
-- Run via Neon SQL editor or:
--   psql $DATABASE_URL -f backend/migrations/003_add_influencer_columns.sql

ALTER TABLE influencers
  ADD COLUMN IF NOT EXISTS category    VARCHAR(20)  CHECK (category IN ('nano','micro','macro','mega')),
  ADD COLUMN IF NOT EXISTS domain      VARCHAR(100),
  ADD COLUMN IF NOT EXISTS platform    VARCHAR(20)  CHECK (platform IN ('YT','Instagram','LinkedIn')),
  ADD COLUMN IF NOT EXISTS platform_link VARCHAR(500),
  ADD COLUMN IF NOT EXISTS followers   INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS region      VARCHAR(100),
  ADD COLUMN IF NOT EXISTS avg_views   INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rate        INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deliverables TEXT,
  ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50),
  ADD COLUMN IF NOT EXISTS manager_phone VARCHAR(50),
  ADD COLUMN IF NOT EXISTS language    VARCHAR(100),
  ADD COLUMN IF NOT EXISTS notes       TEXT;

-- Ensure updated_at trigger exists
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trg_influencers_updated'
  ) THEN
    CREATE TRIGGER trg_influencers_updated
      BEFORE UPDATE ON influencers
      FOR EACH ROW EXECUTE FUNCTION update_updated_at();
  END IF;
END $$;

-- Useful indexes
CREATE INDEX IF NOT EXISTS idx_influencers_category ON influencers(category);
CREATE INDEX IF NOT EXISTS idx_influencers_platform ON influencers(platform);
CREATE INDEX IF NOT EXISTS idx_influencers_followers ON influencers(followers DESC);
