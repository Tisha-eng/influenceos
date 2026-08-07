// Renders a computeReport() result (see services/reportEngine.js) to a PDF
// buffer using pdfmake's server-side API. Deliberately not Puppeteer/headless
// Chrome — this app runs on a small single-instance Render deployment, and a
// pure-JS renderer with no native dependency avoids the OOM risk a headless
// browser would add there.
//
// pdfmake 0.3.x's Node entrypoint (`require('pdfmake')`) is a singleton with
// setFonts/setLocalAccessPolicy/createPdf — NOT the PdfPrinter class some
// older examples show. Roboto's TTFs ship inside the pdfmake package itself
// (build/fonts/Roboto), so no extra font assets need to live in this repo.
const path = require('path');
const pdfMake = require('pdfmake');
const { formatNum, formatPercent } = require('../reportEngine');

const fontsDir = path.join(path.dirname(require.resolve('pdfmake/package.json')), 'build', 'fonts', 'Roboto');
pdfMake.setFonts({
  Roboto: {
    normal: path.join(fontsDir, 'Roboto-Regular.ttf'),
    bold: path.join(fontsDir, 'Roboto-Medium.ttf'),
    italics: path.join(fontsDir, 'Roboto-Italic.ttf'),
    bolditalics: path.join(fontsDir, 'Roboto-MediumItalic.ttf'),
  },
});
pdfMake.setLocalAccessPolicy(() => true); // only ever reads the bundled font files above
pdfMake.setUrlAccessPolicy(() => false); // this report never fetches remote resources

const NAVY = '#1a1a2e';
const MUTED = '#666666';
const BORDER = '#e0e0e0';

// The bundled Roboto-Medium.ttf has a broken fl/fi/ff ligature glyph: it
// renders visually correctly but its ToUnicode mapping drops a character, so
// copy-pasted or extracted text reads "Infuencer" instead of "Influencer" —
// which matters here since "Influencer" is the most-repeated word in the
// report. Splitting the run right after the "f" stops the shaper from ever
// forming the ligature, with no visible gap.
function t(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (!/f[lfi]/.test(s)) return s;
  return s.split(/(?<=f)(?=[lfi])/g).map(text => ({ text }));
}

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function likesCell(d) {
  return d.likes_status === 'hidden' ? 'Hidden' : formatNum(d.likes);
}
function sharesCell(d) {
  if (d.shares_status === 'hidden') return 'Hidden';
  if (d.shares_status === 'na') return 'NA';
  return formatNum(d.shares);
}
function savesCell(d) {
  if (d.saves_status === 'hidden') return 'Hidden';
  if (d.saves_status === 'na') return 'NA';
  return formatNum(d.saves);
}

function kpiTile(label, value) {
  return {
    table: {
      widths: ['*'],
      body: [[{ text: t(value), alignment: 'center', bold: true, fontSize: 16, margin: [0, 8, 0, 2] }], [{ text: t(label), alignment: 'center', fontSize: 8, color: MUTED, margin: [0, 0, 0, 8] }]],
    },
    layout: { hLineColor: () => BORDER, vLineColor: () => BORDER },
  };
}

function th(label) {
  return { text: t(label), style: 'th' };
}
function td(value, alignment) {
  return { text: t(value), alignment };
}

