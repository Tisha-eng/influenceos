// CampaignDetailPage.jsx
import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { campaigns as campApi, influencers as infApi } from '../lib/api';
import { Card, Badge, Btn, Input, Select, Modal, statusColor, fmtINR, fmtNum } from '../components/ui';
import { ArrowLeft, Plus, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';

export default function CampaignDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [showAddInf, setShowAddInf] = useState(false);
  const [infSearch, setInfSearch] = useState('');
  const [addForm, setAddForm] = useState({ influencer_id: '', agreed_rate: '', content_type: 'reel', deliverable_count: 1 });

  const { data: camp, isLoading } = useQuery({ queryKey: ['campaign', id], queryFn: () => campApi.get(id) });
  const { data: infResults } = useQuery({ queryKey: ['influencers-search', infSearch], queryFn: () => infApi.list({ search: infSearch, limit: 20 }), enabled: infSearch.length > 1 });

  const addInfMut = useMutation({
    mutationFn: (data) => campApi.addInfluencer(id, data),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); setShowAddInf(false); toast.success('Influencer added to campaign'); },
    onError: e => toast.error(e),
  });

  const updateCIMut = useMutation({
    mutationFn: ({ ciId, data }) => campApi.updateInfluencer(id, ciId, data),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); toast.success('Updated'); },
    onError: e => toast.error(e),
  });

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;
  if (!camp) return <div style={{ color: '#888', padding: 40 }}>Campaign not found.</div>;

  const CI_STATUSES = ['outreach','confirmed','content_pending','content_submitted','approved','published','paid'];

  return (
    <div>
      <button onClick={() => navigate('/campaigns')} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#888', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 20, fontFamily: 'inherit' }}>
        <ArrowLeft size={14} /> Back to Campaigns
      </button>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>{camp.name}</h1>
            <Badge label={camp.status} color={statusColor(camp.status)} />
          </div>
          <div style={{ fontSize: 13, color: '#888' }}>{camp.client_name} · {camp.platform} · {camp.content_type}</div>
        </div>
        <Btn variant="primary" onClick={() => setShowAddInf(true)}><Plus size={14} /> Add Influencer</Btn>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 20 }}>
        {[
          { label: 'Budget', value: fmtINR(camp.budget_total) },
          { label: 'Spent', value: fmtINR(camp.budget_spent || 0) },
          { label: 'Influencers', value: camp.influencers?.length || 0 },
          { label: 'End Date', value: camp.end_date ? new Date(camp.end_date).toLocaleDateString('en-IN') : '—' },
        ].map(s => (
          <Card key={s.label}>
            <div style={{ fontSize: 11, color: '#888', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>{s.label}</div>
            <div style={{ fontSize: 20, fontWeight: 600 }}>{s.value}</div>
          </Card>
        ))}
      </div>

      {camp.brief && <Card style={{ marginBottom: 18 }}><div style={{ fontSize: 11, color: '#888', fontWeight: 500, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Brief</div><div style={{ fontSize: 13 }}>{camp.brief}</div></Card>}

      {/* Influencer table */}
      <Card style={{ padding: 0 }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e8e8e6', fontWeight: 600, fontSize: 13 }}>Influencers ({camp.influencers?.length || 0})</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Influencer', 'Niche', 'Content', 'Agreed Rate', 'Status', 'Live URL', 'Actions'].map(h => (
                <th key={h} style={{ padding: '9px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!camp.influencers?.length && <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: '#aaa' }}>No influencers added yet.</td></tr>}
            {camp.influencers?.map(ci => (
              <tr key={ci.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                <td style={{ padding: '10px 14px' }}>
                  <div style={{ fontWeight: 500 }}>{ci.name}</div>
                  <div style={{ fontSize: 11, color: '#aaa' }}>{ci.ig_handle || ci.yt_channel}</div>
                </td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{ci.niche || '—'}</td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{ci.content_type || '—'} ×{ci.deliverable_count}</td>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{fmtINR(ci.agreed_rate)}</td>
                <td style={{ padding: '10px 14px' }}>
                  <select value={ci.assignment_status} onChange={e => updateCIMut.mutate({ ciId: ci.id, data: { ...ci, status: e.target.value } })}
                    style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff' }}>
                    {CI_STATUSES.map(s => <option key={s}>{s}</option>)}
                  </select>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  {ci.live_url ? <a href={ci.live_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#4f46e5', display: 'flex', alignItems: 'center', gap: 4 }}><ExternalLink size={12} /> View</a> : <span style={{ color: '#ccc', fontSize: 12 }}>—</span>}
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <button onClick={() => { const url = prompt('Live URL:', ci.live_url || ''); if (url !== null) updateCIMut.mutate({ ciId: ci.id, data: { ...ci, status: ci.assignment_status, live_url: url } }); }}
                    style={{ fontSize: 11, color: '#4f46e5', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
                    Update URL
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {showAddInf && (
        <Modal title="Add Influencer to Campaign" onClose={() => setShowAddInf(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>Search Influencer</label>
              <input value={infSearch} onChange={e => setInfSearch(e.target.value)} placeholder="Type name or handle…"
                style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              {infResults?.data?.length > 0 && (
                <div style={{ border: '1px solid #e8e8e6', borderRadius: 7, marginTop: 4, maxHeight: 160, overflow: 'auto' }}>
                  {infResults.data.map(inf => (
                    <div key={inf.id} onClick={() => { setAddForm(p => ({ ...p, influencer_id: inf.id })); setInfSearch(inf.name); }}
                      style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid #f3f3f1', background: addForm.influencer_id === inf.id ? '#eef2ff' : '#fff' }}>
                      <span style={{ fontWeight: 500 }}>{inf.name}</span>
                      <span style={{ color: '#888', fontSize: 11, marginLeft: 8 }}>{inf.ig_handle} · {inf.niche}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <Input label="Agreed Rate (₹)" type="number" value={addForm.agreed_rate} onChange={v => setAddForm(p => ({ ...p, agreed_rate: v }))} />
            <Select label="Content Type" value={addForm.content_type} onChange={v => setAddForm(p => ({ ...p, content_type: v }))} options={['reel','post','story','video','short','mixed']} />
            <Input label="Deliverable Count" type="number" value={addForm.deliverable_count} onChange={v => setAddForm(p => ({ ...p, deliverable_count: v }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setShowAddInf(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => addInfMut.mutate(addForm)} disabled={!addForm.influencer_id || addInfMut.isPending}>
              {addInfMut.isPending ? 'Adding…' : 'Add to Campaign'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
