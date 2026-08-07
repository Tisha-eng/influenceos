/**
 * Standalone regression check for services/reportEngine.js.
 *
 * There's no test framework in this repo yet, so this follows the existing
 * convention of plain, directly-runnable scripts (see enrich_influencers.js):
 *
 *   node backend/scripts/verify_report_engine.js
 *
 * The fixture below is the real per-post data from the D.Y. Patil University
 * campaign report BrandBikega sent to the client (9 Instagram/YouTube
 * deliverables). That report itself has two independent bugs this script
 * pins down as regressions:
 *
 *  1. Shaily Goel's engagement rate was published as 3.01%, but her own
 *     row's numbers (100 likes + 30 comments + 35 shares + 16 saves =
 *     181, over 11,010 views) recompute to ~1.64%. The 3.01% figure is
 *     only consistent with ~6,013 views — roughly half her final view
 *     count — so it was almost certainly calculated earlier and never
 *     refreshed once the reach table was updated. A formula that always
 *     recomputes from the same numbers it displays cannot drift like this.
 *  2. The Reach Ranking table's last three rows are mis-sorted: it lists
 *     Tricky Man (10,942) and Nikita Agarwal (10,381) ahead of Shaily Goel
 *     (11,010), even though 11,010 > 10,942 > 10,381. A real sort cannot
 *     produce this; a hand-retyped ranking table can.
 */
const assert = require('assert');
const { computeReport } = require('../services/reportEngine');

const campaign = { id: 'c1', name: 'DPU Admissions 2026 Influencer Push', client_name: 'D. Y. Patil University (DPU)' };

const deliverables = [
  { id: '1', influencer_name: 'Upasana Singh',   platform: 'Instagram', views: 18922,  likes: 146,  comments: 18, shares: 10,  saves: 20,  sort_order: 1 },
  { id: '2', influencer_name: 'Kasturi Vats',     platform: 'Instagram', views: 37251,  likes: 416,  comments: 7,  shares: 53,  saves: 95,  sort_order: 2 },
  { id: '3', influencer_name: 'Taresh Singhania', platform: 'Instagram', views: 98187,  likes: 131,  comments: 13, shares: 270, saves: 162, sort_order: 3 },
  { id: '4', influencer_name: 'Harshit Jain',     platform: 'Instagram', views: 184732, likes: null, likes_status: 'hidden', comments: 14, shares: null, shares_status: 'hidden', saves: 116, sort_order: 4 },
  { id: '5', influencer_name: 'Ishaan Arora',     platform: 'Instagram', views: 18875,  likes: null, likes_status: 'hidden', comments: 3,  shares: null, shares_status: 'hidden', saves: 98,  sort_order: 5 },
  { id: '6', influencer_name: 'Shaily Goel',      platform: 'Instagram', views: 11010,  likes: 100,  comments: 30, shares: 35,  saves: 16,  sort_order: 6 },
  { id: '7', influencer_name: 'Nikita Agarwal',   platform: 'Instagram', views: 10381,  likes: 96,   comments: 0,  shares: 2,   saves: 11,  sort_order: 7 },
  { id: '8', influencer_name: 'Rohit Nagar',      platform: 'YT',        views: 18581,  likes: 1040, comments: 21, shares: null, shares_status: 'na', saves: null, saves_status: 'na', sort_order: 8 },
  { id: '9', influencer_name: 'Tricky Man',       platform: 'YT',        views: 10942,  likes: 44,   comments: 17, shares: null, shares_status: 'na', saves: null, saves_status: 'na', sort_order: 9 },
];

const report = computeReport(campaign, deliverables);
let failures = 0;

function check(label, fn) {
  try {
    fn();
    console.log(`  ok  ${label}`);
  } catch (err) {
    failures++;
    console.error(`FAIL  ${label}\n      ${err.message}`);
  }
}

function approx(actual, expected, label, tol = 1e-4) {
  assert.ok(Math.abs(actual - expected) < tol, `${label}: expected ~${expected}, got ${actual}`);
}

console.log('Verifying reportEngine.computeReport against the real DPU report dataset...\n');

check('combined totals match the report\'s KPI tiles exactly (9 / 408,881 / 123 / 518)', () => {
  assert.strictEqual(report.totals.deliverable_count, 9);
  assert.strictEqual(report.totals.views, 408881);
  assert.strictEqual(report.totals.comments, 123);
  assert.strictEqual(report.totals.saves, 518);
  assert.strictEqual(report.totals.saves_reporting, 7); // YT's 2 rows are N/A, not zero
});

check('Harshit Jain and Ishaan Arora are excluded from engagement ranking (hidden likes+shares)', () => {
  const excludedIds = report.excluded_from_engagement.map(d => d.id).sort();
  assert.deepStrictEqual(excludedIds, ['4', '5']);
});

check('per-row engagement rates recompute correctly for every row with real data', () => {
  const byId = Object.fromEntries(report.rows.map(d => [d.id, d]));
  approx(byId['1'].engagement_rate, 194 / 18922, 'Upasana Singh');
  approx(byId['2'].engagement_rate, 571 / 37251, 'Kasturi Vats');
  approx(byId['3'].engagement_rate, 576 / 98187, 'Taresh Singhania');
  approx(byId['7'].engagement_rate, 109 / 10381, 'Nikita Agarwal');
  approx(byId['8'].engagement_rate, 1061 / 18581, 'Rohit Nagar');
  approx(byId['9'].engagement_rate, 61 / 10942, 'Tricky Man');
});

check('REGRESSION (bug #1): Shaily Goel recomputes to ~1.64%, not the stale published 3.01%', () => {
  const shaily = report.rows.find(d => d.id === '6');
  approx(shaily.engagement_rate, 181 / 11010, 'Shaily Goel true rate', 1e-4);
  assert.ok(
    Math.abs(shaily.engagement_rate - 0.0301) > 0.005,
    `engine must NOT reproduce the stale 3.01% figure (got ${(shaily.engagement_rate * 100).toFixed(2)}%, which is correct)`
  );
});

check('engagement ranking order matches the report (Shaily\'s rank is unaffected by the stale number)', () => {
  const order = report.engagement_ranking.map(d => d.id);
  assert.deepStrictEqual(order, ['8', '6', '2', '7', '1', '3', '9']);
});

check('REGRESSION (bug #2): reach ranking is correctly sorted, unlike the published table\'s last 3 rows', () => {
  const order = report.reach_ranking.map(d => d.id);
  // Published (wrong) tail order was: ... Rohit(8), TrickyMan(9), Nikita(7), Shaily(6)
  // Correct order by views (11,010 > 10,942 > 10,381): ... Rohit(8), Shaily(6), TrickyMan(9), Nikita(7)
  assert.deepStrictEqual(order, ['4', '3', '2', '1', '5', '8', '6', '9', '7']);
});

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
