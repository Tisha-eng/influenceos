// CampaignsPage.jsx
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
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
  const [filter, setFilter] = useState('');

  const { data: campaigns = [], isLoading } = useQuery({ queryKey: ['campaigns', filter], queryFn: () => campApi.list(filter ? { status: filter } : {}) });
  const { data: clients = [] } = useQuery({ queryKey: ['clients'], queryFn: clientApi.list });

  const createMut = useMutation({
    mutationFn: campApi.create,
    onSuccess: () => { qc.invalidateQueries(['campaigns']); setShowForm(false); setForm(EMPTY); toast.success('Campaign created'); },
    onError: e => toast.error(e),
  });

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

      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        {['', 'planning', 'active', 'completed', 'paused'].map(s => (
          <button key={s} onClick={() => setFilter(s)}
            style={{ fontSize: 12, padding: '5px 12px', borderRadius: 20, border: '1px solid', cursor: 'pointer', fontFamily: 'inherit',
              borderColor: filter === s ? '#4f46e5' : '#e8e8e6', background: filter === s ? '#eef2ff' : '#fff',
              color: filter === s ? '#4f46e5' : '#666', fontWeight: filter === s ? 500 : 400 }}>
            {s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All'}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
        {isLoading && <div style={{ color: '#aaa' }}>Loading…</div>}
        {!isLoading && !campaigns.length && (
          <div style={{ color: '#aaa', padding: 32, textAlign: 'center', background: '#fff', borderRadius: 10, border: '1px solid #e8e8e6', gridColumn: '1/-1' }}>
            No campaigns yet. Create your first one.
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
                  <Badge label={c.status} color={statusColor(c.status)} />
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
        <Modal title="New Campaign" onClose={() => setShowForm(false)}>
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
              <label style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>Brief</label>
              <textarea value={form.brief} onChange={e => f('brief')(e.target.value)} rows={3}
                style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setShowForm(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => createMut.mutate(form)} disabled={!form.name || createMut.isPending}>
              {createMut.isPending ? 'Creating…' : 'Create Campaign'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default CampaignsPage;
