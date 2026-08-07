-- Adds per-post performance tracking. Today's campaign_influencers table is a
-- roster (one row per influencer per campaign, UNIQUE(campaign_id, influencer_id))
-- and assumes a single live post per person. Client reports need one row per
-- *published post*, since a creator can deliver more than one piece of content
-- and campaigns can mix Instagram + YouTube posts for the same person.
--
-- likes/shares/saves each get a nullable *_status column instead of folding
-- "unavailable" into the numeric value, so a real zero is never confused with
-- a missing number. Two distinct reasons a field can be unavailable, both
-- seen in real client reports:
--   'hidden' — the creator suppressed a metric the platform normally exposes
--              (e.g. an Instagram creator disabling public like counts).
--   'na'     — the platform structurally has no such metric at all
--              (e.g. YouTube Shorts has no share/save concept).
-- Views and comments have no status column: every supported platform always
-- exposes both publicly, so there is no ambiguous case to represent.
CREATE TABLE campaign_deliverables (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_influencer_id UUID NOT NULL REFERENCES campaign_influencers(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,

  platform VARCHAR(20) NOT NULL CHECK (platform IN ('YT','Instagram','LinkedIn')),
  content_type VARCHAR(50), -- 'reel' | 'short' | 'post' | 'story' | 'video'
  live_url VARCHAR(500),
  post_date DATE,
  sort_order INTEGER NOT NULL DEFAULT 0, -- preserves "ordered as shared with the client"

  views INTEGER,
  comments INTEGER,

  likes INTEGER,
  likes_status VARCHAR(10) CHECK (likes_status IS NULL OR likes_status IN ('hidden')),

  shares INTEGER,
  shares_status VARCHAR(10) CHECK (shares_status IS NULL OR shares_status IN ('hidden','na')),

  saves INTEGER,
  saves_status VARCHAR(10) CHECK (saves_status IS NULL OR saves_status IN ('hidden','na')),

  metrics_captured_at TIMESTAMPTZ,
  metrics_source VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (metrics_source IN ('manual','youtube_api','import')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_campaign_deliverables_ci ON campaign_deliverables(campaign_influencer_id);
CREATE INDEX idx_campaign_deliverables_campaign ON campaign_deliverables(campaign_id);
CREATE INDEX idx_campaign_deliverables_sort ON campaign_deliverables(campaign_id, sort_order);

CREATE TRIGGER trg_campaign_deliverables_updated BEFORE UPDATE ON campaign_deliverables
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
