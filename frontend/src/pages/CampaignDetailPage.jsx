// CampaignDetailPage.jsx
import { useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { campaigns as campApi, influencers as infApi } from '../lib/api';
import { Card, Btn, Input, Select, Modal, statusColor, fmtINR, fmtNum } from '../components/ui';
import { ArrowLeft, Plus, ExternalLink, Trash2, Upload, FileText, ChevronDown, Archive } from 'lucide-react';
import CampaignImport from '../components/CampaignImport';
import InvoiceDownloadButton from '../components/InvoiceDownloadButton';
import toast from 'react-hot-toast';
import { profileUrl } from '../lib/profileUrl.mjs';

const CI_STATUSES = ['outreach', 'script_pending', 'script_approved', 'content_live', 'paid'];
const EMPTY_ASSIGNMENT = { agreed_rate: '', content_type: 'reel', deliverable_count: 1, genre: '' };
const CI_STATUS_LABELS = { outreach: 'Outreach', script_pending: 'Script Pending', script_approved: 'Script Approved', content_live: 'Live', paid: 'Paid' };

export default function CampaignDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteName, setDeleteName] = useState('');
  const deletionPreview = useQuery({
    queryKey: ['campaign-deletion-preview', id], queryFn: () => campApi.deletionPreview(id),
    enabled: deleteOpen, retry: false, staleTime: 0, gcTime: 0,
  });
  const refreshCampaigns = () => {
    qc.invalidateQueries({ queryKey: ['campaign', id] });
    qc.invalidateQueries({ queryKey: ['campaigns'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const statusMut = useMutation({
    mutationFn: ({ status, expectedStatus }) => campApi.setStatus(id, status, expectedStatus),
    onSuccess: result => {
      qc.setQueryData(['campaign', id], previous => ({ ...previous, status: result.status }));
      refreshCampaigns(); toast.success(result.status === 'archived' ? 'Campaign archived' : 'Campaign status updated');
    },
    onError: error => { refreshCampaigns(); toast.error(error); },
  });
  const deleteCampaignMut = useMutation({
    mutationFn: ({ name, impact }) => campApi.delete(id, name, impact),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ['campaign', id], exact: true });
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success('Campaign deleted'); navigate('/campaigns');
    },
    onError: error => { toast.error(error); refreshCampaigns(); deletionPreview.refetch(); setDeleteName(''); },
  });
  const [expanded, setExpanded] = useState(false);
  const [showAddInf, setShowAddInf] = useState(false);
  const [infSearch, setInfSearch] = useState('');
  const [selectedCreator, setSelectedCreator] = useState(null);
  const [addForm, setAddForm] = useState(EMPTY_ASSIGNMENT);
  const [showAddTerm, setShowAddTerm] = useState(false);
  const [termForm, setTermForm] = useState({ package_name: '', term_label: '', percentage: '', due_date: '', amount: '', gst: '', due_amount: '', status: 'pending' });
  const termFileRefs = useRef({});
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState('');
  const textMut = useMutation({
    mutationFn: text => campApi.addBriefText(id, text),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['campaign', id] });
      setDraft('');
      setWriting(false);
      toast.success('Brief text added');
    },
    onError: e => toast.error(e),
  });
  const [removing, setRemoving] = useState(null);
  const removeMut = useMutation({
    mutationFn: target => campApi.deleteBrief(id, target),
    onSuccess: () => {
      setRemoving(null);
      qc.invalidateQueries({ queryKey: ['campaign', id] });
      toast.success('Brief deleted');
    },
    onError: e => toast.error(e),
  });
  const briefFileRef = useRef(null);
  const [importReport, setImportReport] = useState(null);

  const { data: camp, isLoading } = useQuery({ queryKey: ['campaign', id], queryFn: () => campApi.get(id) });
  const { data: infResults } = useQuery({ queryKey: ['influencers-search', infSearch], queryFn: () => infApi.list({ search: infSearch, limit: 20 }), enabled: showAddInf && !selectedCreator && infSearch.trim().length > 1 });

  const resetAddInfluencer = () => { setShowAddInf(false); setSelectedCreator(null); setAddForm(EMPTY_ASSIGNMENT); setInfSearch(''); };
  const addInfMut = useMutation({
    mutationFn: (data) => campApi.addInfluencer(id, data),
    onSuccess: result => { refreshCampaigns(); resetAddInfluencer();
      toast.success(result.already_assigned ? 'Already assigned; payment history unchanged' : result.payment_created ? 'Influencer added; one pending payment recorded' : 'Influencer added; no payment obligation recorded'); },
    onError: e => toast.error(e),
  });

  const dismissAddInfluencer = () => { if (!addInfMut.isPending) resetAddInfluencer(); };
  const changeCreatorSearch = value => {
    if (selectedCreator) setAddForm(EMPTY_ASSIGNMENT);
    setSelectedCreator(null);
    setInfSearch(value);
  };

  const updateCIMut = useMutation({
    mutationFn: ({ ciId, data }) => campApi.updateInfluencer(id, ciId, data),
    onSuccess: () => { refreshCampaigns(); toast.success('Updated'); },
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

  const briefMut = useMutation({
    mutationFn: files => campApi.uploadBriefs(id, files),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['campaign', id] }); toast.success('Briefs added'); },
    onError: e => toast.error(e),
  });
  function completeImport(result) {
    refreshCampaigns();
    qc.invalidateQueries({ queryKey: ['influencers'] });
    setImportReport(result);
    if (result.skipped) toast('Review skipped rows below');
    else toast.success('Import complete');
  }

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;
  if (!camp) return <div style={{ color: '#888', padding: 40 }}>Campaign not found.</div>;

  const briefs = [...(camp.briefs || []), ...(camp.brief_filename ? [{ id: null, filename: camp.brief_filename }] : [])];
  const texts = [...(camp.brief_texts || []), ...(camp.brief ? [{ id: 'legacy', text: camp.brief }] : [])];
  const preview = deletionPreview.data;
  const canDelete = Boolean(preview?.canDelete && !deletionPreview.isFetching && !deletionPreview.isError);
  const lifecycleBusy = statusMut.isPending || deleteCampaignMut.isPending;
  const statuses = ['planning', 'active', 'completed', 'paused', 'cancelled', 'archived'];
  const deleteButton = (kind, item, label) => (
    <button type="button" aria-label={'Delete ' + kind + ' brief: ' + label.slice(0,60)} title="Delete brief"
      style={{ color: '#b42318', border: 0, background: 'none', padding: 8, cursor: 'pointer', flexShrink: 0 }}
      onClick={() => setRemoving({ kind, item, label, expected: item === 'legacy' ? label : undefined })}>
      <Trash2 size={16} />
    </button>
  );
  const updateCI = (ci, patch) => updateCIMut.mutate({ ciId: ci.id, data: patch });

  return (
    <div>
      <button onClick={() => navigate('/campaigns')} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#888', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 20, fontFamily: 'inherit' }}>
        <ArrowLeft size={14} /> Back to Campaigns
      </button>

      <header className="campaign-heading">
        <div className="campaign-heading-copy">
          <div className="campaign-title-row">
            <h1>{camp.name}</h1>
            <label className={`campaign-status ui-badge-${statusColor(camp.status)}`}>
              <span className="campaign-status-dot" aria-hidden="true" />
              <select aria-label="Campaign status" value={camp.status ?? ''} disabled={lifecycleBusy}
                onChange={e => statusMut.mutate({ status: e.target.value, expectedStatus: camp.status })}>
                {!statuses.includes(camp.status) && <option value={camp.status ?? ''} disabled>{camp.status || 'Unknown status'}</option>}
                {statuses.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
              </select>
              <ChevronDown size={13} aria-hidden="true" />
            </label>
          </div>
          <div className="campaign-subtitle">{[camp.client_name, camp.platform, camp.content_type].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="campaign-heading-actions">
          <Btn size="sm" variant="primary" disabled={camp.status === 'archived'} onClick={() => setShowAddInf(true)}><Plus size={13} /> Add Influencer</Btn>
          <button type="button" className="campaign-delete-action" aria-label="Delete campaign" disabled={lifecycleBusy}
            onClick={() => { setDeleteName(''); setDeleteOpen(true); }}><Trash2 size={14} /> Delete</button>
        </div>
      </header>
      {camp.status === 'archived' && <p className="campaign-archive-note"><Archive size={15} aria-hidden="true" /> This campaign is archived. Choose another status to restore it to the main list.</p>}

      {deleteOpen && <Modal title="Permanently delete campaign?" onClose={() => !lifecycleBusy && setDeleteOpen(false)}>
        {deletionPreview.isFetching ? <p role="status">Checking your access and campaign records…</p> :
          deletionPreview.isError ? <p role="alert">{String(deletionPreview.error)}</p> :
          preview ? <>
            <p>This permanently deletes <strong>{preview.name}</strong> and its campaign-specific content. Master influencer profiles are not deleted.</p>
            <ul className="campaign-delete-reasons">
              <li>{preview.impact.assignments} assigned influencer(s) will be unlinked</li>
              <li>{preview.impact.files} brief file(s) and {preview.impact.texts} saved brief text(s) will be deleted</li>
              {!!preview.impact.placeholders && <li>{preview.impact.placeholders} empty zero-value pending payment placeholder(s) will be deleted</li>}
            </ul>
            {!preview.canDelete ? <>
              <p role="alert"><strong>Deletion blocked to preserve financial history:</strong></p>
              <ul className="campaign-delete-reasons">{preview.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul>
              <p>These records have not been changed.</p>
            </> : <>
              <p>This cannot be undone. Type the exact name below to confirm.</p>
              <Input label="Type campaign name to confirm" value={deleteName} onChange={setDeleteName} />
            </>}
          </> : <p role="status">Checking campaign records…</p>}
        <div className="campaign-dialog-actions">
          <Btn size="sm" disabled={lifecycleBusy} onClick={() => setDeleteOpen(false)}>{canDelete ? 'Cancel' : 'Close'}</Btn>
          {canDelete && <Btn size="sm" variant="danger" disabled={deleteName !== preview.name || lifecycleBusy}
            onClick={() => deleteCampaignMut.mutate({ name: deleteName, impact: preview.impact })}>{deleteCampaignMut.isPending ? 'Deleting…' : 'Permanently delete'}</Btn>}
        </div>
      </Modal>}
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

      <Card style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong style={{ fontSize: 15, fontWeight: 600 }}>Campaign briefs</strong>
            <span style={{ background: '#eef2ff', color: '#4338ca', borderRadius: 14, padding: '3px 9px', fontSize: 12 }}>{briefs.length} {briefs.length === 1 ? 'file' : 'files'}</span>
          </div>
          <input ref={briefFileRef} type="file" multiple hidden onChange={e => {
            const files = Array.from(e.target.files);
            e.target.value = '';
            if (!files.length) return;
            if (files.length > 5 || files.some(f => !f.size || f.size > 10485760)) return toast.error('Choose up to 5 non-empty files, 10 MB each.');
            briefMut.mutate(files);
          }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn onClick={() => setWriting(true)}><Plus size={14} /> Add text</Btn>
          <Btn variant="primary" disabled={briefMut.isPending} onClick={() => briefFileRef.current?.click()}><Upload size={13} /> {briefMut.isPending ? 'Uploading…' : 'Add files'}</Btn>
          </div>
          {writing && <Modal title="Add brief text" onClose={() => !textMut.isPending && setWriting(false)}>
            <textarea autoFocus aria-label="Brief text" rows={7} maxLength={50000} value={draft} disabled={textMut.isPending} onChange={e => setDraft(e.target.value)}
              placeholder="Paste instructions or links here"
              style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 8, border: '1px solid #d1d5db', font: 'inherit', fontSize: 14, lineHeight: 1.6, resize: 'vertical' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <Btn disabled={textMut.isPending} onClick={() => { setWriting(false); setDraft(''); }}>Cancel</Btn>
              <Btn variant="primary" disabled={!draft.trim() || textMut.isPending} onClick={() => textMut.mutate(draft.trim())}>{textMut.isPending ? 'Saving…' : 'Save text'}</Btn>
            </div>
          </Modal>}
        </div>
        <p style={{ fontSize: 12, color: '#666' }}>Up to 5 files per upload · 10 MB each · Existing files stay saved</p>
        {removing && <Modal title="Delete brief?" onClose={() => !removeMut.isPending && setRemoving(null)}>
          <p>{removing.item === 'legacy' && removing.kind === 'text' ? 'This older brief is saved as one block. All text and links shown below will be removed together.' : 'Only the selected brief will be permanently removed.'}</p>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 220, overflow: 'auto', padding: 12, background: '#f8fafc' }}>{removing.label}</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
            <Btn disabled={removeMut.isPending} onClick={() => setRemoving(null)}>Cancel</Btn>
            <Btn style={{ color: 'white', background: '#b42318' }} disabled={removeMut.isPending} onClick={() => removeMut.mutate(removing)}>Delete brief</Btn>
          </div>
        </Modal>}
        <div style={{ maxHeight: 260, overflowY: 'auto' }}>
        {texts.map(entry => <div key={entry.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', borderTop: '1px solid #eee', paddingTop: 10 }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 13, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', lineHeight: 1.6, maxHeight: 220, overflowY: 'auto', marginBottom: 12 }}>
          {entry.text.split(/(https?:\/\/[^\s]+)/gi).map((part, i) => i % 2 ?
            <a key={i} href={part} style={{ color: '#4338ca', textUnderlineOffset: 3, fontWeight: 500 }} target="_blank" rel="noreferrer">{/^https:\/\/docs\.google\.com\/spreadsheets\//i.test(part) ? 'Open Google Sheet ↗' : part}</a> : part)}
          </div>
          {deleteButton('text', entry.id, entry.text)}
        </div>)}
        </div>
        <div style={{ maxHeight: 320, overflowY: 'auto', paddingRight: 6, scrollbarGutter: 'stable' }} key={expanded ? 'all' : 'recent'}>
        {(expanded ? briefs : briefs.slice(0, 3)).map(file => (
          <div key={file.id || 'legacy'} style={{ borderTop: '1px solid #eee', padding: '12px 0', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
            <span style={{ display: 'flex', gap: 8, flex: '1 1 180px', minWidth: 0, alignItems: 'center', fontSize: 13 }}>
              <FileText size={16} style={{ color: '#4f46e5', flexShrink: 0 }} />
              <span title={file.filename} style={{ overflowWrap: 'anywhere', lineHeight: 1.5 }}>{file.filename}</span>
            </span>
            <Btn size="sm" onClick={async () => {
              try {
                const blob = await campApi.downloadBrief(id, file.id);
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = file.filename;
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 30000);
              } catch { toast.error('Could not download brief'); }
            }}>Download</Btn>
            {deleteButton('file', file.id || 'legacy', file.filename)}
          </div>
        ))}
        </div>
        {briefs.length > 3 && <Btn onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer' : 'Show all ' + briefs.length + ' files'}</Btn>}
      </Card>

      {/* Influencer tracking table */}
      <Card style={{ padding: 0, marginBottom: 18 }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e8e8e6', fontWeight: 600, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          Influencers ({camp.influencers?.length || 0})
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <a href="/campaign-influencers.csv" download style={{ color: '#4338ca', fontSize: 12 }}>Download template</a>
            <CampaignImport key={id} id={id} onComplete={completeImport} />
          </div>
        </div>
        {importReport && <div role="status" style={{ padding: 12, background: '#f8fafc', fontSize: 13, maxHeight: 160, overflowY: 'auto' }}>
          {importReport.added} added · {importReport.updated || 0} updated · {importReport.skipped || 0} skipped
          {importReport.errors?.map(item => <div key={item.row}>Row {item.row} — {item.message}</div>)}
        </div>}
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
              <tr key={JSON.stringify([ci.id, ci.genre, ci.utm_link, ci.live_date, ci.comments])} style={{ borderBottom: '1px solid #f3f3f1' }}>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{ci.name}</td>
                <td style={{ padding: '10px 14px' }}>
                  {profileUrl(ci.platform_link, ci.platform) ? <a href={profileUrl(ci.platform_link, ci.platform)} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#4f46e5' }}>Profile</a> : <span style={{ color: '#ccc' }}>—</span>}
                </td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{ci.platform || '—'}</td>
                <td style={{ padding: '10px 14px', color: '#666', fontSize: 12 }}>{ci.content_type || '—'} ×{ci.deliverable_count}</td>
                <td style={{ padding: '10px 14px' }}>
                  <input defaultValue={ci.genre || ''} onBlur={e => e.target.value !== (ci.genre || '') && updateCI(ci, { genre: e.target.value })}
                    placeholder="Awareness…" style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', width: 100 }} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <select aria-label={`Assignment status for ${ci.name}`} value={ci.assignment_status ?? ''} onChange={e => updateCI(ci, { status: e.target.value })}
                    style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff' }}>
                    {!CI_STATUSES.includes(ci.assignment_status) && <option value={ci.assignment_status ?? ''} disabled>{ci.assignment_status || 'Unknown status'}</option>}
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
                      <InvoiceDownloadButton filename={t.invoice_filename} load={() => campApi.downloadTermInvoice(id, t.id)} maxWidth={110} />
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
        <Modal title="Add Influencer to Campaign" onClose={dismissAddInfluencer}>
          <fieldset disabled={addInfMut.isPending} style={{ display: 'flex', flexDirection: 'column', gap: 12, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div>
              <label htmlFor="campaign-creator-search" style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>Search Influencer</label>
              <input id="campaign-creator-search" value={infSearch} onChange={e => changeCreatorSearch(e.target.value)} placeholder="Type name or domain…"
                style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              {selectedCreator ? (
                <div role="status" style={{ border: '1px solid #c7d2fe', borderRadius: 7, marginTop: 6, padding: '8px 12px', background: '#eef2ff', fontSize: 13, overflowWrap: 'anywhere' }}>
                  <div style={{ fontWeight: 600 }}>Selected: {selectedCreator.name}</div>
                  <div style={{ fontSize: 12 }}>{[selectedCreator.platform, selectedCreator.domain].filter(Boolean).join(' · ') || 'Platform not recorded'}</div>
                  <div style={{ fontSize: 12 }}>{selectedCreator.platform_link || 'No profile link recorded'}</div>
                  <div style={{ color: '#687992', fontSize: 11, marginTop: 4 }}>Edit search to choose someone else; the assignment draft will reset.</div>
                </div>
              ) : infSearch.trim().length > 1 && infResults?.data?.length > 0 && (
                <div style={{ border: '1px solid #e8e8e6', borderRadius: 7, marginTop: 4, maxHeight: 180, overflow: 'auto' }}>
                  {infResults.data.map(inf => (
                    <button type="button" key={inf.id} onClick={() => { setSelectedCreator(inf); setInfSearch(inf.name); }}
                      style={{ display: 'block', textAlign: 'left', width: '100%', padding: '8px 12px', cursor: 'pointer', fontSize: 13, border: 0, borderBottom: '1px solid #f3f3f1', background: '#fff', overflowWrap: 'anywhere' }}>
                      <span style={{ fontWeight: 500 }}>{inf.name}</span>
                      <span style={{ color: '#687992', fontSize: 11, marginLeft: 8 }}>{[inf.platform, inf.domain].filter(Boolean).join(' · ')}</span>
                      <span style={{ display: 'block', color: '#687992', fontSize: 11, marginTop: 2 }}>{inf.platform_link || 'No profile link recorded'}</span>
                    </button>
                  ))}
                  {infResults.total > infResults.data.length && <p style={{ fontSize: 11, margin: 8, color: '#687992' }}>Refine your search to see a more specific match.</p>}
                </div>
              )}
            </div>
            <Input label="Agreed total fee (₹)" type="number" value={addForm.agreed_rate} onChange={v => setAddForm(p => ({ ...p, agreed_rate: v }))} />
            <p style={{ margin: '-5px 0 0', fontSize: 12, color: '#687992' }}>Total for all deliverables, not per deliverable. A positive total creates one pending payment; leave blank or enter zero if no payment obligation is agreed yet.</p>
            <Select label="Content Type" value={addForm.content_type} onChange={v => setAddForm(p => ({ ...p, content_type: v }))} options={['reel','post','story','video','short','mixed']} />
            <Input label="Deliverable Count" type="number" value={addForm.deliverable_count} onChange={v => setAddForm(p => ({ ...p, deliverable_count: v }))} />
            <Input label="Genre / Content Theme" value={addForm.genre} onChange={v => setAddForm(p => ({ ...p, genre: v }))} placeholder="Awareness, exam promo, etc." />
          </fieldset>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={dismissAddInfluencer} disabled={addInfMut.isPending}>Cancel</Btn>
            <Btn variant="primary" onClick={() => { if (selectedCreator && !addInfMut.isPending) addInfMut.mutate({ ...addForm, influencer_id: selectedCreator.id, payment_amount_basis: 'assignment_total' }); }} disabled={!selectedCreator || addInfMut.isPending}>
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
    </div>
  );
}
