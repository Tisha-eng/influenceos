import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { clients as clientApi } from '../lib/api';
import { Card, Badge, Btn, Input, statusColor, fmtINR } from '../components/ui';
import { ArrowLeft, Edit2, Save, X, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';

export default function ClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);

  const { data: client, isLoading } = useQuery({ queryKey: ['client', id], queryFn: () => clientApi.get(id) });

  const updateMut = useMutation({
    mutationFn: (data) => clientApi.update(id, data),
    onSuccess: (updated) => { qc.setQueryData(['client', id], prev => ({ ...prev, ...updated })); setEditing(false); toast.success('Saved'); },
    onError: (e) => toast.error(e),
  });

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading…</div>;
  if (!client) return <div style={{ color: '#888', padding: 40 }}>Not found.</div>;

  const startEdit = () => { setForm({ ...client }); setEditing(true); };
  const f = (k) => (v) => setForm(prev => ({ ...prev, [k]: v }));

  const Row = ({ label, value, field, type = 'text' }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f3f3f1' }}>
      <span style={{ fontSize: 11, fontWeight: 500, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em', minWidth: 140 }}>{label}</span>
      {editing && field ? (
        <input type={type} value={form[field] ?? ''} onChange={e => f(field)(e.target.value)}
          style={{ fontSize: 13, padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: 6, fontFamily: 'inherit', textAlign: 'right', width: 220 }} />
      ) : <span style={{ fontSize: 13, color: '#1a1a1a' }}>{value || <span style={{ color: '#ccc' }}>—</span>}</span>}
    </div>
  );

  return (
    <div>
      <button onClick={() => navigate('/clients')} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#888', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 20, fontFamily: 'inherit' }}>
        <ArrowLeft size={14} /> Back to Clients
      </button>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 52, height: 52, borderRadius: 12, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Building2 size={24} color="#4f46e5" />
          </div>
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>{client.name}</h1>
            <div style={{ fontSize: 13, color: '#888', marginTop: 2 }}>{client.industry || 'No industry'}</div>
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
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Details</div>
          <Row label="Company Name" value={client.name} field="name" />
          <Row label="Industry" value={client.industry} field="industry" />
        </Card>

        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Contact</div>
          <Row label="Contact Person" value={client.contact_name} field="contact_name" />
          <Row label="Email" value={client.contact_email} field="contact_email" type="email" />
          <Row label="Phone" value={client.contact_phone} field="contact_phone" />
        </Card>

        <Card style={{ gridColumn: '1/-1' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Campaigns</div>
          {!client.campaigns?.length && <div style={{ fontSize: 13, color: '#aaa' }}>No campaigns yet.</div>}
          {client.campaigns?.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e8e8e6' }}>
                  {['Campaign', 'Status', 'Budget', 'Spent', 'Platform'].map(h => (
                    <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {client.campaigns.map(c => (
                  <tr key={c.id} onClick={() => navigate(`/campaigns/${c.id}`)}
                    style={{ borderBottom: '1px solid #f3f3f1', cursor: 'pointer' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fafaf9'}
                    onMouseLeave={e => e.currentTarget.style.background = ''}>
                    <td style={{ padding: '8px 10px', fontWeight: 500 }}>{c.name}</td>
                    <td style={{ padding: '8px 10px' }}><Badge label={c.status} color={statusColor(c.status)} /></td>
                    <td style={{ padding: '8px 10px' }}>{fmtINR(c.budget)}</td>
                    <td style={{ padding: '8px 10px' }}>{fmtINR(c.spent)}</td>
                    <td style={{ padding: '8px 10px', color: '#666' }}>{c.platform || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card style={{ gridColumn: '1/-1' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Notes</div>
          {editing ? (
            <textarea value={form.notes ?? ''} onChange={e => f('notes')(e.target.value)} rows={3}
              style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
          ) : <div style={{ fontSize: 13, color: client.notes ? '#1a1a1a' : '#ccc' }}>{client.notes || 'No notes.'}</div>}
        </Card>
      </div>
    </div>
  );
}
