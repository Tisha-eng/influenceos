// PaymentsPage.jsx
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { payments as payApi } from '../lib/api';
import { PageHeader, statusColor, fmtINR } from '../components/ui';
import { Upload, FileText, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';

export function PaymentsPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const fileInputRefs = useRef({});

  const { data: payments = [], isLoading } = useQuery({
    queryKey: ['payments', filter],
    queryFn: () => payApi.list(filter ? { status: filter } : {}),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, data }) => payApi.update(id, data),
    onSuccess: () => { qc.invalidateQueries(['payments']); toast.success('Payment updated'); },
    onError: e => toast.error(e),
  });

  const invoiceMut = useMutation({
    mutationFn: ({ id, file }) => payApi.uploadInvoice(id, file),
    onSuccess: () => { qc.invalidateQueries(['payments']); toast.success('Invoice uploaded'); },
    onError: e => toast.error(typeof e === 'string' ? e : 'Upload failed'),
  });

  const markPaid = (p) => {
    updateMut.mutate({ id: p.id, data: { status: 'paid', paid_date: new Date().toISOString().split('T')[0] } });
  };

  const handleInvoiceUpload = (p, file) => {
    if (!file) return;
    if (file.type !== 'application/pdf') { toast.error('Only PDF files accepted'); return; }
    invoiceMut.mutate({ id: p.id, file });
  };

  const totalPending = payments.filter(p => p.status === 'pending').reduce((s, p) => s + parseInt(p.amount || 0), 0);
  const totalOverdue = payments.filter(p => p.status === 'overdue').reduce((s, p) => s + parseInt(p.amount || 0), 0);

  return (
    <div>
      <PageHeader title="Payments" subtitle="Track influencer payments" />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 14, marginBottom: 24 }}>
        {[
          { label: 'Pending', value: fmtINR(totalPending), color: '#d97706' },
          { label: 'Overdue', value: fmtINR(totalOverdue), color: '#dc2626' },
          { label: 'Total Records', value: payments.length, color: '#4f46e5' },
        ].map(s => (
          <div key={s.label} style={{ background: '#fff', border: '1px solid #e8e8e6', borderRadius: 10, padding: '14px 18px' }}>
            <div style={{ fontSize: 11, color: '#888', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>{s.label}</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: s.color }}>{s.value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        {['', 'pending', 'overdue', 'paid', 'processing'].map(s => (
          <button key={s} onClick={() => setFilter(s)}
            style={{ fontSize: 12, padding: '5px 12px', borderRadius: 20, border: '1px solid', cursor: 'pointer', fontFamily: 'inherit',
              borderColor: filter === s ? '#4f46e5' : '#e8e8e6', background: filter === s ? '#eef2ff' : '#fff',
              color: filter === s ? '#4f46e5' : '#666', fontWeight: filter === s ? 500 : 400 }}>
            {s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All'}
          </button>
        ))}
      </div>

      <div style={{ background: '#fff', border: '1px solid #e8e8e6', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#fafaf9' }}>
              {['Influencer', 'Campaign', 'Amount', 'Status', 'Invoice', 'Due Date', 'Paid Date', 'Actions'].map(h => (
                <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 500, color: '#888', borderBottom: '1px solid #e8e8e6', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: '#aaa' }}>Loading…</td></tr>}
            {!isLoading && !payments.length && <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: '#aaa' }}>No payment records.</td></tr>}
            {payments.map(p => (
              <tr key={p.id} style={{ borderBottom: '1px solid #f3f3f1' }}>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{p.influencer_name || '—'}</td>
                <td style={{ padding: '10px 14px', color: '#666' }}>{p.campaign_name || '—'}</td>
                <td style={{ padding: '10px 14px', fontWeight: 500 }}>{fmtINR(p.amount)}</td>
                <td style={{ padding: '10px 14px' }}>
                  <select value={p.status} onChange={e => updateMut.mutate({ id: p.id, data: { status: e.target.value } })}
                    style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff' }}>
                    {['pending','processing','paid','overdue','disputed'].map(s => <option key={s}>{s}</option>)}
                  </select>
                </td>

                {/* Invoice column */}
                <td style={{ padding: '10px 14px' }}>
                  <input
                    type="file"
                    accept="application/pdf"
                    style={{ display: 'none' }}
                    ref={el => fileInputRefs.current[p.id] = el}
                    onChange={e => handleInvoiceUpload(p, e.target.files[0])}
                  />
                  {p.invoice_filename ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FileText size={13} color="#4f46e5" />
                      <a
                        href={`${payApi.invoiceUrl(p.id)}?token=${localStorage.getItem('token')}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: 12, color: '#4f46e5', textDecoration: 'none', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        title={p.invoice_filename}>
                        {p.invoice_filename}
                      </a>
                      <button
                        onClick={() => fileInputRefs.current[p.id]?.click()}
                        title="Replace invoice"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa', fontSize: 10, padding: 0 }}>
                        ↑
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => fileInputRefs.current[p.id]?.click()}
                      style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#888', background: 'none', border: '1px dashed #d1d5db', borderRadius: 5, padding: '3px 8px', cursor: 'pointer', fontFamily: 'inherit' }}>
                      <Upload size={11} /> Upload PDF
                    </button>
                  )}
                </td>

                <td style={{ padding: '10px 14px', color: '#888' }}>{p.due_date ? new Date(p.due_date).toLocaleDateString('en-IN') : '—'}</td>
                <td style={{ padding: '10px 14px', color: '#888' }}>{p.paid_date ? new Date(p.paid_date).toLocaleDateString('en-IN') : '—'}</td>
                <td style={{ padding: '10px 14px' }}>
                  {p.status !== 'paid' && (
                    <button onClick={() => markPaid(p)} style={{ fontSize: 11, color: '#16a34a', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 500 }}>
                      Mark Paid ✓
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default PaymentsPage;
