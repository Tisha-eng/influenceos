import { useEffect, useId, useRef } from 'react';
export function Card({ children, style = {}, onClick }) {
  const keyboard = onClick ? { role: 'button', tabIndex: 0, onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); } } } : {};
  return <div className={'ui-card' + (onClick ? ' ui-card-interactive' : '')} style={style} onClick={onClick} {...keyboard}>{children}</div>;
}
export function Badge({ label, color = 'gray' }) {
  return <span className={'ui-badge ui-badge-' + color}>{label}</span>;
}
export function Btn({ children, onClick, variant = 'default', size = 'md', style = {}, disabled = false, type = 'button' }) {
  return <button type={type} onClick={onClick} disabled={disabled} className={'ui-btn ui-btn-' + variant + ' ui-btn-' + size} style={style}>{children}</button>;
}
export function Input({ label, value, onChange, placeholder, type = 'text', style = {} }) {
  return <label className="ui-field">{label && <span className="ui-field-label">{label}</span>}<input type={type} value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={style} /></label>;
}
export function Select({ label, value, onChange, options = [], placeholder = 'Select...' }) {
  return <label className="ui-field">{label && <span className="ui-field-label">{label}</span>}<select value={value ?? ''} onChange={e => onChange(e.target.value)}><option value="">{placeholder}</option>{options.map(o => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}</select></label>;
}
export function Modal({ title, children, onClose }) {
  const titleId = useId();
  const panel = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const node = panel.current;
    const focusable = () => Array.from(node.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'));
    (focusable()[0] || node).focus();
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); }
      if (e.key === 'Tab') { const items = focusable(); if (!items.length) { e.preventDefault(); node.focus(); } else if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items[items.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); } }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, []);
  return <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}><div className="modal-panel" ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}><div className="modal-header"><h2 id={titleId}>{title}</h2><button className="modal-close" onClick={onClose} aria-label="Close dialog">×</button></div><div className="modal-body">{children}</div></div></div>;
}
export function PageHeader({ title, subtitle, action }) {
  return <div className="page-header"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action && <div className="page-action">{action}</div>}</div>;
}
export function StatCard({ label, value, sub, color = '#4f46e5', onClick }) {
  return <Card onClick={onClick} style={{ '--stat-color': color }}><div className="stat-label">{label}</div><div className="stat-value">{value}</div>{sub && <div className="stat-sub">{sub}</div>}</Card>;
}
export function statusColor(status) {
  return ({ active: 'green', planning: 'blue', completed: 'gray', paused: 'amber', cancelled: 'red', negotiating: 'amber', inactive: 'gray', blacklisted: 'red', paid: 'green', pending: 'amber', overdue: 'red', processing: 'blue', outreach: 'gray', confirmed: 'blue', content_pending: 'amber', content_submitted: 'purple', approved: 'indigo', published: 'green' })[status] || 'gray';
}
export function fmtNum(n) {
  if (!n) return '—';
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return Math.round(n / 1000) + 'K';
  return n.toString();
}
export function fmtMetric(n) {
  return n === null || n === undefined || n === '' ? 'Unavailable' : Number(n) === 0 ? '0' : fmtNum(n);
}
export function fmtINR(n) {
  if (!n) return '—';
  return '₹' + Number(n).toLocaleString('en-IN');
}
