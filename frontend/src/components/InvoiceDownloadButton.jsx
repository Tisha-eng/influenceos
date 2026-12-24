import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { saveInvoice } from '../lib/downloadInvoice.mjs';

export default function InvoiceDownloadButton({ filename, load, maxWidth = 120 }) {
  const pending = useRef(false);
  const [loading, setLoading] = useState(false);
  const download = async () => {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      saveInvoice(await load(), filename);
    } catch {
      toast.error('Unable to download invoice. Please refresh and try again.');
    } finally {
      pending.current = false;
      setLoading(false);
    }
  };
  return (
    <button type="button" onClick={download} disabled={loading}
      aria-label={`Download invoice ${filename}`} title={`Download ${filename}`}
      style={{ fontSize: 12, color: '#4f46e5', textDecoration: 'none', maxWidth, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        border: 'none', background: 'none', padding: 0, textAlign: 'left' }}>
      {loading ? 'Downloading…' : filename}
    </button>
  );
}
