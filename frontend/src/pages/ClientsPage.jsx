// ClientsPage.jsx
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { clients as clientApi } from '../lib/api';
import { PageHeader, Card, Badge, Btn, Input, Modal, fmtINR } from '../components/ui';
import { Plus, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';

const EMPTY = { name: '', industry: '', contact_name: '', contact_email: '', contact_phone: '', notes: '' };

export function ClientsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const { data: clients = [], isLoading } = useQuery({ queryKey: ['clients'], queryFn: clientApi.list });

  const createMut = useMutation({
    mutationFn: clientApi.create,
    onSuccess: () => { qc.invalidateQueries(['clients']); setShowForm(false); setForm(EMPTY); toast.success('Client added'); },
    onError: e => toast.error(e),
  });

  const f = k => v => setForm(p => ({ ...p, [k]: v }));

  return (
    <div>
      <PageHeader title="Clients" subtitle={`${clients.length} clients`}
        action={<Btn variant="primary" onClick={() => setShowForm(true)}><Plus size={14} /> Add Client</Btn>} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
        {isLoading && <div style={{ color: '#aaa' }}>Loading…</div>}
        {clients.map(c => (
          <Card key={c.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/clients/${c.id}`)}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: 8, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Building2 size={18} color="#4f46e5" />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{c.name}</div>
                <div style={{ fontSize: 12, color: '#888' }}>{c.industry || 'No industry'}</div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12, color: '#666' }}>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Contact</div>{c.contact_name || '—'}</div>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Campaigns</div>{c.campaign_count}</div>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Total Spend</div><span style={{ fontWeight: 500, color: '#1a1a1a' }}>{fmtINR(c.total_spend)}</span></div>
              <div><div style={{ color: '#aaa', marginBottom: 2 }}>Email</div>{c.contact_email || '—'}</div>
            </div>
          </Card>
        ))}
        {!isLoading && !clients.length && (
          <div style={{ color: '#aaa', padding: 32, textAlign: 'center', background: '#fff', borderRadius: 10, border: '1px solid #e8e8e6', gridColumn: '1/-1' }}>
            No clients yet. Add your first client.
          </div>
        )}
      </div>

      {showForm && (
        <Modal title="Add Client" onClose={() => setShowForm(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Input label="Company Name *" value={form.name} onChange={f('name')} placeholder="Fabindia" />
            <Input label="Industry" value={form.industry} onChange={f('industry')} placeholder="Apparel, FMCG, Tech…" />
            <Input label="Contact Person" value={form.contact_name} onChange={f('contact_name')} />
            <Input label="Contact Email" value={form.contact_email} onChange={f('contact_email')} type="email" />
            <Input label="Contact Phone" value={form.contact_phone} onChange={f('contact_phone')} />
            <div>
              <label style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>Notes</label>
              <textarea value={form.notes} onChange={e => f('notes')(e.target.value)} rows={2}
                style={{ width: '100%', fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setShowForm(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => createMut.mutate(form)} disabled={!form.name || createMut.isPending}>
              {createMut.isPending ? 'Saving…' : 'Add Client'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default ClientsPage;
