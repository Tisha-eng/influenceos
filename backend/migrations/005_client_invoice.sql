-- Add invoice attachment support to campaign payment terms (client-side invoices)
ALTER TABLE campaign_payment_terms ADD COLUMN IF NOT EXISTS invoice_pdf BYTEA;
ALTER TABLE campaign_payment_terms ADD COLUMN IF NOT EXISTS invoice_filename VARCHAR(255);
