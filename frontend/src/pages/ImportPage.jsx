import { useState, useRef } from 'react';
import { importApi } from '../lib/api';
import { PageHeader, Card, Btn } from '../components/ui';
import { Upload, FileSpreadsheet, CheckCircle, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';

export default function ImportPage() {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [mapping, setMapping] = useState({});
  const [zeroDecisions, setZeroDecisions] = useState({});
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1); // 1: upload, 2: preview, 3: done
  const inputRef = useRef();

  const handleFile = async (f) => {
    if (loading) return;
    setFile(f);
    setMapping({});
    setZeroDecisions({});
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

  const chooseColumn = async (field, option) => {
    const next = { ...mapping };
    if (option === 'unresolved') delete next[field];
    else next[field] = option === 'skip' ? null : JSON.parse(option);
    setLoading(true);
    try {
      const data = await importApi.preview(file, next);
      setPreview(data);
      setMapping(next);
      setZeroDecisions({});
    } catch (e) {
      toast.error(typeof e === 'string' ? e : 'Failed to refresh preview');
    } finally { setLoading(false); }
  };

  const handleImport = async () => {
    setLoading(true);
    try {
      const data = await importApi.importInfluencers(file, mapping, preview.preview_token, zeroDecisions);
      setResult(data);
      setStep(3);
      toast.success(`Imported ${data.inserted} new, updated ${data.updated}`);
    } catch (e) {
      toast.error(typeof e === 'string' ? e : 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  const reset = () => { setFile(null); setMapping({}); setPreview(null); setResult(null); setStep(1); };

  const previewKeys = [...new Set((preview?.preview || []).flatMap(row => Object.keys(row)))];
  const hasUnresolved = preview?.collisions?.some(c => !c.resolved);
  const zeroOverwrites = preview?.zero_overwrites || [];
  const hasUnreviewedZero = zeroOverwrites.some(item => !zeroDecisions[item.key]);
  const eligible = (preview?.identity_summary?.new || 0) + (preview?.identity_summary?.update || 0);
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
            <div style={{ fontSize: 12, color: '#aaa', marginTop: 10 }}>Column names are flexible — all variants shown above (separated by ·) are automatically recognised. Existing records are matched only by an unambiguous claimed creator profile and matching name. Rows with missing, invalid or conflicting profiles require manual review; names alone never update a record. Explicit positive rates only; prices in Notes are review suggestions, not imported rates.</div>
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
                {preview.identity_summary && <div style={{ fontSize: 12, color: '#555', marginTop: 6 }}>{preview.identity_summary.new} new · {preview.identity_summary.update} matched · {preview.identity_summary.review} need review (will be skipped)</div>}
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

          {preview.collisions?.length > 0 && <Card>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Choose conflicting source columns</div>
            <div style={{ fontSize: 12, color: '#777', marginBottom: 12 }}>Choose one source. Skipping a rate or metric preserves its existing value; skipping the profile link means those rows need identity review. Other columns for that field will not be imported.</div>
            {preview.collisions.map(c => <label key={c.field} style={{ display: 'block', fontSize: 12, marginBottom: 10 }}>
              <span style={{ fontWeight: 500, marginRight: 8 }}>{({platform_link: 'Profile link', rate: 'Roster rate (₹)', followers: 'Followers', avg_views: 'Average views'})[c.field]}</span>
              <select aria-label={({platform_link: 'Profile link source', rate: 'Rate source', followers: 'Followers source', avg_views: 'Average views source'})[c.field]} disabled={loading}
                style={{ maxWidth: '100%', fontSize: 12, padding: '5px 8px' }}
                value={c.resolved ? (c.selected === null ? 'skip' : JSON.stringify(c.selected)) : 'unresolved'}
                onChange={e => chooseColumn(c.field, e.target.value)}>
                <option value="unresolved">Choose column…</option>
                <option value="skip">{c.field === 'platform_link' ? 'Skip profile field (rows need review)' : 'Skip field (preserve existing)'}</option>
                {c.headers.map(h => <option key={h} value={JSON.stringify(h)}>{h}</option>)}
              </select>
              <div style={{ color: '#888', fontSize: 11, lineHeight: 1.5, marginTop: 4, overflowWrap: 'anywhere' }}>
                {c.headers.map(h => <div key={h}>{h}: {c.examples?.[h]?.join(' · ') || 'No nonblank sample values'}</div>)}
              </div>
            </label>)}
          </Card>}
          {!!preview.skipped_headers?.length && <div style={{ fontSize: 12, color: '#888' }}>Not imported: {preview.skipped_headers.join(', ')}</div>}
          {preview.issues?.length > 0 && <Card>
            <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Full-file validation ({preview.total_rows} rows)</div>
            <div style={{ fontSize: 12, color: '#777', marginBottom: 8 }}>{Object.values(preview.issue_counts || {}).reduce((sum, n) => sum + n, 0)} notices across the entire file. Up to 100 examples below.</div>
            <div style={{ maxHeight: 180, overflow: 'auto', fontSize: 12, color: '#92400e' }}>
              {preview.issues.map((issue, i) => <div key={i}>Row {issue.row}: {issue.message}</div>)}
            </div>
          </Card>}

          {zeroOverwrites.length > 0 && <Card>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Review existing counts changing to zero ({zeroOverwrites.length})</div>
            <div style={{ fontSize: 12, color: '#92400e', marginBottom: 8 }}>A zero in your spreadsheet may mean an unknown count. Review every affected saved count across the full file, including rows outside the sample below. Choose to preserve the saved value or replace it with a genuine zero.</div>
            <div style={{ maxHeight: 360, overflow: 'auto' }}>
              {zeroOverwrites.map(item => {
                const label = item.field === 'followers' ? 'Followers' : 'Average views';
                return <label key={item.key} style={{ display: 'block', padding: '8px 0', borderBottom: '1px solid #eee', fontSize: 12 }}>
                  <strong>Row {item.row}: {item.name} ({item.platform}) · {label}</strong>
                  <div style={{ overflowWrap: 'anywhere', color: '#666', fontSize: 11 }}>{item.profile}</div>
                  <div style={{ margin: '4px 0' }}>Saved: {item.previous.toLocaleString('en-IN')} → Spreadsheet: 0</div>
                  <select aria-label={`Row ${item.row} ${item.name} ${label} zero review`} value={zeroDecisions[item.key] || ''} disabled={loading}
                    onChange={e => setZeroDecisions(prev => ({...prev,[item.key]:e.target.value}))}>
                    <option value="">Choose an action…</option>
                    <option value="preserve">Keep saved count</option>
                    <option value="replace">Replace with genuine zero</option>
                  </select>
                </label>;
              })}
            </div>
          </Card>}
          <Card>
            <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 12 }}>Preview (first 5 rows)</div>
            <div style={{ overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#fafaf9' }}>
                    {previewKeys.map(k => (
                      <th key={k} style={{ padding: '7px 10px', textAlign: 'left', color: '#888', borderBottom: '1px solid #e8e8e6', fontWeight: 500, whiteSpace: 'nowrap' }}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((row, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid #f3f3f1' }}>
                      {previewKeys.map((k, j) => (
                        <td key={j} style={{ padding: '7px 10px', color: '#444' }}>{(row[k] === '' ? null : row[k]) ?? <span style={{ color: '#ddd' }}>—</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <Btn onClick={reset} disabled={loading}>Start over</Btn>
            <Btn disabled={loading} onClick={async () => { setLoading(true); try { setPreview(await importApi.preview(file, mapping)); setZeroDecisions({}); } catch (e) { toast.error(typeof e === 'string' ? e : 'Failed to refresh preview'); } finally { setLoading(false); } }}>Refresh preview</Btn>
            <Btn variant="primary" onClick={handleImport} disabled={loading || hasUnresolved || hasUnreviewedZero || !preview.preview_token || !eligible}>
              {loading ? 'Importing…' : `Import ${eligible} eligible rows`}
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
              <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8, color: '#92400e' }}>Rows with issues (first 100):</div>
              {result.errors.slice(0, 100).map((e, i) => (
                <div key={i} style={{ fontSize: 12, color: '#92400e' }}>Row {e.row}: {e.error}</div>
              ))}
            </div>
          )}
          {!!result.issues?.length && <div style={{ textAlign: 'left', fontSize: 12, color: '#92400e', marginBottom: 16 }}>
            <div style={{ fontWeight: 500 }}>Validation notices ({Object.values(result.issue_counts || {}).reduce((sum, n) => sum + n, 0)})</div>
            <div style={{ maxHeight: 160, overflow: 'auto' }}>{result.issues.map((issue, i) => <div key={i}>Row {issue.row}: {issue.message}</div>)}</div>
          </div>}
          {((result.zero_replaced || 0) + (result.zero_preserved || 0) > 0) && <div style={{fontSize:12,color:'#555',marginBottom:12}}>Reviewed zero changes: {result.zero_replaced || 0} replaced · {result.zero_preserved || 0} preserved</div>}
          {!!result.skipped_headers?.length && <div style={{ fontSize: 12, marginBottom: 14, color: '#777' }}>Columns not imported: {result.skipped_headers.join(', ')}</div>}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <Btn onClick={reset}>Import Another File</Btn>
            <Btn variant="primary" onClick={() => window.location.href = '/influencers'}>View Influencers →</Btn>
          </div>
        </Card>
      )}
    </div>
  );
}
