-- Adds sheet-style campaign tracking fields and payment terms.
-- Safe to run against existing production data: only adds columns/tables.

ALTER TABLE campaign_influencers ADD COLUMN IF NOT EXISTS genre VARCHAR(100);
ALTER TABLE campaign_influencers ADD COLUMN IF NOT EXISTS utm_link VARCHAR(500);
ALTER TABLE campaign_influencers ADD COLUMN IF NOT EXISTS comments TEXT;

-- Migrate old status values to the new sheet-aligned enum before adding the check.
UPDATE campaign_influencers SET status = 'outreach' WHERE status IN ('outreach');
UPDATE campaign_influencers SET status = 'script_pending' WHERE status IN ('confirmed','content_pending');
UPDATE campaign_influencers SET status = 'script_approved' WHERE status IN ('content_submitted','approved');
UPDATE campaign_influencers SET status = 'content_live' WHERE status IN ('published');
UPDATE campaign_influencers SET status = 'paid' WHERE status IN ('paid');

CREATE TABLE IF NOT EXISTS campaign_payment_terms (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  package_name VARCHAR(255),
  term_label VARCHAR(100),
  percentage DECIMAL(5,2),
  due_date DATE,
  amount INTEGER DEFAULT 0,
  gst INTEGER DEFAULT 0,
  due_amount INTEGER DEFAULT 0,
  status VARCHAR(50) DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaign_payment_terms_campaign ON campaign_payment_terms(campaign_id);

DROP TRIGGER IF EXISTS trg_campaign_payment_terms_updated ON campaign_payment_terms;
CREATE TRIGGER trg_campaign_payment_terms_updated BEFORE UPDATE ON campaign_payment_terms
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
