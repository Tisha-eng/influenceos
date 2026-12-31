import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { influencers as infApi } from '../lib/api';
import { rosterMetricSource } from '../lib/rosterMetricSource.mjs';
import { PageHeader, Badge, Btn, Input, Select, fmtMetric, fmtINR, Modal } from '../components/ui';
import { Plus, Search, Upload } from 'lucide-react';
import toast from 'react-hot-toast';

const CATEGORIES = ['nano', 'micro', 'macro', 'mega'];
const PLATFORMS = ['YT', 'Instagram', 'LinkedIn'];

const EMPTY = { name: '', category: '', domain: '', platform: '', platform_link: '', followers: '', region: '', avg_views: '', rate: '', deliverables: '', phone_number: '', manager_phone: '', language: '', notes: '' };

const StoredMetric = ({inf,field}) => {
  const {label,title}=rosterMetricSource(inf,field);
  return <div title={title} style={{minWidth:93}}>
    <div>{fmtMetric(inf[field])}</div>
    {label && <div style={{fontSize:10,color:'#64748b',lineHeight:1.3,marginTop:2}}>{label}</div>}
  </div>;
};

export default function InfluencersPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [platform, setPlatform] = useState('');
  const [sort, setSort] = useState('created_at');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);

  const { data, isLoading } = useQuery({
    queryKey: ['influencers', search, category, platform, sort],
    queryFn: () => infApi.list({ search, category, platform, sort, limit: 100 }),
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
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, domain…"
            style={{ padding: '7px 10px 7px 28px', borderRadius: 7, border: '1px solid #d1d5db', fontSize: 13, fontFamily: 'inherit', width: 220, outline: 'none' }} />
        </div>
        <select value={category} onChange={e => setCategory(e.target.value)} style={selStyle}>
          <option value="">All categories</option>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={platform} onChange={e => setPlatform(e.target.value)} style={selStyle}>
          <option value="">All platforms</option>
          {PLATFORMS.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={sort} onChange={e => setSort(e.target.value)} style={selStyle}>
          <option value="created_at">Sort: Newest</option>
          <option value="followers">Sort: Stored Followers</option>
          <option value="avg_views">Sort: Stored Avg Views</option>
          <option value="rate">Sort: Rate</option>
          <option value="name">Sort: Name A–Z</option>
        </select>
      </div>

      <div style={{fontSize:11,color:'#64748b',margin:'-8px 0 12px'}}>
        Counts and sorting use saved values. Different platforms and metric sources are not directly comparable; open a creator for provenance details.
      </div>
      {/* Table */}
      <div style={{ background: '#fff', border: '1px solid #e8e8e6', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Name', 'Category', 'Domain', 'Platform', 'Stored Followers', 'Stored Avg Views', 'Rate', 'Region'].map(h => (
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
                        <Link to={`/influencers/${inf.id}`} onClick={e => e.stopPropagation()} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 24, fontWeight: 500, color: '#334b9b', textDecoration: 'underline', textUnderlineOffset: 2 }}>{inf.name}</Link>
                        <div style={{ fontSize: 11, color: '#aaa' }}>{inf.platform_link || ''}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '10px 14px' }}>{inf.category ? <Badge label={inf.category} color="indigo" /> : <span style={{ color: '#ccc' }}>—</span>}</td>
                  <td style={{ padding: '10px 14px', color: '#666' }}>{inf.domain || '—'}</td>
                  <td style={{ padding: '10px 14px', fontSize: 11, color: '#666' }}>{inf.platform || '—'}</td>
                  <td style={{ padding: '10px 14px' }}><StoredMetric inf={inf} field="followers" /></td>
                  <td style={{ padding: '10px 14px' }}><StoredMetric inf={inf} field="avg_views" /></td>
                  <td style={{ padding: '10px 14px' }}>{fmtINR(inf.rate)}</td>
                  <td style={{ padding: '10px 14px', color: '#666' }}>{inf.region || '—'}</td>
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
            <Select label="Category" value={form.category} onChange={f('category')} options={CATEGORIES} />
            <Select label="Platform" value={form.platform} onChange={f('platform')} options={PLATFORMS} />
            <Input label="Domain" value={form.domain} onChange={f('domain')} placeholder="Fashion" />
            <Input label="Platform Link" value={form.platform_link} onChange={f('platform_link')} placeholder="https://instagram.com/..." />
            <Input label="Followers" type="number" value={form.followers} onChange={f('followers')} />
            <Input label="Average Views" type="number" value={form.avg_views} onChange={f('avg_views')} />
            <Input label="Rate (₹)" type="number" value={form.rate} onChange={f('rate')} />
            <Input label="Region" value={form.region} onChange={f('region')} placeholder="Mumbai" />
            <Input label="Deliverables" value={form.deliverables} onChange={f('deliverables')} placeholder="2 reels, 1 story" />
            <Input label="Phone Number" value={form.phone_number} onChange={f('phone_number')} />
            <Input label="Manager Phone" value={form.manager_phone} onChange={f('manager_phone')} />
            <Input label="Language" value={form.language} onChange={f('language')} />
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
