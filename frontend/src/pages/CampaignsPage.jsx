// CampaignsPage.jsx
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { campaigns as campApi, clients as clientApi } from '../lib/api';
import { PageHeader, Card, Badge, Btn, Input, Select, Modal, statusColor, fmtINR } from '../components/ui';
import { Plus, Megaphone } from 'lucide-react';
import toast from 'react-hot-toast';

const EMPTY = { client_id: '', name: '', brief: '', platform: 'instagram', content_type: 'reel', budget_total: '', start_date: '', end_date: '', status: 'planning', goal_reach: '', notes: '' };

export function CampaignsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [briefFiles, setBriefFiles] = useState([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = ['', 'planning', 'active', 'completed', 'paused', 'cancelled', 'archived'];
  const requestedStatus = searchParams.get('status') || '';
  const filter = filters.includes(requestedStatus) ? requestedStatus : '';
  const setFilter = status => setSearchParams(status ? { status } : {});

  const { data: campaigns = [], isLoading } = useQuery({ queryKey: ['campaigns', filter], queryFn: () => campApi.list(filter ? { status: filter } : {}) });
  const { data: clients = [] } = useQuery({ queryKey: ['clients'], queryFn: clientApi.list });

  const createMut = useMutation({
    mutationFn: async ({ fields, file }) => {
      const campaign = await campApi.create({ ...fields, client_id: fields.client_id || null });
      if (file.length) {
        try {
          await campApi.uploadBriefs(campaign.id, file);
        } catch {
          return { retryId: campaign.id };
        }
      }
      return {};
    },
    onSuccess: ({ retryId }) => {
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
      setForm(EMPTY);
      setBriefFiles([]);
      if (retryId) {
        toast.error('Campaign created, but the brief upload failed. Retry with Add briefs.', { duration: 8000 });
        navigate('/campaigns/' + retryId);
      } else toast.success('Campaign created');
    },
    onError: e => toast.error(e),
  });

  const closeForm = () => {
    if (createMut.isPending) return;
    setBriefFiles([]);
    setShowForm(false);
  };
  const f = k => v => setForm(p => ({ ...p, [k]: v }));
  const statuses = ['planning', 'active', 'completed', 'paused', 'cancelled'];

  const progressPct = c => {
    if (!c.budget_total || c.budget_total === '0') return 0;
    return Math.min(100, Math.round((c.budget_spent / c.budget_total) * 100));
  };

  return (
    <div>
      <PageHeader title="Campaigns" subtitle={`${campaigns.length} campaigns`}
        action={<Btn variant="primary" onClick={() => setShowForm(true)}><Plus size={14} /> New Campaign</Btn>} />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
        {filters.map(s => (
          <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}
            style={{ fontSize: 12, padding: '5px 12px', borderRadius: 20, border: '1px solid', cursor: 'pointer', fontFamily: 'inherit',
              borderColor: filter === s ? '#4f46e5' : '#e8e8e6', background: filter === s ? '#eef2ff' : '#fff',
              color: filter === s ? '#4f46e5' : '#666', fontWeight: filter === s ? 500 : 400 }}>
            {s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All (not archived)'}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
        {isLoading && <div style={{ color: '#aaa' }}>Loading…</div>}
        {!isLoading && !campaigns.length && (
          <div style={{ color: '#aaa', padding: 32, textAlign: 'center', background: '#fff', borderRadius: 10, border: '1px solid #e8e8e6', gridColumn: '1/-1' }}>
            {filter ? 'No campaigns with this status.' : 'No campaigns yet. Create your first one.'}
          </div>
        )}
        {campaigns.map(c => (
          <Card key={c.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/campaigns/${c.id}`)}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: 8, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Megaphone size={18} color="#4f46e5" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Badge label={c.status || 'Unknown status'} color={statusColor(c.status)} />
                  <span style={{ fontSize: 11, color: '#aaa' }}>{c.platform}</span>
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12, color: '#666', marginBottom: 12 }}>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Client</div>{c.client_name || '—'}</div>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Influencers</div>{c.influencer_count}</div>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Budget</div><span style={{ fontWeight: 500, color: '#1a1a1a' }}>{fmtINR(c.budget_total)}</span></div>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Due</div>{c.end_date ? new Date(c.end_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</div>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#888', marginBottom: 4 }}>
                <span>Budget spent</span>
                <span>{progressPct(c)}%</span>
              </div>
              <div style={{ background: '#f3f3f1', borderRadius: 4, height: 5 }}>
                <div style={{ height: '100%', width: `${progressPct(c)}%`, background: '#4f46e5', borderRadius: 4 }} />
              </div>
            </div>
          </Card>
        ))}
      </div>

      {showForm && (
        <Modal title="New Campaign" onClose={closeForm}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={{ gridColumn: '1/-1' }}><Input label="Campaign Name *" value={form.name} onChange={f('name')} placeholder="Diwali Collection 2024" /></div>
            <Select label="Client" value={form.client_id} onChange={f('client_id')} options={clients.map(c => ({ value: c.id, label: c.name }))} placeholder="Select client" />
            <Select label="Status" value={form.status} onChange={f('status')} options={statuses} />
            <Select label="Platform" value={form.platform} onChange={f('platform')} options={['instagram','youtube','linkedin','multi']} />
            <Select label="Content Type" value={form.content_type} onChange={f('content_type')} options={['reel','post','story','video','mixed']} />
            <Input label="Budget (₹)" type="number" value={form.budget_total} onChange={f('budget_total')} />
            <Input label="Start Date" type="date" value={form.start_date} onChange={f('start_date')} />
            <Input label="End Date" type="date" value={form.end_date} onChange={f('end_date')} />
            <Input label="Goal Reach (KPI)" type="number" value={form.goal_reach} onChange={f('goal_reach')} placeholder="e.g. 4500000" />
            <div style={{ gridColumn: '1/-1' }}>
              <label htmlFor="brief-text" style={{ fontSize: 13 }}>Brief text</label>
              <textarea id="brief-text" rows={4} maxLength={50000} placeholder="Paste instructions or links here" value={form.brief} onChange={e => f('brief')(e.target.value)}
                style={{ display: 'block', boxSizing: 'border-box', width: '100%', margin: '6px 0 14px', padding: 10, font: 'inherit', fontSize: 13, resize: 'vertical', borderRadius: 8, border: '1px solid #d1d5db' }} />
              <label htmlFor="new-briefs" style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>Brief attachments</label>
              <input id="new-briefs" type="file" multiple disabled={createMut.isPending}
                style={{ maxWidth: '100%' }} onChange={e => {
                  const files = [...briefFiles, ...e.target.files];
                  e.target.value = '';
                  if (files.length > 5 || files.some(file => !file.size || file.size > 10 * 1024 * 1024)) {
                    toast.error('Choose up to 5 non-empty files, 10 MB each.');
                    return;
                  }
                  setBriefFiles(files);
                }} />
              <p style={{ fontSize: 12, color: '#666' }}>Optional · Up to 5 files at a time · 10 MB each</p>
              {briefFiles.map((file, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 6 }}>
                  <span style={{ flex: 1, overflowWrap: 'anywhere', fontSize: 13 }}>{file.name}</span>
                  <Btn disabled={createMut.isPending} onClick={() => setBriefFiles(briefFiles.filter((_, j) => j !== i))}>Remove</Btn>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn disabled={createMut.isPending} onClick={closeForm}>Cancel</Btn>
            <Btn variant="primary" onClick={() => createMut.mutate({ fields: form, file: briefFiles })} disabled={!form.name || createMut.isPending}>
              {createMut.isPending ? 'Creating…' : 'Create Campaign'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default CampaignsPage;
