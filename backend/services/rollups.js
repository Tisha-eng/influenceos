// Keeps the existing campaign_influencers.actual_* / campaigns.actual_reach
// cache columns in sync with campaign_deliverables, purely so the existing
// dashboard/campaign-list KPI tiles keep working without a rewrite. The
// report itself never reads these caches — it always recomputes fresh from
// campaign_deliverables (see reportEngine.js) — so these columns are a
// read-optimization only, never a data source for anything client-facing.
const db = require('../db');
const { computeReport } = require('./reportEngine');

async function recomputeCampaignInfluencer(campaignInfluencerId) {
  const { rows } = await db.query(
    `SELECT * FROM campaign_deliverables WHERE campaign_influencer_id = $1`,
    [campaignInfluencerId]
  );
  const totals = rows.reduce((acc, d) => {
    acc.views += d.views || 0;
    acc.comments += d.comments || 0;
    if (!d.likes_status) acc.likes += d.likes || 0;
    return acc;
  }, { views: 0, likes: 0, comments: 0 });

  await db.query(
    `UPDATE campaign_influencers SET actual_views=$1, actual_reach=$1, actual_likes=$2, actual_comments=$3 WHERE id=$4`,
    [totals.views, totals.likes, totals.comments, campaignInfluencerId]
  );
}

async function recomputeCampaign(campaignId) {
  const { rows } = await db.query(
    `SELECT cd.*, i.name as influencer_name
     FROM campaign_deliverables cd
     JOIN campaign_influencers ci ON ci.id = cd.campaign_influencer_id
     JOIN influencers i ON i.id = ci.influencer_id
     WHERE cd.campaign_id = $1`,
    [campaignId]
  );
  const report = computeReport({ id: campaignId }, rows);
  const engRatePct = report.totals.overall_engagement_rate !== null
    ? Math.round(report.totals.overall_engagement_rate * 10000) / 100 // percentage, 2dp
    : null;

  await db.query(
    `UPDATE campaigns SET actual_reach=$1, actual_eng_rate=$2 WHERE id=$3`,
    [report.totals.views || null, engRatePct, campaignId]
  );
}

// Call after any insert/update/delete on campaign_deliverables.
async function recomputeForDeliverable(campaignInfluencerId, campaignId) {
  await recomputeCampaignInfluencer(campaignInfluencerId);
  await recomputeCampaign(campaignId);
}

module.exports = { recomputeCampaignInfluencer, recomputeCampaign, recomputeForDeliverable };
