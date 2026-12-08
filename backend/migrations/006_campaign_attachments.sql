-- Add optional campaign brief attachment storage.
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS brief_file BYTEA,
  ADD COLUMN IF NOT EXISTS brief_filename VARCHAR(255),
  ADD COLUMN IF NOT EXISTS brief_mimetype VARCHAR(100);
