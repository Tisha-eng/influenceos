-- REVIEW ONLY: these flags are not proof of a missing or duplicate obligation.
-- Run only against an authorized database in a read-only transaction. Never use
-- these results to edit, delete, backfill, or merge historical payment records.
BEGIN READ ONLY;
WITH linked AS (
  SELECT ci.id AS assignment_id, ci.campaign_id, ci.influencer_id,
    ci.agreed_rate, ci.deliverable_count,
    COUNT(p.id)::int AS payment_rows,
    COUNT(p.id) FILTER (WHERE p.campaign_id IS NOT DISTINCT FROM ci.campaign_id
      AND p.influencer_id IS NOT DISTINCT FROM ci.influencer_id
      AND p.amount=0 AND p.status='pending' AND p.created_at IS NOT NULL
      AND p.updated_at=p.created_at AND p.due_date IS NULL AND p.paid_date IS NULL
      AND COALESCE(BTRIM(p.payment_method),'')='' AND COALESCE(BTRIM(p.invoice_number),'')=''
      AND COALESCE(BTRIM(p.notes),'')='' AND p.invoice_pdf IS NULL
      AND COALESCE(BTRIM(p.invoice_filename),'')='')::int AS untouched_zero_placeholders,
    COUNT(p.id) FILTER (WHERE p.campaign_id IS DISTINCT FROM ci.campaign_id
      OR p.influencer_id IS DISTINCT FROM ci.influencer_id)::int AS mismatched_payment_links,
    COUNT(p.id) FILTER (WHERE EXISTS (
      SELECT 1 FROM activity_log al WHERE al.action='assignment_added'
        AND al.entity_type='campaign' AND al.entity_id=ci.campaign_id
        AND al.changes->>'assignment_id'=ci.id::text
        AND al.changes->>'generated_payment_id'=p.id::text
        AND al.changes->>'amount_basis'='assignment_total'
    ))::int AS documented_generated_payments
  FROM campaign_influencers ci LEFT JOIN payments p ON p.campaign_influencer_id=ci.id
  GROUP BY ci.id
)
SELECT *,
  (agreed_rate>0 AND payment_rows=0) AS positive_rate_without_linked_payment_review,
  (payment_rows>1) AS multiple_rows_review_not_necessarily_duplicate,
  (agreed_rate>0 AND documented_generated_payments=0) AS historical_amount_basis_unverified
FROM linked
WHERE (agreed_rate>0 AND (payment_rows=0 OR documented_generated_payments=0))
   OR payment_rows>1 OR untouched_zero_placeholders>0 OR mismatched_payment_links>0
ORDER BY campaign_id, assignment_id;

-- Unlinked/mismatched rows may be real history and are NOT safe to delete.
SELECT p.id AS payment_id, p.campaign_id, p.influencer_id, p.campaign_influencer_id,
  CASE WHEN ci.id IS NULL THEN 'unlinked'
       ELSE 'campaign or influencer mismatch' END AS review_reason
FROM payments p LEFT JOIN campaign_influencers ci ON ci.id=p.campaign_influencer_id
WHERE ci.id IS NULL OR p.campaign_id IS DISTINCT FROM ci.campaign_id
   OR p.influencer_id IS DISTINCT FROM ci.influencer_id
ORDER BY p.campaign_id, p.id;
COMMIT;
