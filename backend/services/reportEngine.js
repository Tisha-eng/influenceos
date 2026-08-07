// Pure computation over a campaign's deliverables — no DB access in this file.
// This is the single source of truth: the on-screen preview, the PDF export,
// the DOCX export, and (later) the AI narrative prompt all consume exactly
// this function's output. There is deliberately no second code path that
// totals or ranks anything differently.
//
// Formula (reverse-engineered from a real client report and verified against
// its raw per-post numbers): engagement rate = (likes + comments + shares +
// saves) / views, using only whichever fields the platform actually has.
//
// A field's *_status can be:
//   'hidden' — the creator suppressed a metric the platform normally exposes.
//              Because the true value is unknown (not zero), a deliverable
//              with ANY hidden field is excluded from engagement ranking
//              entirely — there is no honest rate to report.
//   'na'     — the platform structurally has no such metric (e.g. YouTube
//              Shorts has no share/save concept). Safe to contribute 0,
//              since there is genuinely nothing being hidden.
//
// See scripts/verify_report_engine.js for the regression fixture (built from
// a real client report) that this logic is checked against, including a
// stale-data bug where a creator's reported engagement rate no longer
// matched her own row's numbers once her view count climbed.

function hasHiddenMetric(d) {
  return d.likes_status === 'hidden' || d.shares_status === 'hidden' || d.saves_status === 'hidden';
}

function engagementNumerator(d) {
  const likes = d.likes || 0;
  const comments = d.comments || 0;
  const shares = d.shares_status === 'na' ? 0 : (d.shares || 0);
  const saves = d.saves_status === 'na' ? 0 : (d.saves || 0);
  return likes + comments + shares + saves;
}

function engagementRate(d) {
  if (!d.views || hasHiddenMetric(d)) return null;
  return engagementNumerator(d) / d.views;
}

function formatNum(n) {
  if (n === null || n === undefined) return '—';
  return Math.round(n).toLocaleString('en-IN');
}

function formatPercent(fraction, decimals = 2) {
  if (fraction === null || fraction === undefined) return '—';
  return `${(fraction * 100).toFixed(decimals)}%`;
}

function displayName(d) {
  return d.influencer_name || 'Unknown';
}

function generateSummary(campaign, totals, rows) {
  const platforms = [...new Set(rows.map(r => r.platform))];
  return `This report covers ${totals.deliverable_count} deliverable${totals.deliverable_count === 1 ? '' : 's'} across ` +
    `${platforms.join(' and ')} for ${campaign.client_name || campaign.name}, reaching a combined ${formatNum(totals.views)} views.`;
}

function generateObservations(campaign, rows, totals, reachRanking, engagementRanking, excluded) {
  const obs = [];

  if (reachRanking.length) {
    const top = reachRanking[0];
    obs.push(`${displayName(top)} led reach with ${formatNum(top.views)} views on ${top.platform}.`);
  }

  if (engagementRanking.length) {
    const top = engagementRanking[0];
    obs.push(`${displayName(top)} had the highest engagement rate at ${formatPercent(top.engagement_rate)}.`);
    if (engagementRanking.length > 1) {
      const bottom = engagementRanking[engagementRanking.length - 1];
      if (bottom.id !== top.id) {
        obs.push(`${displayName(bottom)} had the lowest computable engagement rate at ${formatPercent(bottom.engagement_rate)}, among deliverables with a public like count.`);
      }
    }
  }

  if (excluded.length) {
    const names = [...new Set(excluded.map(displayName))];
    obs.push(
      `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} excluded from engagement ranking because ` +
      `${names.length === 1 ? 'its' : 'their'} public like or share count is hidden — no honest rate can be computed.`
    );
  }

  const naRows = rows.filter(d => d.shares_status === 'na' || d.saves_status === 'na');
  if (naRows.length) {
    const naPlatforms = [...new Set(naRows.map(r => r.platform))];
    obs.push(
      `${naPlatforms.join(' and ')} do not expose shares/saves at the platform level, so those fields are marked N/A ` +
      `(not zero) for ${[...new Set(naRows.map(displayName))].join(', ')}.`
    );
  }

  return obs;
}

function computeReport(campaign, deliverables) {
  const rows = deliverables
    .map(d => ({ ...d, engagement_rate: engagementRate(d) }))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const totals = rows.reduce((acc, d) => {
    acc.deliverable_count += 1;
    acc.views += d.views || 0;
    acc.comments += d.comments || 0;
    if (!d.likes_status) { acc.likes += d.likes || 0; acc.likes_reporting += 1; }
    if (!d.shares_status) { acc.shares += d.shares || 0; acc.shares_reporting += 1; }
    if (!d.saves_status) { acc.saves += d.saves || 0; acc.saves_reporting += 1; }
    return acc;
  }, { deliverable_count: 0, views: 0, likes: 0, comments: 0, shares: 0, saves: 0, likes_reporting: 0, shares_reporting: 0, saves_reporting: 0 });

  // Reach and totals never exclude anything — views/comments are always public.
  const reachRanking = [...rows].sort((a, b) => (b.views || 0) - (a.views || 0));

  const engagementRanking = rows
    .filter(d => d.engagement_rate !== null)
    .sort((a, b) => b.engagement_rate - a.engagement_rate);
  const excludedFromEngagement = rows.filter(d => d.engagement_rate === null);

  const eligibleViews = engagementRanking.reduce((s, d) => s + (d.views || 0), 0);
  const overallEngagementRate = eligibleViews > 0
    ? engagementRanking.reduce((s, d) => s + engagementNumerator(d), 0) / eligibleViews
    : null;

  const summary = generateSummary(campaign, totals, rows);
  const observations = generateObservations(campaign, rows, totals, reachRanking, engagementRanking, excludedFromEngagement);

  return {
    campaign: {
      id: campaign.id,
      name: campaign.name,
      client_name: campaign.client_name,
      platform: campaign.platform,
      start_date: campaign.start_date,
      end_date: campaign.end_date,
    },
    generated_at: new Date().toISOString(),
    totals: { ...totals, overall_engagement_rate: overallEngagementRate },
    rows,
    reach_ranking: reachRanking,
    engagement_ranking: engagementRanking,
    excluded_from_engagement: excludedFromEngagement,
    summary,
    observations,
  };
}

module.exports = { computeReport, engagementRate, hasHiddenMetric, engagementNumerator, formatNum, formatPercent };
