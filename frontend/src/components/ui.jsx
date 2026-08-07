// Reusable UI primitives

export function Card({ children, style = {}, onClick }) {
  return <div onClick={onClick} style={{ background: '#fff', border: '1px solid #e8e8e6', borderRadius: 10, padding: '16px 18px', ...style }}>{children}</div>;
}

export function Badge({ label, color = 'gray' }) {
  const colors = {
    green: { bg: '#dcfce7', text: '#166534' },
    amber: { bg: '#fef3c7', text: '#92400e' },
    red: { bg: '#fee2e2', text: '#991b1b' },
    blue: { bg: '#dbeafe', text: '#1e40af' },
    purple: { bg: '#ede9fe', text: '#5b21b6' },
    gray: { bg: '#f3f4f6', text: '#374151' },
    indigo: { bg: '#eef2ff', text: '#3730a3' },
  };
  const c = colors[color] || colors.gray;
  return <span style={{ fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 20, background: c.bg, color: c.text, whiteSpace: 'nowrap' }}>{label}</span>;
}

export function Btn({ children, onClick, variant = 'default', size = 'md', style = {}, disabled = false, type = 'button' }) {
  const variants = {
    default: { background: '#fff', color: '#374151', border: '1px solid #d1d5db' },
    primary: { background: '#4f46e5', color: '#fff', border: '1px solid #4f46e5' },
    danger: { background: '#ef4444', color: '#fff', border: '1px solid #ef4444' },
    ghost: { background: 'transparent', color: '#6b7280', border: 'none' },
  };
  const sizes = { sm: { fontSize: 12, padding: '4px 10px' }, md: { fontSize: 13, padding: '6px 14px' }, lg: { fontSize: 14, padding: '9px 18px' } };
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, borderRadius: 7, cursor: disabled ? 'not-allowed' : 'pointer',
      fontFamily: 'inherit', fontWeight: 500, opacity: disabled ? 0.6 : 1, transition: 'all 0.1s',
      ...variants[variant], ...sizes[size], ...style
    }}>{children}</button>
  );
}

export function Input({ label, value, onChange, placeholder, type = 'text', style = {}, disabled = false }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {label && <label style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</label>}
      <input type={type} value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} disabled={disabled}
        style={{ fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', outline: 'none', background: disabled ? '#f3f4f6' : '#fff', color: disabled ? '#aaa' : undefined, ...style }} />
    </div>
  );
}

export function Select({ label, value, onChange, options, placeholder = 'Select...' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {label && <label style={{ fontSize: 11, fontWeight: 500, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</label>}
      <select value={value ?? ''} onChange={e => onChange(e.target.value)}
        style={{ fontSize: 13, padding: '7px 10px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', background: '#fff', outline: 'none' }}>
        <option value="">{placeholder}</option>
        {options.map(o => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
      </select>
    </div>
  );
}

export function Modal({ title, children, onClose }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20 }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 580, maxHeight: '90vh', overflow: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #e8e8e6' }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#888', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: '20px' }}>{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, action }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 600, color: '#1a1a1a', margin: 0 }}>{title}</h1>
        {subtitle && <div style={{ fontSize: 13, color: '#888', marginTop: 3 }}>{subtitle}</div>}
      </div>
      {action}
    </div>
  );
}

export function StatCard({ label, value, sub, color = '#4f46e5', onClick }) {
  return (
    <Card style={{ cursor: onClick ? 'pointer' : 'default' }} onClick={onClick}>
      <div style={{ fontSize: 11, color: '#888', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 600, color, marginBottom: 2 }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: '#888' }}>{sub}</div>}
    </Card>
  );
}

export function statusColor(status) {
  return { active: 'green', planning: 'blue', completed: 'gray', paused: 'amber', cancelled: 'red',
    negotiating: 'amber', inactive: 'gray', blacklisted: 'red',
    paid: 'green', pending: 'amber', overdue: 'red', processing: 'blue',
    outreach: 'gray', confirmed: 'blue', content_pending: 'amber', content_submitted: 'purple',
    approved: 'indigo', published: 'green' }[status] || 'gray';
}

export function fmtNum(n) {
  if (!n) return '—';
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return Math.round(n / 1000) + 'K';
  return n.toString();
}

export function fmtINR(n) {
  if (!n) return '—';
  return '₹' + Number(n).toLocaleString('en-IN');
}
