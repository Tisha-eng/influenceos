-- Immutable snapshots of generated client reports: the computed JSON plus the
-- exact PDF/DOCX bytes that went out, independent of later edits to the
-- underlying deliverables. Reuses the BYTEA-in-Postgres pattern already used
-- for invoice storage (see 004_payment_invoice.sql / 005_client_invoice.sql).
CREATE TABLE campaign_reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  report_json JSONB NOT NULL,
  pdf_file BYTEA,
  docx_file BYTEA,
  generated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_campaign_reports_campaign ON campaign_reports(campaign_id);
