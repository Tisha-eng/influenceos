-- Add invoice PDF storage columns to payments table.
-- Run via Neon SQL editor or: psql $DATABASE_URL -f backend/migrations/004_payment_invoice.sql

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS invoice_pdf      BYTEA,
  ADD COLUMN IF NOT EXISTS invoice_filename VARCHAR(255);
