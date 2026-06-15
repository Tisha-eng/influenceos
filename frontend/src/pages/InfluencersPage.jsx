import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { influencers as infApi } from '../lib/api';
import { PageHeader, Badge, Btn, Input, Select, statusColor, fmtNum, fmtINR, Modal } from '../components/ui';
import { Plus, Search, Upload } from 'lucide-react';
import toast from 'react-hot-toast';

const NICHES = ['Fashion', 'Beauty', 'Lifestyle', 'Fitness', 'Tech', 'Food', 'Travel', 'Finance', 'Education', 'Entertainment'];
const STATUSES = ['active', 'negotiating', 'inactive', 'blacklisted'];
const PLATFORMS = ['instagram', 'youtube', 'linkedin'];

const EMPTY = { name: '', ig_handle: '', yt_channel: '', li_handle: '', niche: '', city: '', ig_followers: '', yt_subscribers: '', li_followers: '', ig_eng_rate: '', rate_ig_reel: '', rate_ig_post: '', rate_ig_story: '', rate_yt_video: '', rate_li_post: '', manager_name: '', manager_email: '', manager_phone: '', agency_name: '', status: 'active', notes: '' };

export default function InfluencersPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [niche, setNiche] = useState('');
  const [status, setStatus] = useState('');
  const [platform, setPlatform] = useState('');
  const [sort, setSort] = useState('created_at');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['influencers', search, niche, status, platform, sort],
    queryFn: () => infApi.list({ search, niche, status, platform, sort, limit: 100 }),
    keepPreviousData: true,
  });

  const createMut = useMutation({
    mutationFn: infApi.create,
    onSuccess: () => { qc.invalidateQueries(['influencers']); setShowForm(false); setForm(EMPTY); toast.success('Influencer added'); },
    onError: (e) => toast.error(e),
  });

  const f = (k) => (v) => setForm(prev => ({ ...prev, [k]: v }));

  const avatarColors = ['#eef2ff', '#dcfce7', '#fef3c7', '#dbeafe', '#fce7f3', '#f0fdf4'];
  const av = (name, i) => ({ bg: avatarColors[i % avatarColors.length], initials: name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() });

  return (
    <div>
      <PageHeader
        title="Influencers"
        subtitle={data ? `${data.total} total` : ''}
        action={<div style={{ display: 'flex', gap: 8 }}>
          <Btn onClick={() => navigate('/import')}><Upload size={14} /> Import CSV</Btn>
          <Btn variant="primary" onClick={() => setShowForm(true)}><Plus size={14} /> Add Influencer</Btn>
        </div>}
      />

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#aaa' }} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, handle…"
            style={{ padding: '7px 10px 7px 28px', borderRadius: 7, border: '1px solid #d1d5db', fontSize: 13, fontFamily: 'inherit', width: 220, outline: 'none' }} />
        </div>
        <select value={niche} onChange={e => setNiche(e.target.value)} style={selStyle}>
          <option value="">All niches</option>
          {NICHES.map(n => <option key={n}>{n}</option>)}
        </select>
        <select value={platform} onChange={e => setPlatform(e.target.value)} style={selStyle}>
          <option value="">All platforms</option>
          {PLATFORMS.map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
        </select>
        <select value={status} onChange={e => setStatus(e.target.value)} style={selStyle}>
          <option value="">All statuses</option>
          {STATUSES.map(s => <option key={s}>{s}</option>)}
        </select>
        <select value={sort} onChange={e => setSort(e.target.value)} style={selStyle}>
          <option value="created_at">Sort: Newest</option>
          <option value="ig_followers">Sort: IG Followers</option>
          <option value="yt_subscribers">Sort: YT Subscribers</option>
          <option value="ig_eng_rate">Sort: Engagement Rate</option>
          <option value="rate_ig_reel">Sort: Reel Rate</option>
          <option value="name">Sort: Name A–Z</option>
        </select>
      </div>

      {/* Table */}
      <div style={{ background: '#fff', border: '1px solid #e8e8e6', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Name', 'Niche', 'Platforms', 'IG Followers', 'Eng. Rate', 'Rate/Reel', 'Manager', 'Status'].map(h => (
                <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: '#aaa' }}>Loading…</td></tr>}
            {!isLoading && !data?.data?.length && <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: '#aaa' }}>No influencers found. Add one or import from CSV.</td></tr>}
            {data?.data?.map((inf, i) => {
              const { bg, initials } = av(inf.name, i);
              return (
                <tr key={inf.id} onClick={() => navigate(`/influencers/${inf.id}`)}
                  style={{ borderBottom: '1px solid #f3f3f1', cursor: 'pointer', transition: 'background 0.1s' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#fafaf9'}
                  onMouseLeave={e => e.currentTarget.style.background = ''}>
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <div style={{ width: 30, height: 30, borderRadius: '50%', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, flexShrink: 0 }}>{initials}</div>
                      <div>
                        <div style={{ fontWeight: 500 }}>{inf.name}</div>
                        <div style={{ fontSize: 11, color: '#aaa' }}>{inf.ig_handle || inf.yt_channel || inf.li_handle || ''}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '10px 14px' }}>{inf.niche ? <Badge label={inf.niche} color="indigo" /> : <span style={{ color: '#ccc' }}>—</span>}</td>
                  <td style={{ padding: '10px 14px', fontSize: 11, color: '#666' }}>
                    {[inf.ig_followers > 0 && 'IG', inf.yt_subscribers > 0 && 'YT', inf.li_followers > 0 && 'LI'].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td style={{ padding: '10px 14px' }}>{fmtNum(inf.ig_followers)}</td>
                  <td style={{ padding: '10px 14px' }}>{inf.ig_eng_rate ? `${parseFloat(inf.ig_eng_rate).toFixed(1)}%` : '—'}</td>
                  <td style={{ padding: '10px 14px' }}>{fmtINR(inf.rate_ig_reel)}</td>
                  <td style={{ padding: '10px 14px', color: '#666' }}>{inf.manager_name || '—'}</td>
                  <td style={{ padding: '10px 14px' }}><Badge label={inf.status} color={statusColor(inf.status)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add influencer modal */}
      {showForm && (
        <Modal title="Add Influencer" onClose={() => setShowForm(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={{ gridColumn: '1/-1' }}><Input label="Full Name *" value={form.name} onChange={f('name')} placeholder="Priya Ahuja" /></div>
            <Input label="Instagram Handle" value={form.ig_handle} onChange={f('ig_handle')} placeholder="@priya.ahuja" />
            <Input label="YouTube Channel" value={form.yt_channel} onChange={f('yt_channel')} placeholder="Priya Ahuja" />
            <Input label="LinkedIn Handle" value={form.li_handle} onChange={f('li_handle')} placeholder="priya-ahuja" />
            <Select label="Niche" value={form.niche} onChange={f('niche')} options={NICHES} />
            <Input label="City" value={form.city} onChange={f('city')} placeholder="Mumbai" />
            <Input label="IG Followers" type="number" value={form.ig_followers} onChange={f('ig_followers')} />
            <Input label="YT Subscribers" type="number" value={form.yt_subscribers} onChange={f('yt_subscribers')} />
            <Input label="LI Followers" type="number" value={form.li_followers} onChange={f('li_followers')} />
            <Input label="Engagement Rate %" type="number" value={form.ig_eng_rate} onChange={f('ig_eng_rate')} placeholder="4.2" />
            <Input label="Rate/Reel (₹)" type="number" value={form.rate_ig_reel} onChange={f('rate_ig_reel')} />
            <Input label="Rate/Post (₹)" type="number" value={form.rate_ig_post} onChange={f('rate_ig_post')} />
            <Input label="Rate/Story (₹)" type="number" value={form.rate_ig_story} onChange={f('rate_ig_story')} />
            <Input label="Rate/YT Video (₹)" type="number" value={form.rate_yt_video} onChange={f('rate_yt_video')} />
            <Input label="Manager Name" value={form.manager_name} onChange={f('manager_name')} />
            <Input label="Manager Contact" value={form.manager_phone} onChange={f('manager_phone')} />
            <div style={{ gridColumn: '1/-1' }}><Select label="Status" value={form.status} onChange={f('status')} options={STATUSES} /></div>
            <div style={{ gridColumn: '1/-1' }}>
              <label style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>Notes</label>
              <textarea value={form.notes} onChange={e => f('notes')(e.target.value)} rows={2}
                style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setShowForm(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => createMut.mutate(form)} disabled={!form.name || createMut.isPending}>
              {createMut.isPending ? 'Saving…' : 'Add Influencer'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

const selStyle = { fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff', outline: 'none' };
