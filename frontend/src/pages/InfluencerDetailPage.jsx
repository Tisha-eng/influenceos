import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { influencers as infApi } from '../lib/api';
import { Card, Badge, Btn, Select, statusColor, fmtMetric, fmtINR } from '../components/ui';
import { ArrowLeft, Edit2, Save, X, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';

const CATEGORIES = ['nano', 'micro', 'macro', 'mega'];
const PLATFORMS = ['YT', 'Instagram', 'LinkedIn'];

const Row = ({ label, value, field, type = 'text', options, editing, form, f }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 12px', padding: '8px 0', borderBottom: '1px solid #f3f3f1' }}>
    <span style={{ fontSize: 11, fontWeight: 500, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', minWidth: 100 }}>{label}</span>
    {editing && field ? (
      options ? <Select value={form[field]} onChange={f(field)} options={options} style={{ fontSize: 13 }} />
        : <input type={type} value={form[field] ?? ''} onChange={e => f(field)(e.target.value)}
            style={{ fontSize: 13, padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: 6, fontFamily: 'inherit', textAlign: 'right', width: 180 }} />
    ) : <span style={{ fontSize: 13, color: '#1a1a1a', fontWeight: 400, minWidth: 0, flex: '1 1 80px', overflowWrap: 'anywhere', textAlign: 'right' }}>{value || <span style={{ color: '#ccc' }}>—</span>}</span>}
  </div>
);

export default function InfluencerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [refreshNotice, setRefreshNotice] = useState(null);

  const { data: inf, isLoading } = useQuery({ queryKey: ['influencer', id], queryFn: () => infApi.get(id) });

  const updateMut = useMutation({
    mutationFn: (data) => infApi.update(id, data),
    onSuccess: (updated) => { qc.setQueryData(['influencer', id], prev => ({ ...prev, ...updated })); setEditing(false); setRefreshNotice(null); qc.invalidateQueries({queryKey:['influencers']}); toast.success('Saved'); },
    onError: (e) => { qc.invalidateQueries({queryKey:['influencer', id]}); toast.error(e); },
  });

  const refreshMut = useMutation({
    mutationFn: (confirmation) => infApi.refreshStats(id,confirmation),
    onSuccess: (data) => {
      if (data.skipped) { setRefreshNotice(data); return; }
      setRefreshNotice(null);
      qc.invalidateQueries({queryKey:['influencer', id]});
      qc.invalidateQueries({queryKey:['influencers']});
      if(data.platform==='Instagram'){
        toast.success('Instagram '+data.refreshed_fields.map(f=>f==='followers'?'followers':'Reel average').join(' and ')+' refreshed');
        if(data.unavailable?.length)setRefreshNotice({message:'Unavailable on this refresh: '+data.unavailable.join(', ')+'. Previously saved values are not newly verified. Unsupported counts are cleared if the account changed; check each field’s source below.'});
      }else toast.success(`Stats updated — ${fmtMetric(data.followers)} subscribers, ${fmtMetric(data.avg_views)} lifetime avg views`);
    },
    onError: (e) => { setRefreshNotice(null); qc.invalidateQueries({queryKey:['influencer', id]}); toast.error(typeof e === 'string' ? e : 'Failed to fetch stats'); },
  });

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;

  // inject spin keyframe once
  if (!document.getElementById('spin-style')) {
    const s = document.createElement('style');
    s.id = 'spin-style';
    s.textContent = '@keyframes spin { to { transform: rotate(360deg); } }';
    document.head.appendChild(s);
  }
  if (!inf) return <div style={{ color: '#888', padding: 40 }}>Not found.</div>;

  const startEdit = (channelUrl) => { setBaseline({...inf}); setForm({...inf,...(typeof channelUrl==='string'?{platform_link:channelUrl}:{})}); setEditing(true); };
  const saveEdit = () => {
    const fields=['name','category','domain','platform','platform_link','followers','region','avg_views','rate','deliverables','phone_number','manager_phone','language','notes'];
    const changes=Object.fromEntries(fields.filter(k=>String(form[k]??'')!==String(baseline[k]??'')).map(k=>[k,form[k]]));
    if(!Object.keys(changes).length){setEditing(false);return;}
    const linkChanged=(Object.hasOwn(changes,'platform')||Object.hasOwn(changes,'platform_link'))&&(['YT','Instagram'].includes(baseline.platform)||['YT','Instagram'].includes(form.platform));
    const confirmed=!linkChanged||window.confirm('Changing to a different creator profile makes previous saved stats unavailable. Save the new profile first, then refresh or enter its own stats. Continue?');
    if(!confirmed)return;
    updateMut.mutate({changes,expected_version:baseline.edit_version,confirm_channel_change:linkChanged});
  };
  const f = (k) => (v) => setForm(prev => ({ ...prev, [k]: v }));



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
            <div style={{ fontSize: 13, color: '#888', marginTop: 2 }}>{inf.platform} {inf.domain && `· ${inf.domain}`}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {(inf.platform === 'YT' || inf.platform === 'Instagram') && !editing && (
            <Btn onClick={() => refreshMut.mutate()} disabled={refreshMut.isPending || updateMut.isPending}
              title={inf.platform === 'Instagram' ? 'Refresh public professional Instagram statistics via Meta (verified app owner only during pilot)' : 'Fetch latest stats from YouTube'}>
              <RefreshCw size={14} style={{ animation: refreshMut.isPending ? 'spin 1s linear infinite' : 'none' }} />
              {refreshMut.isPending ? 'Fetching…' : 'Refresh Stats'}
            </Btn>
          )}
          {editing ? (
            <>
              <Btn onClick={() => setEditing(false)}><X size={14} /> Cancel</Btn>
              <Btn variant="primary" onClick={saveEdit} disabled={updateMut.isPending}><Save size={14} /> {updateMut.isPending ? 'Saving…' : 'Save Changes'}</Btn>
            </>
          ) : <Btn onClick={()=>startEdit()} disabled={refreshMut.isPending}><Edit2 size={14} /> Edit</Btn>}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
        {/* Profile */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Profile</div>
          <Row editing={editing} form={form} f={f} label="Category" value={inf.category} field="category" options={CATEGORIES} />
          <Row editing={editing} form={form} f={f} label="Domain" value={inf.domain} field="domain" />
          <Row editing={editing} form={form} f={f} label="Platform" value={inf.platform} field="platform" options={PLATFORMS} />
          <Row editing={editing} form={form} f={f} label="Platform Link" value={inf.platform_link} field="platform_link" />
          <Row editing={editing} form={form} f={f} label="Region" value={inf.region} field="region" />
          <Row editing={editing} form={form} f={f} label="Language" value={inf.language} field="language" />
        </Card>

        {/* Stats */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Stats & Rates</div>
          <Row editing={editing} form={form} f={f} label="Followers" value={fmtMetric(inf.followers)} field="followers" type="number" />
          <Row editing={editing} form={form} f={f} label="Average Views" value={fmtMetric(inf.avg_views)} field="avg_views" type="number" />
          {inf.platform==='Instagram' && !editing && <div style={{color:'#64748b',fontSize:11,margin:'8px 0',lineHeight:1.5}}>
            <div>Followers: {inf.instagram_followers_meta ? 'Meta Business Discovery · @'+inf.instagram_followers_meta.username+' · '+new Date(inf.instagram_followers_meta.fetched_at).toLocaleString('en-IN') : (inf.followers==null?'Unavailable; no verified count':'Previously saved observation; not verified by Meta for this account')}</div>
            <div>Average views: {inf.instagram_views_meta ? 'Meta public Reel mean · '+inf.instagram_views_meta.sample_count+' Reels · '+new Date(inf.instagram_views_meta.window_start).toLocaleDateString('en-IN')+' to '+new Date(inf.instagram_views_meta.window_end).toLocaleDateString('en-IN')+' · fetched '+new Date(inf.instagram_views_meta.fetched_at).toLocaleString('en-IN') : (inf.avg_views==null?'Unavailable; no verified average':'Previously saved observation; not verified by Meta for this account')}</div>
            {inf.instagram_views_meta && <div>Most recent eligible Reels among {inf.instagram_views_meta.scanned_media} returned media entries ({inf.instagram_views_meta.eligible_reels} unique Reels; {inf.instagram_views_meta.scanned_media-inf.instagram_views_meta.sample_count} entries outside the sample, including non-Reels, duplicates or older Reels); {inf.instagram_views_meta.scan_complete?'returned media scan complete':inf.instagram_views_meta.scan_status==='missing_cursor'?'continuation cursor unavailable; not latest overall':'bounded scan, not latest overall'}. Includes paid and organic views and may include Facebook crossposts.</div>}
          </div>}
          {inf.platform==='YT' && <p style={{color:'#64748b',fontSize:11,margin:'8px 0'}}>Saved roster statistics; source unverified. YouTube Refresh Stats calculates channel-lifetime views per public video, not recent campaign results, but a stored value may also be manually entered or imported.</p>}
          {refreshNotice && !editing && (!refreshNotice.edit_version || refreshNotice.edit_version===inf.edit_version) && <div role="status" style={{fontSize:12,padding:8,color:'#92400e',background:'#fffbeb',marginBottom:8}}>
            {refreshNotice.message}
            {refreshNotice.reason==='instagram_account_review' && <div style={{display:'grid',gap:6,marginTop:6}}>
              <a href={'https://instagram.com/'+refreshNotice.instagram_username} target="_blank" rel="noreferrer">Review @{refreshNotice.instagram_username}</a>
              <div>Returned account ID: {refreshNotice.instagram_account_id}{refreshNotice.previous_instagram_account_id?' · Saved ID: '+refreshNotice.previous_instagram_account_id:''}</div>
              <Btn disabled={refreshMut.isPending} onClick={()=>refreshMut.mutate({account_id:refreshNotice.instagram_account_id,username:refreshNotice.instagram_username,edit_version:refreshNotice.edit_version})}>Confirm Instagram account and refresh</Btn>
            </div>}
            {refreshNotice.channel_url && <div style={{display:'grid',gap:6,marginTop:6}}>
              <a href={refreshNotice.channel_url} target="_blank" rel="noreferrer">{refreshNotice.channel_title || 'Open resolved YouTube channel'}</a>
              <Btn onClick={()=>startEdit(refreshNotice.channel_url)}>Review channel URL</Btn>
            </div>}
          </div>}
          <Row editing={editing} form={form} f={f} label="Rate" value={fmtINR(inf.rate)} field="rate" type="number" />
          <Row editing={editing} form={form} f={f} label="Deliverables" value={inf.deliverables} field="deliverables" />
        </Card>

        {/* Contact */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Contact</div>
          <Row editing={editing} form={form} f={f} label="Phone Number" value={inf.phone_number} field="phone_number" />
          <Row editing={editing} form={form} f={f} label="Manager Phone" value={inf.manager_phone} field="manager_phone" />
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
