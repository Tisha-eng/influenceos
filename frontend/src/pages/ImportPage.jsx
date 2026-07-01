import { useState, useRef } from 'react';
import { importApi } from '../lib/api';
import { PageHeader, Card, Btn, Badge } from '../components/ui';
import { Upload, FileSpreadsheet, CheckCircle, AlertCircle, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';

export default function ImportPage() {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1); // 1: upload, 2: preview, 3: done
  const inputRef = useRef();

  const handleFile = async (f) => {
    setFile(f);
    setLoading(true);
    try {
      const data = await importApi.preview(f);
      setPreview(data);
      setStep(2);
    } catch (e) {
      toast.error(typeof e === 'string' ? e : 'Failed to parse file');
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    setLoading(true);
    try {
      const data = await importApi.importInfluencers(file);
      setResult(data);
      setStep(3);
      toast.success(`Imported ${data.inserted} new, updated ${data.updated}`);
    } catch (e) {
      toast.error(typeof e === 'string' ? e : 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  const reset = () => { setFile(null); setPreview(null); setResult(null); setStep(1); };

  return (
    <div>
      <PageHeader title="Import Influencer Data" subtitle="Upload your existing spreadsheets to populate the database" />

      {/* Steps */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 28, fontSize: 13 }}>
        {['Upload File', 'Preview & Map', 'Done'].map((s, i) => (
          <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 24, height: 24, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600,
              background: step > i + 1 ? '#16a34a' : step === i + 1 ? '#4f46e5' : '#e8e8e6',
              color: step >= i + 1 ? '#fff' : '#888' }}>{step > i + 1 ? '✓' : i + 1}</div>
            <span style={{ color: step === i + 1 ? '#1a1a1a' : '#888', fontWeight: step === i + 1 ? 500 : 400 }}>{s}</span>
            {i < 2 && <ArrowRight size={14} color="#ccc" />}
          </div>
        ))}
      </div>

      {/* Step 1: Upload */}
      {step === 1 && (
        <Card>
          <div
            onClick={() => inputRef.current.click()}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
            style={{ border: '2px dashed #d1d5db', borderRadius: 10, padding: '48px 32px', textAlign: 'center', cursor: 'pointer', transition: 'border-color 0.2s' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#4f46e5'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#d1d5db'}>
            <FileSpreadsheet size={40} color="#4f46e5" style={{ margin: '0 auto 14px' }} />
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 6 }}>Drop your spreadsheet here</div>
            <div style={{ fontSize: 13, color: '#888', marginBottom: 16 }}>Supports .xlsx and .csv files</div>
            <Btn variant="primary"><Upload size={14} /> Choose File</Btn>
            {loading && <div style={{ marginTop: 16, color: '#888', fontSize: 13 }}>Parsing file…</div>}
          </div>
          <input ref={inputRef} type="file" accept=".xlsx,.csv,.xls" style={{ display: 'none' }}
            onChange={e => { if (e.target.files[0]) handleFile(e.target.files[0]); }} />

          <div style={{ marginTop: 24 }}>
            <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 10 }}>Expected spreadsheet columns</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {['Name', 'Category', 'Domain · Niche', 'Platform · SM Platform', 'Platform Link · SM Link · Profile', 'Followers · Followers (in Count)', 'Region · City', 'Average Views', 'Rate · Cost · Commercials (INR)', 'Deliverables', 'Phone Number', 'Manager Phone', 'Language', 'Notes'].map(c => (
                <span key={c} style={{ fontSize: 11, padding: '3px 8px', background: '#f3f4f6', borderRadius: 4, color: '#555' }}>{c}</span>
              ))}
            </div>
            <div style={{ fontSize: 12, color: '#aaa', marginTop: 10 }}>Column names are flexible — all variants shown above (separated by ·) are automatically recognised. New influencers are inserted; existing ones (matched by name + platform) are updated. One row per platform per influencer.</div>
          </div>
        </Card>
      )}

      {/* Step 2: Preview */}
      {step === 2 && preview && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card>
            <div style={{ display: 'flex', justify: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{file.name}</div>
                <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{preview.total_rows} rows found</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8, color: '#555' }}>✅ Mapped columns ({Object.keys(preview.mapped_headers).length})</div>
                {Object.entries(preview.mapped_headers).map(([from, to]) => (
                  <div key={from} style={{ fontSize: 12, display: 'flex', gap: 6, marginBottom: 4, color: '#444' }}>
                    <span style={{ color: '#888' }}>{from}</span> → <span style={{ fontWeight: 500 }}>{to}</span>
                  </div>
                ))}
              </div>
              {preview.unmapped_headers.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8, color: '#555' }}>⚠️ Unrecognised columns (will be skipped)</div>
                  {preview.unmapped_headers.map(h => (
                    <div key={h} style={{ fontSize: 12, color: '#aaa', marginBottom: 4 }}>{h}</div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 12 }}>Preview (first 5 rows)</div>
            <div style={{ overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#fafaf9' }}>
                    {preview.preview[0] && Object.keys(preview.preview[0]).map(k => (
                      <th key={k} style={{ padding: '7px 10px', textAlign: 'left', color: '#888', borderBottom: '1px solid #e8e8e6', fontWeight: 500, whiteSpace: 'nowrap' }}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((row, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid #f3f3f1' }}>
                      {Object.values(row).map((v, j) => (
                        <td key={j} style={{ padding: '7px 10px', color: '#444' }}>{v || <span style={{ color: '#ddd' }}>—</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <Btn onClick={reset}>Start over</Btn>
            <Btn variant="primary" onClick={handleImport} disabled={loading}>
              {loading ? 'Importing…' : `Import ${preview.total_rows} rows`}
            </Btn>
          </div>
        </div>
      )}

      {/* Step 3: Done */}
      {step === 3 && result && (
        <Card style={{ textAlign: 'center', padding: '48px 32px' }}>
          <CheckCircle size={48} color="#16a34a" style={{ margin: '0 auto 16px' }} />
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Import Complete</div>
          <div style={{ fontSize: 13, color: '#888', marginBottom: 24 }}>
            {result.inserted} new influencers added · {result.updated} existing records updated
            {result.errors?.length > 0 && ` · ${result.errors.length} rows skipped`}
          </div>
          {result.errors?.length > 0 && (
            <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 8, padding: 14, marginBottom: 20, textAlign: 'left' }}>
              <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8, color: '#92400e' }}>Rows with issues:</div>
              {result.errors.slice(0, 5).map((e, i) => (
                <div key={i} style={{ fontSize: 12, color: '#92400e' }}>Row {e.row}: {e.error}</div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <Btn onClick={reset}>Import Another File</Btn>
            <Btn variant="primary" onClick={() => window.location.href = '/influencers'}>View Influencers →</Btn>
          </div>
        </Card>
      )}
    </div>
  );
}
