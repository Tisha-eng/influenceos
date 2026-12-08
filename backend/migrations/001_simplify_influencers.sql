-- Migration: simplify `influencers` to a fixed, minimal field set.
-- Splits each legacy wide row (one influencer with up to 3 platforms) into
-- up to 3 narrow rows (one influencer per platform).
--
-- RUN THIS MANUALLY against the production Neon database (via Neon's SQL
-- editor or `psql $DATABASE_URL -f backend/migrations/001_simplify_influencers.sql`).
-- It is NOT applied automatically. Review row counts and spot-check a few
-- records before running the final DROP TABLE step at the bottom.

BEGIN;

-- 1. Preserve the legacy data under a new name.
ALTER TABLE influencers RENAME TO influencers_legacy;

-- 2. Create the new, narrow influencers table.
CREATE TABLE influencers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  category VARCHAR(20) CHECK (category IN ('nano','micro','macro','mega')),
  domain VARCHAR(100),
  platform VARCHAR(20) CHECK (platform IN ('YT','Instagram','LinkedIn')),
  platform_link VARCHAR(500),
  followers INTEGER DEFAULT 0,
  region VARCHAR(100),
  avg_views INTEGER DEFAULT 0,
  rate INTEGER DEFAULT 0,
  deliverables TEXT,
  phone_number VARCHAR(50),
  manager_phone VARCHAR(50),
  language VARCHAR(100),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER trg_influencers_updated BEFORE UPDATE ON influencers FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_influencers_domain ON influencers(domain);
CREATE INDEX idx_influencers_category ON influencers(category);
CREATE INDEX idx_influencers_platform ON influencers(platform);
CREATE INDEX idx_influencers_followers ON influencers(followers DESC);

-- 3. Mapping table: every new row remembers which legacy row + platform it came from.
CREATE TEMP TABLE legacy_id_map (
  legacy_id UUID NOT NULL,
  platform VARCHAR(20) NOT NULL,
  new_id UUID NOT NULL
);

-- helper to derive category from a follower count
-- (nano <10k, micro 10k-100k, macro 100k-1M, mega >1M; NULL if 0/unknown)
CREATE FUNCTION pg_temp.derive_category(followers INTEGER) RETURNS VARCHAR AS $$
  SELECT CASE
    WHEN followers IS NULL OR followers = 0 THEN NULL
    WHEN followers < 10000 THEN 'nano'
    WHEN followers < 100000 THEN 'micro'
    WHEN followers < 1000000 THEN 'macro'
    ELSE 'mega'
  END;
$$ LANGUAGE sql IMMUTABLE;

-- 3a. Instagram rows
WITH inserted AS (
  INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region, avg_views, rate, manager_phone, language, notes)
  SELECT
    name,
    pg_temp.derive_category(ig_followers),
    niche,
    'Instagram',
    COALESCE(NULLIF(ig_url, ''), NULLIF(ig_handle, '')),
    COALESCE(ig_followers, 0),
    city,
    0,
    COALESCE(rate_ig_reel, 0),
    manager_phone,
    language,
    notes
  FROM influencers_legacy
  WHERE COALESCE(NULLIF(ig_handle, ''), NULLIF(ig_url, '')) IS NOT NULL
  RETURNING id, name
)
INSERT INTO legacy_id_map (legacy_id, platform, new_id)
SELECT l.id, 'Instagram', i.id
FROM inserted i
JOIN influencers_legacy l ON l.name = i.name
  AND COALESCE(NULLIF(l.ig_handle, ''), NULLIF(l.ig_url, '')) IS NOT NULL;

-- 3b. YouTube rows
WITH inserted AS (
  INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region, avg_views, rate, manager_phone, language, notes)
  SELECT
    name,
    pg_temp.derive_category(yt_subscribers),
    niche,
    'YT',
    COALESCE(NULLIF(yt_url, ''), NULLIF(yt_channel, '')),
    COALESCE(yt_subscribers, 0),
    city,
    COALESCE(yt_avg_views, 0),
    COALESCE(rate_yt_video, 0),
    manager_phone,
    language,
    notes
  FROM influencers_legacy
  WHERE COALESCE(NULLIF(yt_channel, ''), NULLIF(yt_url, '')) IS NOT NULL
  RETURNING id, name
)
INSERT INTO legacy_id_map (legacy_id, platform, new_id)
SELECT l.id, 'YT', i.id
FROM inserted i
JOIN influencers_legacy l ON l.name = i.name
  AND COALESCE(NULLIF(l.yt_channel, ''), NULLIF(l.yt_url, '')) IS NOT NULL;

-- 3c. LinkedIn rows
WITH inserted AS (
  INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region, avg_views, rate, manager_phone, language, notes)
  SELECT
    name,
    pg_temp.derive_category(li_followers),
    niche,
    'LinkedIn',
    COALESCE(NULLIF(li_url, ''), NULLIF(li_handle, '')),
    COALESCE(li_followers, 0),
    city,
    0,
    COALESCE(rate_li_post, 0),
    manager_phone,
    language,
    notes
  FROM influencers_legacy
  WHERE COALESCE(NULLIF(li_handle, ''), NULLIF(li_url, '')) IS NOT NULL
  RETURNING id, name
)
INSERT INTO legacy_id_map (legacy_id, platform, new_id)
SELECT l.id, 'LinkedIn', i.id
FROM inserted i
JOIN influencers_legacy l ON l.name = i.name
  AND COALESCE(NULLIF(l.li_handle, ''), NULLIF(l.li_url, '')) IS NOT NULL;