function buildDocDefinition(report) {
  const { campaign, totals, rows, reach_ranking, engagement_ranking, excluded_from_engagement, observations, summary } = report;

  const perInfluencerBody = [
    [th('Influencer'), th('Platform'), th('Post Date'), th('Views'), th('Likes'), th('Comments'), th('Shares'), th('Saves'), th('Eng. Rate')],
    ...rows.map(d => [
      td(d.influencer_name || 'Unknown'), td(d.platform), td(fmtDate(d.post_date)),
      td(formatNum(d.views), 'right'), td(likesCell(d), 'right'), td(formatNum(d.comments), 'right'),
      td(sharesCell(d), 'right'), td(savesCell(d), 'right'),
      td(d.engagement_rate !== null ? formatPercent(d.engagement_rate) : '—', 'right'),
    ]),
  ];

  const reachBody = [
    [th('Rank'), th('Influencer'), th('Platform'), th('Views')],
    ...reach_ranking.map((d, i) => [td(String(i + 1)), td(d.influencer_name || 'Unknown'), td(d.platform), td(formatNum(d.views), 'right')]),
  ];

  const engagementBody = [
    [th('Rank'), th('Influencer'), th('Platform'), th('Eng. Rate')],
    ...engagement_ranking.map((d, i) => [td(String(i + 1)), td(d.influencer_name || 'Unknown'), td(d.platform), td(formatPercent(d.engagement_rate), 'right')]),
  ];

  const content = [
    { text: 'BrandBikega', color: MUTED, fontSize: 10, margin: [0, 0, 0, 4] },
    { text: t('Influencer Campaign Performance Report'), style: 'h1' },
    { text: t(campaign.client_name || campaign.name), style: 'h2', margin: [0, 0, 0, 2] },
    { text: `Generated ${fmtDate(report.generated_at)}`, color: MUTED, fontSize: 9, margin: [0, 0, 0, 14] },

    { text: 'Executive Summary', style: 'h3' },
    { text: t(summary), margin: [0, 0, 0, 12] },

    {
      columns: [
        kpiTile('Total Deliverables', String(totals.deliverable_count)),
        kpiTile('Combined Views', formatNum(totals.views)),
        kpiTile('Combined Comments', formatNum(totals.comments)),
        kpiTile('Combined Saves', formatNum(totals.saves)),
      ],
      columnGap: 8,
      margin: [0, 0, 0, 18],
    },

    { text: t('Performance by Influencer'), style: 'h3' },
    { text: 'Full metrics for every deliverable, ordered as shared with the client.', italics: true, color: MUTED, fontSize: 9, margin: [0, 0, 0, 6] },
    { table: { headerRows: 1, widths: ['auto', 'auto', 'auto', 'auto', 'auto', 'auto', 'auto', 'auto', 'auto'], body: perInfluencerBody }, layout: tableLayout(), fontSize: 8.5, margin: [0, 0, 0, 18] },

    { text: 'Reach Ranking (by Views)', style: 'h3' },
    { table: { headerRows: 1, widths: ['auto', '*', 'auto', 'auto'], body: reachBody }, layout: tableLayout(), fontSize: 9, margin: [0, 0, 0, 18] },

    { text: 'Engagement Ranking (by Engagement Rate)', style: 'h3' },
    { text: 'Excludes deliverables with a hidden like or share count, since a true rate cannot be calculated for them.', italics: true, color: MUTED, fontSize: 9, margin: [0, 0, 0, 6] },
    { table: { headerRows: 1, widths: ['auto', '*', 'auto', 'auto'], body: engagementBody }, layout: tableLayout(), fontSize: 9, margin: [0, 0, 0, 18] },

    { text: 'Key Observations', style: 'h3' },
    { ul: observations.map(o => ({ text: t(o), margin: [0, 0, 0, 4] })) },

    { text: 'Data Notes & Methodology', style: 'h3', margin: [0, 14, 0, 6] },
    {
      ul: [
        { text: t('Engagement Rate = (Likes + Comments + Shares + Saves) ÷ Views, using only whichever fields the platform exposes.') },
        { text: t(`"Hidden" means the creator disabled a public count the platform normally shows; the deliverable is excluded from engagement ranking (${excluded_from_engagement.length} of ${totals.deliverable_count} in this report).`) },
        { text: t('"NA" means the platform has no such metric at all (e.g. YouTube Shorts has no share/save concept) — treated as absent, never as zero.') },
        { text: t('All figures are point-in-time snapshots; a follow-up pull in 2–3 weeks is recommended for a like-for-like comparison once all deliverables have had similar time to mature.') },
      ],
      fontSize: 9,
      color: MUTED,
    },
  ];

  return {
    defaultStyle: { font: 'Roboto', fontSize: 10, color: '#222' },
    pageMargins: [40, 40, 40, 50],
    footer: (currentPage, pageCount) => ({
      columns: [
        { text: ['Campaign: ', t(campaign.name)].flat(), fontSize: 8, color: MUTED, margin: [40, 0, 0, 0] },
        { text: `${currentPage} / ${pageCount}`, fontSize: 8, color: MUTED, alignment: 'right', margin: [0, 0, 40, 0] },
      ],
    }),
    content,
    styles: {
      h1: { fontSize: 20, bold: true, color: NAVY, margin: [0, 0, 0, 4] },
      h2: { fontSize: 13, bold: true },
      h3: { fontSize: 12, bold: true, color: NAVY, margin: [0, 10, 0, 6] },
      th: { bold: true, fillColor: NAVY, color: '#fff', fontSize: 8.5 },
    },
  };
}

function tableLayout() {
  return {
    hLineColor: () => BORDER,
    vLineColor: () => BORDER,
    hLineWidth: () => 0.5,
    vLineWidth: () => 0.5,
    fillColor: (rowIndex) => (rowIndex === 0 ? null : rowIndex % 2 === 0 ? '#fafafa' : null),
    paddingTop: () => 5,
    paddingBottom: () => 5,
  };
}

async function buildReportPdfBuffer(report) {
  const doc = pdfMake.createPdf(buildDocDefinition(report));
  return doc.getBuffer();
}

module.exports = { buildReportPdfBuffer };
