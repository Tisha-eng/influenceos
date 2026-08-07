// Renders a computeReport() result (see services/reportEngine.js) to a DOCX
// buffer using the `docx` package. Same JSON as the PDF export and the
// on-screen preview — this is a presentation layer only, never a second
// place where a number gets computed.
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, HeadingLevel, AlignmentType, WidthType, ShadingType, BorderStyle, Footer, PageNumber } = require('docx');
const { formatNum, formatPercent } = require('../reportEngine');

const NAVY = '1a1a2e';
const MUTED = '666666';
const BORDER = 'e0e0e0';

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

const cellBorder = { style: BorderStyle.SINGLE, size: 2, color: BORDER };
const allBorders = { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder };

function headerCell(text, widthPct) {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    shading: { fill: NAVY, type: ShadingType.CLEAR, color: 'auto' },
    borders: allBorders,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    children: [new Paragraph({ children: [new TextRun({ text: String(text), bold: true, color: 'FFFFFF', size: 16 })] })],
  });
}
function bodyCell(text, { right = false, shade = false } = {}) {
  return new TableCell({
    borders: allBorders,
    shading: shade ? { fill: 'fafafa', type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: String(text), size: 17 })] })],
  });
}

function dataTable(headers, widths, rows, rightAlignFrom) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h, i) => headerCell(h, widths[i])) }),
      ...rows.map((r, ri) => new TableRow({
        children: r.map((c, ci) => bodyCell(c, { right: rightAlignFrom !== undefined && ci >= rightAlignFrom, shade: ri % 2 === 1 })),
      })),
    ],
  });
}

function h(text, level) {
  return new Paragraph({ heading: level, spacing: { before: 240, after: 120 }, children: [new TextRun({ text, color: NAVY })] });
}
function p(text, opts = {}) {
  return new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text, italics: opts.italics, color: opts.muted ? MUTED : undefined, size: opts.size })] });
}
function bullet(text) {
  return new Paragraph({ bullet: { level: 0 }, spacing: { after: 100 }, children: [new TextRun({ text })] });
}

function kpiRow(totals) {
  const tiles = [
    ['Total Deliverables', String(totals.deliverable_count)],
    ['Combined Views', formatNum(totals.views)],
    ['Combined Comments', formatNum(totals.comments)],
    ['Combined Saves', formatNum(totals.saves)],
  ];
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({
      children: tiles.map(([label, value]) => new TableCell({
        width: { size: 25, type: WidthType.PERCENTAGE },
        borders: allBorders,
        margins: { top: 120, bottom: 120, left: 80, right: 80 },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: value, bold: true, size: 28 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 40 }, children: [new TextRun({ text: label, size: 15, color: MUTED })] }),
        ],
      })),
    })],
  });
}

function buildDoc(report) {
  const { campaign, totals, rows, reach_ranking, engagement_ranking, excluded_from_engagement, observations, summary } = report;

  const perInfluencerRows = rows.map(d => [
    d.influencer_name || 'Unknown', d.platform, fmtDate(d.post_date), formatNum(d.views),
    likesCell(d), formatNum(d.comments), sharesCell(d), savesCell(d),
    d.engagement_rate !== null ? formatPercent(d.engagement_rate) : '—',
  ]);
  const reachRows = reach_ranking.map((d, i) => [String(i + 1), d.influencer_name || 'Unknown', d.platform, formatNum(d.views)]);
  const engagementRows = engagement_ranking.map((d, i) => [String(i + 1), d.influencer_name || 'Unknown', d.platform, formatPercent(d.engagement_rate)]);

  const children = [
    new Paragraph({ children: [new TextRun({ text: 'BrandBikega', color: MUTED, size: 18 })] }),
    new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 60 }, children: [new TextRun({ text: 'Influencer Campaign Performance Report', color: NAVY })] }),
    new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: campaign.client_name || campaign.name, bold: true, size: 24 })] }),
    p(`Generated ${fmtDate(report.generated_at)}`, { muted: true, size: 16 }),

    h('Executive Summary', HeadingLevel.HEADING_2),
    p(summary),
    new Paragraph({ text: '', spacing: { after: 120 } }),
    kpiRow(totals),

    h('Performance by Influencer', HeadingLevel.HEADING_2),
    p('Full metrics for every deliverable, ordered as shared with the client.', { italics: true, muted: true, size: 16 }),
    dataTable(
      ['Influencer', 'Platform', 'Post Date', 'Views', 'Likes', 'Comments', 'Shares', 'Saves', 'Eng. Rate'],
      [16, 10, 11, 9, 9, 10, 9, 9, 9],
      perInfluencerRows, 3
    ),

    h('Reach Ranking (by Views)', HeadingLevel.HEADING_2),
    dataTable(['Rank', 'Influencer', 'Platform', 'Views'], [10, 50, 20, 20], reachRows, 3),

    h('Engagement Ranking (by Engagement Rate)', HeadingLevel.HEADING_2),
    p('Excludes deliverables with a hidden like or share count, since a true rate cannot be calculated for them.', { italics: true, muted: true, size: 16 }),
    dataTable(['Rank', 'Influencer', 'Platform', 'Eng. Rate'], [10, 50, 20, 20], engagementRows, 3),

    h('Key Observations', HeadingLevel.HEADING_2),
    ...observations.map(o => bullet(o)),

    h('Data Notes & Methodology', HeadingLevel.HEADING_2),
    bullet('Engagement Rate = (Likes + Comments + Shares + Saves) ÷ Views, using only whichever fields the platform exposes.'),
    bullet(`"Hidden" means the creator disabled a public count the platform normally shows; the deliverable is excluded from engagement ranking (${excluded_from_engagement.length} of ${totals.deliverable_count} in this report).`),
    bullet('"NA" means the platform has no such metric at all (e.g. YouTube Shorts has no share/save concept) — treated as absent, never as zero.'),
    bullet('All figures are point-in-time snapshots; a follow-up pull in 2–3 weeks is recommended for a like-for-like comparison once all deliverables have had similar time to mature.'),
  ];

  return new Document({
    sections: [{
      properties: {},
      footers: {
        default: new Footer({
          children: [new Paragraph({
            children: [
              new TextRun({ text: `Campaign: ${campaign.name}`, size: 14, color: MUTED }),
              new TextRun({ text: '\t\t\t' }),
              new TextRun({ children: [PageNumber.CURRENT], size: 14, color: MUTED }),
              new TextRun({ text: ' / ', size: 14, color: MUTED }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: MUTED }),
            ],
          })],
        }),
      },
      children,
    }],
  });
}

async function buildReportDocxBuffer(report) {
  return Packer.toBuffer(buildDoc(report));
}

module.exports = { buildReportDocxBuffer };
