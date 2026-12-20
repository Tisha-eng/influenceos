#!/usr/bin/env bash

set -euo pipefail

printf 'Neon DATABASE_URL (input is hidden): '
read -r -s database_url
printf '\n'
if [[ -z "$database_url" ]]; then
  echo 'DATABASE_URL is required.' >&2
  exit 1
fi

read -r -p 'Run the data migration that renames the legacy influencers table? [y/N] ' confirm
if [[ "$confirm" != 'y' && "$confirm" != 'Y' ]]; then
  echo 'No migration was run.'
  exit 0
fi

script_dir="$(cd "$(dirname "$0")" && pwd)"
repo_root="$(cd "$script_dir/../.." && pwd)"

echo 'Applying influencer, campaign tracking, invoice, and attachment migrations...'
if [[ "$(psql "$database_url" -Atqc "SELECT to_regclass('public.influencers_legacy') IS NULL;")" == 't' ]]; then
  psql "$database_url" -v ON_ERROR_STOP=1 -f "$repo_root/backend/migrations/001_simplify_influencers.sql"
else
  echo 'Skipping influencer migration because it has already completed.'
fi
psql "$database_url" -v ON_ERROR_STOP=1 \
  -f "$repo_root/backend/migrations/002_campaign_tracking.sql" \
  -f "$repo_root/backend/migrations/003_add_influencer_columns.sql" \
  -f "$repo_root/backend/migrations/004_payment_invoice.sql" \
  -f "$repo_root/backend/migrations/005_client_invoice.sql" \
  -f "$repo_root/backend/migrations/006_campaign_attachments.sql" \
  -f "$repo_root/backend/migrations/007_campaign_briefs.sql" \
  -f "$repo_root/backend/migrations/008_campaign_brief_texts.sql"

echo 'Migration completed. The legacy influencers table was not dropped.'
echo 'Running a platform row-count verification...'
psql "$database_url" -v ON_ERROR_STOP=1 -c "SELECT platform, COUNT(*) FROM influencers GROUP BY platform ORDER BY platform;"