DROP FUNCTION pg_temp.derive_category(INTEGER);

-- 4. Remap campaign_influencers.influencer_id and payments.influencer_id.
-- Prefer the new row matching the campaign's platform; otherwise pick any
-- one of the influencer's new rows (arbitrary but documented fallback).

-- The rename above moves the existing foreign-key targets to influencers_legacy.
-- Drop those constraints while the IDs are being repointed, then recreate them
-- against the new influencers table after the updates complete.
ALTER TABLE campaign_influencers DROP CONSTRAINT IF EXISTS campaign_influencers_influencer_id_fkey;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_influencer_id_fkey;

UPDATE campaign_influencers ci
SET influencer_id = sub.new_id
FROM (
  SELECT DISTINCT ON (ci2.id)
    ci2.id AS ci_id,
    COALESCE(m_match.new_id, m_any.new_id) AS new_id
  FROM campaign_influencers ci2
  JOIN campaigns c ON c.id = ci2.campaign_id
  LEFT JOIN legacy_id_map m_match ON m_match.legacy_id = ci2.influencer_id
    AND m_match.platform = CASE c.platform
      WHEN 'instagram' THEN 'Instagram'
      WHEN 'youtube' THEN 'YT'
      WHEN 'linkedin' THEN 'LinkedIn'
      ELSE NULL
    END
  LEFT JOIN LATERAL (
    SELECT new_id FROM legacy_id_map m3 WHERE m3.legacy_id = ci2.influencer_id LIMIT 1
  ) m_any ON true
) sub
WHERE sub.ci_id = ci.id AND sub.new_id IS NOT NULL;

UPDATE payments p
SET influencer_id = sub.new_id
FROM (
  SELECT DISTINCT ON (p2.id)
    p2.id AS p_id,
    COALESCE(m_match.new_id, m_any.new_id) AS new_id
  FROM payments p2
  LEFT JOIN campaigns c ON c.id = p2.campaign_id
  LEFT JOIN legacy_id_map m_match ON m_match.legacy_id = p2.influencer_id
    AND m_match.platform = CASE c.platform
      WHEN 'instagram' THEN 'Instagram'
      WHEN 'youtube' THEN 'YT'
      WHEN 'linkedin' THEN 'LinkedIn'
      ELSE NULL
    END
  LEFT JOIN LATERAL (
    SELECT new_id FROM legacy_id_map m3 WHERE m3.legacy_id = p2.influencer_id LIMIT 1
  ) m_any ON true
) sub
WHERE sub.p_id = p.id AND sub.new_id IS NOT NULL;

-- Preserve orphaned references for manual follow-up, then clear them so the
-- recreated foreign keys remain valid. These rows already point to IDs that
-- were absent from influencers_legacy and cannot be mapped automatically.
CREATE TABLE IF NOT EXISTS influencer_migration_orphans (
  id BIGSERIAL PRIMARY KEY,
  entity_type VARCHAR(50) NOT NULL,
  entity_id UUID NOT NULL,
  legacy_influencer_id UUID NOT NULL,
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO influencer_migration_orphans (entity_type, entity_id, legacy_influencer_id)
SELECT 'campaign_influencer', ci.id, ci.influencer_id
FROM campaign_influencers ci
WHERE ci.influencer_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM influencers i WHERE i.id = ci.influencer_id);

INSERT INTO influencer_migration_orphans (entity_type, entity_id, legacy_influencer_id)
SELECT 'payment', p.id, p.influencer_id
FROM payments p
WHERE p.influencer_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM influencers i WHERE i.id = p.influencer_id);

UPDATE campaign_influencers ci
SET influencer_id = NULL
WHERE ci.influencer_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM influencers i WHERE i.id = ci.influencer_id);

UPDATE payments p
SET influencer_id = NULL
WHERE p.influencer_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM influencers i WHERE i.id = p.influencer_id);

ALTER TABLE campaign_influencers
  ADD CONSTRAINT campaign_influencers_influencer_id_fkey
  FOREIGN KEY (influencer_id) REFERENCES influencers(id) ON DELETE CASCADE;
ALTER TABLE payments
  ADD CONSTRAINT payments_influencer_id_fkey
  FOREIGN KEY (influencer_id) REFERENCES influencers(id);

COMMIT;

-- 5. MANUAL VERIFICATION STEP — run these before dropping the legacy table:
--   SELECT platform, COUNT(*) FROM influencers GROUP BY platform;
--   SELECT COUNT(*) FROM influencers_legacy;
--   SELECT * FROM influencers LIMIT 20;
--   SELECT COUNT(*) FROM campaign_influencers WHERE influencer_id NOT IN (SELECT id FROM influencers);
--   SELECT COUNT(*) FROM payments WHERE influencer_id NOT IN (SELECT id FROM influencers);
-- Once satisfied, drop the legacy table manually:
-- DROP TABLE influencers_legacy;
