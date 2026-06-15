import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { influencers as infApi } from '../lib/api';
import { Card, Badge, Btn, Input, Select, statusColor, fmtNum, fmtINR } from '../components/ui';
import { ArrowLeft, Edit2, Save, X } from 'lucide-react';
import toast from 'react-hot-toast';

export default function InfluencerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);

  const { data: inf, isLoading } = useQuery({ queryKey: ['influencer', id], queryFn: () => infApi.get(id) });

  const updateMut = useMutation({
    mutationFn: (data) => infApi.update(id, data),
    onSuccess: (updated) => { qc.setQueryData(['influencer', id], prev => ({ ...prev, ...updated })); setEditing(false); toast.success('Saved'); },
    onError: (e) => toast.error(e),
  });

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;
  if (!inf) return <div style={{ color: '#888', padding: 40 }}>Not found.</div>;

  const startEdit = () => { setForm({ ...inf }); setEditing(true); };
  const f = (k) => (v) => setForm(prev => ({ ...prev, [k]: v }));

  const Row = ({ label, value, field, type = 'text', options }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f3f3f1' }}>
      <span style={{ fontSize: 11, fontWeight: 500, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', minWidth: 140 }}>{label}</span>
      {editing && field ? (
        options ? <Select value={form[field]} onChange={f(field)} options={options} style={{ fontSize: 13 }} />
          : <input type={type} value={form[field] ?? ''} onChange={e => f(field)(e.target.value)}
              style={{ fontSize: 13, padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: 6, fontFamily: 'inherit', textAlign: 'right', width: 180 }} />
      ) : <span style={{ fontSize: 13, color: '#1a1a1a', fontWeight: 400 }}>{value || <span style={{ color: '#ccc' }}>—</span>}</span>}
    </div>
  );

  return (
    <div>
      <button onClick={() => navigate('/influencers')} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#888', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 20, fontFamily: 'inherit' }}>
        <ArrowLeft size={14} /> Back to Influencers
      </button>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 52, height: 52, borderRadius: '50%', background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 600, color: '#4f46e5' }}>
            {inf.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
          </div>
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>{inf.name}</h1>
            <div style={{ fontSize: 13, color: '#888', marginTop: 2 }}>{inf.ig_handle || inf.yt_channel} {inf.niche && `· ${inf.niche}`}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {editing ? (
            <>
              <Btn onClick={() => setEditing(false)}><X size={14} /> Cancel</Btn>
              <Btn variant="primary" onClick={() => updateMut.mutate(form)} disabled={updateMut.isPending}><Save size={14} /> {updateMut.isPending ? 'Saving…' : 'Save Changes'}</Btn>
            </>
          ) : <Btn onClick={startEdit}><Edit2 size={14} /> Edit</Btn>}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
        {/* Profile */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Profile</div>
          <Row label="Status" value={<Badge label={inf.status} color={statusColor(inf.status)} />} field="status" options={['active','negotiating','inactive','blacklisted']} />
          <Row label="Niche" value={inf.niche} field="niche" options={['Fashion','Beauty','Lifestyle','Fitness','Tech','Food','Travel','Finance','Education','Entertainment']} />
          <Row label="City" value={inf.city} field="city" />
          <Row label="Language" value={inf.language} field="language" />
          <Row label="IG Handle" value={inf.ig_handle} field="ig_handle" />
          <Row label="YouTube" value={inf.yt_channel} field="yt_channel" />
          <Row label="LinkedIn" value={inf.li_handle} field="li_handle" />
          <Row label="Agency" value={inf.agency_name} field="agency_name" />
        </Card>

        {/* Stats */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Stats & Rates</div>
          <Row label="IG Followers" value={fmtNum(inf.ig_followers)} field="ig_followers" type="number" />
          <Row label="YT Subscribers" value={fmtNum(inf.yt_subscribers)} field="yt_subscribers" type="number" />
          <Row label="LI Followers" value={fmtNum(inf.li_followers)} field="li_followers" type="number" />
          <Row label="Engagement Rate" value={inf.ig_eng_rate ? `${parseFloat(inf.ig_eng_rate).toFixed(1)}%` : null} field="ig_eng_rate" type="number" />
          <Row label="Rate / Reel" value={fmtINR(inf.rate_ig_reel)} field="rate_ig_reel" type="number" />
          <Row label="Rate / Post" value={fmtINR(inf.rate_ig_post)} field="rate_ig_post" type="number" />
          <Row label="Rate / Story" value={fmtINR(inf.rate_ig_story)} field="rate_ig_story" type="number" />
          <Row label="Rate / YT Video" value={fmtINR(inf.rate_yt_video)} field="rate_yt_video" type="number" />
          <Row label="Rate / LI Post" value={fmtINR(inf.rate_li_post)} field="rate_li_post" type="number" />
        </Card>

        {/* Manager */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Manager / Agency</div>
          <Row label="Manager Name" value={inf.manager_name} field="manager_name" />
          <Row label="Email" value={inf.manager_email} field="manager_email" />
          <Row label="Phone" value={inf.manager_phone} field="manager_phone" />
        </Card>

        {/* Campaigns */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Campaign History</div>
          {!inf.campaigns?.length && <div style={{ fontSize: 13, color: '#aaa' }}>Not added to any campaigns yet.</div>}
          {inf.campaigns?.map(c => (
            <div key={c.id} style={{ padding: '8px 0', borderBottom: '1px solid #f3f3f1', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{c.name}</div>
                {c.agreed_rate > 0 && <div style={{ fontSize: 11, color: '#888' }}>Agreed: {fmtINR(c.agreed_rate)}</div>}
              </div>
              <Badge label={c.assignment_status} color={statusColor(c.assignment_status)} />
            </div>
          ))}
        </Card>

        {/* Payments */}
        <Card style={{ gridColumn: '1/-1' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Payment History</div>
          {!inf.payments?.length && <div style={{ fontSize: 13, color: '#aaa' }}>No payment records.</div>}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            {inf.payments?.length > 0 && <thead>
              <tr style={{ borderBottom: '1px solid #e8e8e6' }}>
                {['Campaign', 'Amount', 'Status', 'Due Date', 'Paid Date'].map(h => (
                  <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
                ))}
              </tr>
            </thead>}
            <tbody>
              {inf.payments?.map(p => (
                <tr key={p.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                  <td style={{ padding: '8px 10px' }}>{p.campaign_name || '—'}</td>
                  <td style={{ padding: '8px 10px', fontWeight: 500 }}>{fmtINR(p.amount)}</td>
                  <td style={{ padding: '8px 10px' }}><Badge label={p.status} color={statusColor(p.status)} /></td>
                  <td style={{ padding: '8px 10px', color: '#888' }}>{p.due_date ? new Date(p.due_date).toLocaleDateString('en-IN') : '—'}</td>
                  <td style={{ padding: '8px 10px', color: '#888' }}>{p.paid_date ? new Date(p.paid_date).toLocaleDateString('en-IN') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        {/* Notes */}
        <Card style={{ gridColumn: '1/-1' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Notes</div>
          {editing ? (
            <textarea value={form.notes ?? ''} onChange={e => f('notes')(e.target.value)} rows={3}
              style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
          ) : <div style={{ fontSize: 13, color: inf.notes ? '#1a1a1a' : '#ccc' }}>{inf.notes || 'No notes.'}</div>}
        </Card>
      </div>
    </div>
  );
}
