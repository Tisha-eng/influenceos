-- InfluenceOS Database Schema
-- Run this on a fresh PostgreSQL database

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Users (your team)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(50) DEFAULT 'member', -- 'admin' | 'member'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Clients
CREATE TABLE clients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  industry VARCHAR(100),
  contact_name VARCHAR(255),
  contact_email VARCHAR(255),
  contact_phone VARCHAR(50),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Influencers (master database) — one row per influencer per platform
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
  youtube_channel_id TEXT,
  instagram_account_id TEXT,
  instagram_followers_meta JSONB,
  instagram_views_meta JSONB,
  rate INTEGER DEFAULT 0,
  deliverables TEXT,
  phone_number VARCHAR(50),
  manager_phone VARCHAR(50),
  language VARCHAR(100),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Campaigns
CREATE TABLE campaigns (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  name VARCHAR(255) NOT NULL,
  brief TEXT,
  brief_file BYTEA,
  brief_filename VARCHAR(255),
  brief_mimetype VARCHAR(100),
  platform VARCHAR(100), -- 'instagram' | 'youtube' | 'linkedin' | 'multi'
  content_type VARCHAR(100), -- 'reel' | 'post' | 'story' | 'video' | 'mixed'
  budget_total INTEGER DEFAULT 0,
  budget_spent INTEGER DEFAULT 0,
  start_date DATE,
  end_date DATE,
  status VARCHAR(50) DEFAULT 'planning', -- planning | active | completed | paused | cancelled
  goal_reach INTEGER,
  goal_eng_rate DECIMAL(5,2),
  actual_reach INTEGER,
  actual_eng_rate DECIMAL(5,2),
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Campaign <-> Influencer assignments (tracking table, mirrors team's sheet workflow)
CREATE TABLE campaign_influencers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  influencer_id UUID REFERENCES influencers(id) ON DELETE CASCADE,
  agreed_rate INTEGER DEFAULT 0,
  content_type VARCHAR(100), -- what they're delivering
  deliverable_count INTEGER DEFAULT 1,
  status VARCHAR(50) DEFAULT 'outreach', -- outreach | script_pending | script_approved | content_live | paid
  genre VARCHAR(100), -- content theme/angle, e.g. 'Awareness', 'UGNET exam'
  utm_link VARCHAR(500),
  live_url VARCHAR(500),
  live_date DATE,
  actual_reach INTEGER,
  actual_likes INTEGER,
  actual_comments INTEGER,
  actual_views INTEGER,
  comments TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(campaign_id, influencer_id)
);

-- Campaign payment terms (one row per tranche, e.g. Advance / Balance)
CREATE TABLE campaign_payment_terms (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  package_name VARCHAR(255),
  term_label VARCHAR(100), -- e.g. 'Advance', 'After 70% deliverables'
  percentage DECIMAL(5,2),
  due_date DATE,
  amount INTEGER DEFAULT 0,
  gst INTEGER DEFAULT 0,
  due_amount INTEGER DEFAULT 0,
  status VARCHAR(50) DEFAULT 'pending', -- pending | received
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Payment records
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_influencer_id UUID REFERENCES campaign_influencers(id) ON DELETE CASCADE,
  influencer_id UUID REFERENCES influencers(id),
  campaign_id UUID REFERENCES campaigns(id),
  amount INTEGER NOT NULL,
  status VARCHAR(50) DEFAULT 'pending', -- pending | processing | paid | overdue | disputed
  due_date DATE,
  paid_date DATE,
  payment_method VARCHAR(100),
  invoice_number VARCHAR(100),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Activity log (audit trail)
CREATE TABLE activity_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id),
  entity_type VARCHAR(50), -- 'influencer' | 'campaign' | 'payment'
  entity_id UUID,
  action VARCHAR(100), -- 'created' | 'updated' | 'deleted' | 'imported'
  changes JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for fast lookups
CREATE INDEX idx_influencers_domain ON influencers(domain);
CREATE INDEX idx_influencers_category ON influencers(category);
CREATE INDEX idx_influencers_platform ON influencers(platform);
CREATE INDEX idx_influencers_followers ON influencers(followers DESC);
CREATE INDEX idx_campaign_influencers_campaign ON campaign_influencers(campaign_id);
CREATE INDEX idx_campaign_influencers_influencer ON campaign_influencers(influencer_id);
CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_campaigns_client ON campaigns(client_id);
CREATE INDEX idx_campaigns_status ON campaigns(status);
CREATE INDEX idx_campaign_payment_terms_campaign ON campaign_payment_terms(campaign_id);

-- Updated_at auto-trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_influencers_updated BEFORE UPDATE ON influencers FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_campaigns_updated BEFORE UPDATE ON campaigns FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_clients_updated BEFORE UPDATE ON clients FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_payments_updated BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_campaign_influencers_updated BEFORE UPDATE ON campaign_influencers FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_campaign_payment_terms_updated BEFORE UPDATE ON campaign_payment_terms FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS campaign_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  content BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaign_briefs_campaign_idx ON campaign_briefs(campaign_id);

CREATE TABLE IF NOT EXISTS campaign_brief_texts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaign_brief_texts_campaign_idx ON campaign_brief_texts(campaign_id);
