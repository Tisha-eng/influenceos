// ReportPage.jsx
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { campaigns as campApi } from '../lib/api';
import { Card, Btn, Badge } from '../components/ui';
import { ArrowLeft, Download, FileText, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';

// fmtNum from ui.jsx renders 0 as "—", which is right for "not entered yet"
// but wrong here — a deliverable can genuinely have 0 comments (see Nikita
// Agarwal in the reference report). Only null/undefined mean "unknown".
function n(v) {
  if (v === null || v === undefined) return '—';
  return Math.round(v).toLocaleString('en-IN');
}
function pct(v, decimals = 2) {
  if (v === null || v === undefined) return '—';
  return `${(v * 100).toFixed(decimals)}%`;
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function likesCell(d) { return d.likes_status === 'hidden' ? 'Hidden' : n(d.likes); }
function sharesCell(d) { if (d.shares_status === 'hidden') return 'Hidden'; if (d.shares_status === 'na') return 'NA'; return n(d.shares); }
function savesCell(d) { if (d.saves_status === 'hidden') return 'Hidden'; if (d.saves_status === 'na') return 'NA'; return n(d.saves); }

const th = { padding: '9px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' };
const td = { padding: '10px 14px', fontSize: 13 };
const tdRight = { ...td, textAlign: 'right' };

function KpiTile({ label, value }) {
  return (
    <Card style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 22, fontWeight: 600, marginBottom: 4 }}>{value}</div>
      <div style={{ fontSize: 11, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
    </Card>
  );
}

function Section({ title, subtitle, children }) {
  return (
    <Card style={{ padding: 0, marginBottom: 18 }}>
      <div style={{ padding: '14px 18px', borderBottom: '1px solid #e8e8e6' }}>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>
        {subtitle && <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{subtitle}</div>}
      </div>
      <div style={{ overflowX: 'auto' }}>{children}</div>
    </Card>
  );
}

export default function ReportPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: report, isLoading } = useQuery({ queryKey: ['report-preview', id], queryFn: () => campApi.reportPreview(id) });
  const { data: history } = useQuery({ queryKey: ['report-history', id], queryFn: () => campApi.reportHistory(id) });

  const generateMut = useMutation({
    mutationFn: () => campApi.generateReport(id),
    onSuccess: () => { qc.invalidateQueries(['report-history', id]); toast.success('Report generated — download links below'); },
    onError: e => toast.error(typeof e === 'string' ? e : 'Failed to generate report'),
  });

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;
  if (!report) return <div style={{ color: '#888', padding: 40 }}>Campaign not found.</div>;

  const { campaign, totals, rows, reach_ranking, engagement_ranking, excluded_from_engagement, observations, summary } = report;
  const latestReport = history?.[0];
  const token = localStorage.getItem('token');

  return (
    <div>
      <button onClick={() => navigate(`/campaigns/${id}`)} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#888', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 20, fontFamily: 'inherit' }}>
        <ArrowLeft size={14} /> Back to Campaign
      </button>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 11, color: '#888', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>Performance Report</div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>{campaign.client_name || campaign.name}</h1>
          <div style={{ fontSize: 13, color: '#888', marginTop: 3 }}>{campaign.name}</div>
        </div>
        <Btn variant="primary" onClick={() => generateMut.mutate()} disabled={generateMut.isPending || !rows.length}>
          <RefreshCw size={14} /> {generateMut.isPending ? 'Generating…' : 'Generate & Save Report'}
        </Btn>
      </div>

      {!rows.length ? (
        <Card>
          <div style={{ textAlign: 'center', padding: 20, color: '#888' }}>
            No deliverables recorded yet. Add at least one from the campaign page before generating a report.
          </div>
        </Card>
      ) : (
        <>
          {(latestReport) && (
            <Card style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 12, color: '#666' }}>
                Last saved snapshot: {new Date(latestReport.created_at).toLocaleString('en-IN')} by {latestReport.generated_by_name || 'someone'}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <a href={`${campApi.reportPdfUrl(id, latestReport.id)}?token=${token}`} target="_blank" rel="noreferrer">
                  <Btn size="sm"><Download size={12} /> PDF</Btn>
                </a>
                <a href={`${campApi.reportDocxUrl(id, latestReport.id)}?token=${token}`} target="_blank" rel="noreferrer">
                  <Btn size="sm"><FileText size={12} /> Word</Btn>
                </a>
              </div>
            </Card>
          )}

          <Card style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 11, color: '#888', fontWeight: 500, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Executive Summary</div>
            <div style={{ fontSize: 13 }}>{summary}</div>
          </Card>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 18 }}>
            <KpiTile label="Total Deliverables" value={totals.deliverable_count} />
            <KpiTile label="Combined Views" value={n(totals.views)} />
            <KpiTile label="Combined Comments" value={n(totals.comments)} />
            <KpiTile label="Combined Saves" value={n(totals.saves)} />
          </div>

          <Section title={`Performance by Influencer (${rows.length})`} subtitle="Full metrics for every deliverable, ordered as shared with the client.">
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#fafaf9' }}>
                  {['Influencer', 'Platform', 'Post Date', 'Views', 'Likes', 'Comments', 'Shares', 'Saves', 'Eng. Rate'].map(l => <th key={l} style={th}>{l}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(d => (
                  <tr key={d.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                    <td style={{ ...td, fontWeight: 500 }}>{d.influencer_name || 'Unknown'}</td>
                    <td style={td}>{d.platform}</td>
                    <td style={{ ...td, color: '#888' }}>{fmtDate(d.post_date)}</td>
                    <td style={tdRight}>{n(d.views)}</td>
                    <td style={tdRight}>{likesCell(d)}</td>
                    <td style={tdRight}>{n(d.comments)}</td>
                    <td style={tdRight}>{sharesCell(d)}</td>
                    <td style={tdRight}>{savesCell(d)}</td>
                    <td style={tdRight}>{d.engagement_rate !== null ? pct(d.engagement_rate) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
            <Section title="Reach Ranking (by Views)">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr style={{ background: '#fafaf9' }}>{['#', 'Influencer', 'Platform', 'Views'].map(l => <th key={l} style={th}>{l}</th>)}</tr></thead>
                <tbody>
                  {reach_ranking.map((d, i) => (
                    <tr key={d.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                      <td style={td}>{i + 1}</td>
                      <td style={{ ...td, fontWeight: 500 }}>{d.influencer_name || 'Unknown'}</td>
                      <td style={{ ...td, color: '#888' }}>{d.platform}</td>
                      <td style={tdRight}>{n(d.views)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section title="Engagement Ranking" subtitle="Excludes deliverables with a hidden like/share count.">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr style={{ background: '#fafaf9' }}>{['#', 'Influencer', 'Platform', 'Eng. Rate'].map(l => <th key={l} style={th}>{l}</th>)}</tr></thead>
                <tbody>
                  {engagement_ranking.map((d, i) => (
                    <tr key={d.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                      <td style={td}>{i + 1}</td>
                      <td style={{ ...td, fontWeight: 500 }}>{d.influencer_name || 'Unknown'}</td>
                      <td style={{ ...td, color: '#888' }}>{d.platform}</td>
                      <td style={tdRight}>{pct(d.engagement_rate)}</td>
                    </tr>
                  ))}
                  {!engagement_ranking.length && <tr><td colSpan={4} style={{ padding: 20, textAlign: 'center', color: '#aaa' }}>No deliverable has a computable engagement rate.</td></tr>}
                </tbody>
              </table>
            </Section>
          </div>

          <Card style={{ marginTop: 18, marginBottom: 18 }}>
            <div style={{ fontSize: 11, color: '#888', fontWeight: 500, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Key Observations</div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
              {observations.map((o, i) => <li key={i}>{o}</li>)}
            </ul>
          </Card>

          <Card>
            <div style={{ fontSize: 11, color: '#888', fontWeight: 500, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Data Notes & Methodology</div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.7, color: '#666' }}>
              <li>Engagement Rate = (Likes + Comments + Shares + Saves) ÷ Views, using only whichever fields the platform exposes.</li>
              <li>"Hidden" means the creator disabled a public count the platform normally shows; the deliverable is excluded from engagement ranking ({excluded_from_engagement.length} of {totals.deliverable_count} in this report).</li>
              <li>"NA" means the platform has no such metric at all (e.g. YouTube Shorts has no share/save concept) — treated as absent, never as zero.</li>
              <li>All figures are point-in-time snapshots; a follow-up pull in 2–3 weeks is recommended for a like-for-like comparison once all deliverables have had similar time to mature.</li>
            </ul>
          </Card>

          {excluded_from_engagement.length > 0 && (
            <div style={{ marginTop: 12, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {excluded_from_engagement.map(d => <Badge key={d.id} label={`${d.influencer_name}: hidden metrics`} color="amber" />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
