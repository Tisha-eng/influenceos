-- Additive and reversible application lifecycle; existing rows stay active.
ALTER TABLE influencers ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
