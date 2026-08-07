// CampaignDetailPage.jsx
import { useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { campaigns as campApi, influencers as infApi } from '../lib/api';
import { Card, Badge, Btn, Input, Select, Modal, statusColor, fmtINR, fmtNum } from '../components/ui';
import { ArrowLeft, Plus, ExternalLink, Trash2, Upload, FileText, BarChart3 } from 'lucide-react';
import toast from 'react-hot-toast';

const CI_STATUSES = ['outreach', 'script_pending', 'script_approved', 'content_live', 'paid'];
const CI_STATUS_LABELS = { outreach: 'Outreach', script_pending: 'Script Pending', script_approved: 'Script Approved', content_live: 'Live', paid: 'Paid' };
const EMPTY_DELIV_FORM = { campaign_influencer_id: '', platform: 'Instagram', content_type: 'reel', live_url: '', post_date: '', views: '', likes: '', comments: '', shares: '', saves: '' };

export default function CampaignDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [showAddInf, setShowAddInf] = useState(false);
  const [infSearch, setInfSearch] = useState('');
  const [addForm, setAddForm] = useState({ influencer_id: '', agreed_rate: '', content_type: 'reel', deliverable_count: 1, genre: '' });
  const [showAddTerm, setShowAddTerm] = useState(false);
  const [termForm, setTermForm] = useState({ package_name: '', term_label: '', percentage: '', due_date: '', amount: '', gst: '', due_amount: '', status: 'pending' });
  const termFileRefs = useRef({});
  const [showAddDeliv, setShowAddDeliv] = useState(false);
  const [delivForm, setDelivForm] = useState(EMPTY_DELIV_FORM);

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

  const addTermMut = useMutation({
    mutationFn: (data) => campApi.addPaymentTerm(id, data),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); setShowAddTerm(false); setTermForm({ package_name: '', term_label: '', percentage: '', due_date: '', amount: '', gst: '', due_amount: '', status: 'pending' }); toast.success('Payment term added'); },
    onError: e => toast.error(e),
  });

  const updateTermMut = useMutation({
    mutationFn: ({ termId, data }) => campApi.updatePaymentTerm(id, termId, data),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); toast.success('Updated'); },
    onError: e => toast.error(e),
  });

  const deleteTermMut = useMutation({
    mutationFn: (termId) => campApi.deletePaymentTerm(id, termId),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); toast.success('Removed'); },
    onError: e => toast.error(e),
  });

  const termInvoiceMut = useMutation({
    mutationFn: ({ termId, file }) => campApi.uploadTermInvoice(id, termId, file),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); toast.success('Invoice uploaded'); },
    onError: e => toast.error(typeof e === 'string' ? e : 'Upload failed'),
  });

  const addDelivMut = useMutation({
    mutationFn: ({ ciId, data }) => campApi.addDeliverable(id, ciId, data),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); setShowAddDeliv(false); setDelivForm(EMPTY_DELIV_FORM); toast.success('Deliverable added'); },
    onError: e => toast.error(typeof e === 'string' ? e : 'Failed to add deliverable'),
  });

  const updateDelivMut = useMutation({
    mutationFn: ({ deliverableId, data }) => campApi.updateDeliverable(id, deliverableId, data),
    onSuccess: () => qc.invalidateQueries(['campaign', id]),
    onError: e => toast.error(typeof e === 'string' ? e : 'Update failed'),
  });

  const deleteDelivMut = useMutation({
    mutationFn: (deliverableId) => campApi.deleteDeliverable(id, deliverableId),
    onSuccess: () => { qc.invalidateQueries(['campaign', id]); toast.success('Deliverable removed'); },
    onError: e => toast.error(typeof e === 'string' ? e : 'Failed to remove'),
  });

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;
  if (!camp) return <div style={{ color: '#888', padding: 40 }}>Campaign not found.</div>;

  const updateCI = (ci, patch) => updateCIMut.mutate({ ciId: ci.id, data: { status: ci.assignment_status, genre: ci.genre, utm_link: ci.utm_link, live_url: ci.live_url, live_date: ci.live_date, comments: ci.comments, notes: ci.notes, ...patch } });
  const updateDeliv = (d, patch) => updateDelivMut.mutate({
    deliverableId: d.id,
    data: { platform: d.platform, content_type: d.content_type, live_url: d.live_url, post_date: d.post_date ? d.post_date.slice(0, 10) : null,
      views: d.views, likes: d.likes, likes_status: d.likes_status, comments: d.comments,
      shares: d.shares, shares_status: d.shares_status, saves: d.saves, saves_status: d.saves_status, notes: d.notes, ...patch },
  });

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
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn onClick={() => navigate(`/campaigns/${id}/report`)}><BarChart3 size={14} /> View Report</Btn>
          <Btn variant="primary" onClick={() => setShowAddInf(true)}><Plus size={14} /> Add Influencer</Btn>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 12, marginBottom: 20 }}>
        {[
          { label: 'Budget', value: fmtINR(camp.budget_total) },
          { label: 'Spent', value: fmtINR(camp.budget_spent || 0) },
          { label: 'Influencers', value: camp.influencers?.length || 0 },
          { label: 'Goal Reach', value: camp.goal_reach ? fmtNum(camp.goal_reach) : '—' },
          { label: 'Actual Reach', value: camp.actual_reach ? fmtNum(camp.actual_reach) : '—' },
        ].map(s => (
          <Card key={s.label}>
            <div style={{ fontSize: 11, color: '#888', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>{s.label}</div>
            <div style={{ fontSize: 20, fontWeight: 600 }}>{s.value}</div>
          </Card>
        ))}
      </div>

      {camp.brief && <Card style={{ marginBottom: 18 }}><div style={{ fontSize: 11, color: '#888', fontWeight: 500, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Brief</div><div style={{ fontSize: 13 }}>{camp.brief}</div></Card>}

      {/* Influencer tracking table */}
      <Card style={{ padding: 0, marginBottom: 18 }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e8e8e6', fontWeight: 600, fontSize: 13 }}>Influencers ({camp.influencers?.length || 0})</div>
        <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Name', 'SM Link', 'Platform', 'Deliverables', 'Genre', 'Status', 'UTM Link', 'Live Content Link', 'Live Date', 'Comments'].map(h => (
                <th key={h} style={{ padding: '9px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!camp.influencers?.length && <tr><td colSpan={10} style={{ padding: 28, textAlign: 'center', color: '#aaa' }}>No influencers added yet.</td></tr>}
            {camp.influencers?.map(ci => (
              <tr key={ci.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{ci.name}</td>
                <td style={{ padding: '10px 14px' }}>
                  {ci.platform_link ? <a href={ci.platform_link} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#4f46e5' }}>Profile</a> : <span style={{ color: '#ccc' }}>—</span>}
                </td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{ci.platform || '—'}</td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{ci.content_type || '—'} ×{ci.deliverable_count}</td>
                <td style={{ padding: '10px 14px' }}>
                  <input defaultValue={ci.genre || ''} onBlur={e => e.target.value !== (ci.genre || '') && updateCI(ci, { genre: e.target.value })}
                    placeholder="Awareness…" style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 100 }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <select value={ci.assignment_status} onChange={e => updateCI(ci, { status: e.target.value })}
                    style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff' }}>
                    {CI_STATUSES.map(s => <option key={s} value={s}>{CI_STATUS_LABELS[s]}</option>)}
                  </select>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <input defaultValue={ci.utm_link || ''} onBlur={e => e.target.value !== (ci.utm_link || '') && updateCI(ci, { utm_link: e.target.value })}
                    placeholder="UTM link…" style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 120 }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  {ci.live_url ? <a href={ci.live_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#4f46e5', display: 'flex', alignItems: 'center', gap: 4 }}><ExternalLink size={12} /> View</a> : <span style={{ color: '#ccc', fontSize: 12 }}>—</span>}
                  <button onClick={() => { const url = prompt('Live content link:', ci.live_url || ''); if (url !== null) updateCI(ci, { live_url: url }); }}
                    style={{ fontSize: 10, color: '#4f46e5', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', display: 'block', marginTop: 2 }}>
                    Edit
                  </button>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <input type="date" defaultValue={ci.live_date ? ci.live_date.slice(0, 10) : ''} onBlur={e => e.target.value !== (ci.live_date ? ci.live_date.slice(0, 10) : '') && updateCI(ci, { live_date: e.target.value || null })}
                    style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit' }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <input defaultValue={ci.comments || ''} onBlur={e => e.target.value !== (ci.comments || '') && updateCI(ci, { comments: e.target.value })}
                    placeholder="—" style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 120 }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      {/* Deliverables — one row per published post, feeds the client report */}
      <Card style={{ padding: 0, marginBottom: 18 }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e8e8e6', fontWeight: 600, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          Deliverables ({camp.deliverables?.length || 0})
          <Btn onClick={() => setShowAddDeliv(true)} disabled={!camp.influencers?.length}><Plus size={14} /> Add Deliverable</Btn>
        </div>
        <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Influencer', 'Platform', 'Post Date', 'Views', 'Likes', 'Comments', 'Shares', 'Saves', ''].map(h => (
                <th key={h} style={{ padding: '9px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!camp.deliverables?.length && <tr><td colSpan={9} style={{ padding: 28, textAlign: 'center', color: '#aaa' }}>No deliverables recorded yet. Add one per published post.</td></tr>}
            {camp.deliverables?.map(d => (
              <tr key={d.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{d.influencer_name}</td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{d.platform}</td>
                <td style={{ padding: '10px 14px' }}>
                  <input type="date" defaultValue={d.post_date ? d.post_date.slice(0, 10) : ''}
                    onBlur={e => e.target.value !== (d.post_date ? d.post_date.slice(0, 10) : '') && updateDeliv(d, { post_date: e.target.value || null })}
                    style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit' }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <input type="number" defaultValue={d.views ?? ''} placeholder="—"
                    onBlur={e => updateDeliv(d, { views: e.target.value === '' ? null : parseInt(e.target.value) })}
                    style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 80 }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  {d.likes_status === 'hidden' ? (
                    <span style={{ color: '#aaa', fontSize: 12 }}>Hidden</span>
                  ) : (
                    <input type="number" defaultValue={d.likes ?? ''} placeholder="—"
                      onBlur={e => updateDeliv(d, { likes: e.target.value === '' ? null : parseInt(e.target.value) })}
                      style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 70 }} />
                  )}
                  <label style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, color: '#aaa', marginTop: 3, cursor: 'pointer' }}>
                    <input type="checkbox" checked={d.likes_status === 'hidden'} onChange={e => updateDeliv(d, { likes_status: e.target.checked ? 'hidden' : null, likes: e.target.checked ? null : d.likes })} />
                    Hidden
                  </label>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <input type="number" defaultValue={d.comments ?? ''} placeholder="—"
                    onBlur={e => updateDeliv(d, { comments: e.target.value === '' ? null : parseInt(e.target.value) })}
                    style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 70 }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  {d.shares_status ? (
                    <span style={{ color: '#aaa', fontSize: 12 }}>{d.shares_status === 'hidden' ? 'Hidden' : 'NA'}</span>
                  ) : (
                    <input type="number" defaultValue={d.shares ?? ''} placeholder="—"
                      onBlur={e => updateDeliv(d, { shares: e.target.value === '' ? null : parseInt(e.target.value) })}
                      style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 70 }} />
                  )}
                  <select value={d.shares_status || ''} onChange={e => updateDeliv(d, { shares_status: e.target.value || null, shares: e.target.value ? null : d.shares })}
                    style={{ fontSize: 10, padding: '1px 2px', borderRadius: 4, border: '1px solid #e5e7eb', fontFamily: 'inherit', background: '#fff', marginTop: 3, color: '#aaa' }}>
                    <option value="">Normal</option>
                    <option value="hidden">Hidden</option>
                    <option value="na">NA</option>
                  </select>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  {d.saves_status ? (
                    <span style={{ color: '#aaa', fontSize: 12 }}>{d.saves_status === 'hidden' ? 'Hidden' : 'NA'}</span>
                  ) : (
                    <input type="number" defaultValue={d.saves ?? ''} placeholder="—"
                      onBlur={e => updateDeliv(d, { saves: e.target.value === '' ? null : parseInt(e.target.value) })}
                      style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 70 }} />
                  )}
                  <select value={d.saves_status || ''} onChange={e => updateDeliv(d, { saves_status: e.target.value || null, saves: e.target.value ? null : d.saves })}
                    style={{ fontSize: 10, padding: '1px 2px', borderRadius: 4, border: '1px solid #e5e7eb', fontFamily: 'inherit', background: '#fff', marginTop: 3, color: '#aaa' }}>
                    <option value="">Normal</option>
                    <option value="hidden">Hidden</option>
                    <option value="na">NA</option>
                  </select>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <button onClick={() => deleteDelivMut.mutate(d.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626' }}><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      {/* Payment terms */}
      <Card style={{ padding: 0, marginBottom: 18 }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e8e8e6', fontWeight: 600, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          Payment Terms
          <Btn onClick={() => setShowAddTerm(true)}><Plus size={14} /> Add Term</Btn>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Package', 'Term', '%', 'Due Date', 'Amount', 'GST', 'Due Amount', 'Status', 'Invoice', ''].map(h => (
                <th key={h} style={{ padding: '9px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!camp.payment_terms?.length && <tr><td colSpan={10} style={{ padding: 28, textAlign: 'center', color: '#aaa' }}>No payment terms yet.</td></tr>}
            {camp.payment_terms?.map(t => (
              <tr key={t.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                <td style={{ padding: '10px 14px' }}>{t.package_name || '—'}</td>
                <td style={{ padding: '10px 14px' }}>{t.term_label || '—'}</td>
                <td style={{ padding: '10px 14px' }}>{t.percentage ? `${t.percentage}%` : '—'}</td>
                <td style={{ padding: '10px 14px', color: '#888' }}>{t.due_date ? new Date(t.due_date).toLocaleDateString('en-IN') : '—'}</td>
                <td style={{ padding: '10px 14px' }}>{fmtINR(t.amount)}</td>
                <td style={{ padding: '10px 14px' }}>{fmtINR(t.gst)}</td>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{fmtINR(t.due_amount)}</td>
                <td style={{ padding: '10px 14px' }}>
                  <select value={t.status} onChange={e => updateTermMut.mutate({ termId: t.id, data: { ...t, status: e.target.value } })}
                    style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff' }}>
                    <option value="pending">Pending</option>
                    <option value="received">Received</option>
                  </select>
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <input type="file" accept="application/pdf" style={{ display: 'none' }}
                    ref={el => termFileRefs.current[t.id] = el}
                    onChange={e => {
                      const file = e.target.files[0];
                      if (!file) return;
                      if (file.type !== 'application/pdf') { toast.error('Only PDF files accepted'); return; }
                      termInvoiceMut.mutate({ termId: t.id, file });
                    }} />
                  {t.invoice_filename ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FileText size={13} color="#4f46e5" />
                      <a href={`${campApi.termInvoiceUrl(id, t.id)}?token=${localStorage.getItem('token')}`}
                        target="_blank" rel="noreferrer"
                        style={{ fontSize: 12, color: '#4f46e5', textDecoration: 'none', maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        title={t.invoice_filename}>{t.invoice_filename}</a>
                      <button onClick={() => termFileRefs.current[t.id]?.click()} title="Replace"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa', fontSize: 10, padding: 0 }}>↑</button>
                    </div>
                  ) : (
                    <button onClick={() => termFileRefs.current[t.id]?.click()}
                      style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#888', background: 'none', border: '1px dashed #d1d5db', borderRadius: 5, padding: '3px 8px', cursor: 'pointer', fontFamily: 'inherit' }}>
                      <Upload size={11} /> Upload
                    </button>
                  )}
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <button onClick={() => deleteTermMut.mutate(t.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626' }}><Trash2 size={14} /></button>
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
                      <span style={{ color: '#888', fontSize: 11, marginLeft: 8 }}>{inf.platform} · {inf.domain}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <Input label="Agreed Rate (₹)" type="number" value={addForm.agreed_rate} onChange={v => setAddForm(p => ({ ...p, agreed_rate: v }))} />
            <Select label="Content Type" value={addForm.content_type} onChange={v => setAddForm(p => ({ ...p, content_type: v }))} options={['reel','post','story','video','short','mixed']} />
            <Input label="Deliverable Count" type="number" value={addForm.deliverable_count} onChange={v => setAddForm(p => ({ ...p, deliverable_count: v }))} />
            <Input label="Genre / Content Theme" value={addForm.genre} onChange={v => setAddForm(p => ({ ...p, genre: v }))} placeholder="Awareness, exam promo, etc." />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setShowAddInf(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => addInfMut.mutate(addForm)} disabled={!addForm.influencer_id || addInfMut.isPending}>
              {addInfMut.isPending ? 'Adding…' : 'Add to Campaign'}
            </Btn>
          </div>
        </Modal>
      )}

      {showAddTerm && (
        <Modal title="Add Payment Term" onClose={() => setShowAddTerm(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input label="Package Name" value={termForm.package_name} onChange={v => setTermForm(p => ({ ...p, package_name: v }))} />
            <Input label="Term Label" value={termForm.term_label} onChange={v => setTermForm(p => ({ ...p, term_label: v }))} placeholder="Advance, Balance…" />
            <Input label="%" type="number" value={termForm.percentage} onChange={v => setTermForm(p => ({ ...p, percentage: v }))} />
            <Input label="Due Date" type="date" value={termForm.due_date} onChange={v => setTermForm(p => ({ ...p, due_date: v }))} />
            <Input label="Amount (₹)" type="number" value={termForm.amount} onChange={v => setTermForm(p => ({ ...p, amount: v }))} />
            <Input label="GST (₹)" type="number" value={termForm.gst} onChange={v => setTermForm(p => ({ ...p, gst: v }))} />
            <Input label="Due Amount (₹)" type="number" value={termForm.due_amount} onChange={v => setTermForm(p => ({ ...p, due_amount: v }))} />
            <Select label="Status" value={termForm.status} onChange={v => setTermForm(p => ({ ...p, status: v }))} options={[{ value: 'pending', label: 'Pending' }, { value: 'received', label: 'Received' }]} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setShowAddTerm(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => addTermMut.mutate(termForm)} disabled={addTermMut.isPending}>
              {addTermMut.isPending ? 'Adding…' : 'Add Term'}
            </Btn>
          </div>
        </Modal>
      )}

      {showAddDeliv && (
        <Modal title="Add Deliverable" onClose={() => { setShowAddDeliv(false); setDelivForm(EMPTY_DELIV_FORM); }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select label="Influencer" value={delivForm.campaign_influencer_id} onChange={v => setDelivForm(p => ({ ...p, campaign_influencer_id: v }))}
              options={(camp.influencers || []).map(ci => ({ value: ci.id, label: ci.name }))} />
            <Select label="Platform" value={delivForm.platform} onChange={v => setDelivForm(p => ({ ...p, platform: v }))} options={['Instagram', 'YT', 'LinkedIn']} />
            <Select label="Content Type" value={delivForm.content_type} onChange={v => setDelivForm(p => ({ ...p, content_type: v }))} options={['reel', 'short', 'post', 'story', 'video']} />
            <Input label="Post Date" type="date" value={delivForm.post_date} onChange={v => setDelivForm(p => ({ ...p, post_date: v }))} />
            <Input label="Live URL" value={delivForm.live_url} onChange={v => setDelivForm(p => ({ ...p, live_url: v }))} placeholder="https://…" style={{ gridColumn: '1 / -1' }} />
            <Input label="Views" type="number" value={delivForm.views} onChange={v => setDelivForm(p => ({ ...p, views: v }))} />
            <Input label="Likes" type="number" value={delivForm.likes} onChange={v => setDelivForm(p => ({ ...p, likes: v }))} placeholder="Leave blank if hidden" />
            <Input label="Comments" type="number" value={delivForm.comments} onChange={v => setDelivForm(p => ({ ...p, comments: v }))} />
            <Input label="Shares" type="number" value={delivForm.shares} onChange={v => setDelivForm(p => ({ ...p, shares: v }))} placeholder={delivForm.platform === 'YT' ? 'N/A on YouTube' : ''} disabled={delivForm.platform === 'YT'} />
            <Input label="Saves" type="number" value={delivForm.saves} onChange={v => setDelivForm(p => ({ ...p, saves: v }))} placeholder={delivForm.platform === 'YT' ? 'N/A on YouTube' : ''} disabled={delivForm.platform === 'YT'} />
          </div>
          <div style={{ fontSize: 11, color: '#aaa', marginTop: 10 }}>
            Hidden like counts and platform-specific N/A fields (e.g. YouTube shares/saves) can be marked after saving, from the deliverables table.
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => { setShowAddDeliv(false); setDelivForm(EMPTY_DELIV_FORM); }}>Cancel</Btn>
            <Btn variant="primary" disabled={!delivForm.campaign_influencer_id || addDelivMut.isPending} onClick={() => {
              const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
              const isYT = delivForm.platform === 'YT';
              addDelivMut.mutate({
                ciId: delivForm.campaign_influencer_id,
                data: {
                  platform: delivForm.platform, content_type: delivForm.content_type, live_url: delivForm.live_url || null,
                  post_date: delivForm.post_date || null, views: intOrNull(delivForm.views), likes: intOrNull(delivForm.likes),
                  comments: intOrNull(delivForm.comments),
                  // shares_status/saves_status intentionally omitted for YT so the backend
                  // applies its N/A default instead of a caller-sent null overriding it.
                  shares: isYT ? null : intOrNull(delivForm.shares), saves: isYT ? null : intOrNull(delivForm.saves),
                },
              });
            }}>
              {addDelivMut.isPending ? 'Adding…' : 'Add Deliverable'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
