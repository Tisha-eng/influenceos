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

-- Influencers (master database)
CREATE TABLE influencers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  -- Platform handles
  ig_handle VARCHAR(255),
  ig_url VARCHAR(500),
  yt_channel VARCHAR(255),
  yt_url VARCHAR(500),
  li_handle VARCHAR(255),
  li_url VARCHAR(500),
  -- Classification
  niche VARCHAR(100),
  sub_niche VARCHAR(100),
  city VARCHAR(100),
  language VARCHAR(100),
  -- Stats (updated manually or via import)
  ig_followers INTEGER DEFAULT 0,
  ig_following INTEGER DEFAULT 0,
  ig_avg_likes INTEGER DEFAULT 0,
  ig_avg_comments INTEGER DEFAULT 0,
  ig_eng_rate DECIMAL(5,2) DEFAULT 0,
  yt_subscribers INTEGER DEFAULT 0,
  yt_avg_views INTEGER DEFAULT 0,
  li_followers INTEGER DEFAULT 0,
  -- Rates (INR)
  rate_ig_reel INTEGER DEFAULT 0,
  rate_ig_post INTEGER DEFAULT 0,
  rate_ig_story INTEGER DEFAULT 0,
  rate_yt_video INTEGER DEFAULT 0,
  rate_yt_short INTEGER DEFAULT 0,
  rate_li_post INTEGER DEFAULT 0,
  -- Manager / agency
  manager_name VARCHAR(255),
  manager_email VARCHAR(255),
  manager_phone VARCHAR(50),
  agency_name VARCHAR(255),
  -- Status & meta
  status VARCHAR(50) DEFAULT 'active', -- active | inactive | negotiating | blacklisted
  blacklist_reason TEXT,
  notes TEXT,
  tags TEXT[], -- e.g. {'tier-1', 'reliable', 'fashion-week'}
  stats_last_updated DATE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Campaigns
CREATE TABLE campaigns (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  name VARCHAR(255) NOT NULL,
  brief TEXT,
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

-- Campaign <-> Influencer assignments
CREATE TABLE campaign_influencers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  influencer_id UUID REFERENCES influencers(id) ON DELETE CASCADE,
  agreed_rate INTEGER DEFAULT 0,
  content_type VARCHAR(100), -- what they're delivering
  deliverable_count INTEGER DEFAULT 1,
  status VARCHAR(50) DEFAULT 'outreach', -- outreach | confirmed | content_pending | content_submitted | approved | published | paid
  live_url VARCHAR(500),
  live_date DATE,
  actual_reach INTEGER,
  actual_likes INTEGER,
  actual_comments INTEGER,
  actual_views INTEGER,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(campaign_id, influencer_id)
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
CREATE INDEX idx_influencers_niche ON influencers(niche);
CREATE INDEX idx_influencers_status ON influencers(status);
CREATE INDEX idx_influencers_ig_followers ON influencers(ig_followers DESC);
CREATE INDEX idx_campaign_influencers_campaign ON campaign_influencers(campaign_id);
CREATE INDEX idx_campaign_influencers_influencer ON campaign_influencers(influencer_id);
CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_campaigns_client ON campaigns(client_id);
CREATE INDEX idx_campaigns_status ON campaigns(status);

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
