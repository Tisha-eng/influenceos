import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { campaigns } from '../lib/api';
import { Btn, Modal } from './ui';

const labels = { match: 'Matched', update: 'Update campaign', new: 'Create profile', review: 'Review', duplicate: 'Duplicate' };
const existing = row => ['match','update'].includes(row.status);
const bulkEligible = row => existing(row) && !row.requiresIndividual && !!row.previewToken;
const bar = { display:'flex', flexWrap:'wrap', alignItems:'center', gap:10 };
const detail = { color:'#64748b', fontSize:12, fontWeight:400 };

export default function CampaignImport({ id, onComplete }) {
  const picker = useRef(null);
  const [file,setFile] = useState(null);
  const [plans,setPlans] = useState([]);
  const [plan,setPlan] = useState('');
  const [rows,setRows] = useState([]);
  const [selected,setSelected] = useState([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const chosen = rows.filter(r => selected.includes(r.source));
  const creates = chosen.filter(r => r.status === 'new').length;
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.section)) groups.set(row.section,[]);
    groups.get(row.section).push(row);
  }

  async function load(input, name) {
    setFile(input);
    setBusy(true);
    setError('');
    setRows([]);
    setSelected([]);
    setPlan(name);
    try {
      if (!name) {
        setPlans([]);
        if (input.size > 10*1024*1024) throw new Error('Choose a file under 10 MB.');
        const result = await campaigns.bulkImport(id,'plans',input);
        setPlans(result.plans);
        if (result.plans.length !== 1) return;
        name = result.plans[0].name;
        setPlan(name);
      }
      setRows((await campaigns.bulkImport(id,'preview',input,name)).rows);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function save() {
    if (creates && !window.confirm(`Create ${creates} new influencer profile(s) and import ${chosen.length} selected row(s) into this campaign?`)) return;
    setBusy(true);
    setError('');
    try {
      const choices = chosen.map(({ source, status, name, link, profileId, previewToken }) => ({ source, status, name, link, profileId, previewToken }));
      const result = await campaigns.bulkImport(id,'confirm',file,plan,choices);
      setFile(null);
      onComplete(result);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  return <>
    <input ref={picker} type="file" accept=".csv,.xlsx,.xls" hidden onChange={e=>{
      const input = e.target.files[0];
      e.target.value = '';
      if (input) load(input,'');
    }} />
    <Btn onClick={()=>picker.current.click()}><Upload size={13} /> Bulk upload</Btn>
    {file && <Modal title="Preview influencers" onClose={()=>!busy && setFile(null)}>
      <div style={{display:'grid',gap:14,fontWeight:400,overflowWrap:'anywhere'}}>
        <div style={detail}>{file.name}</div>
        {!!plans.length && <div style={bar}>
          <select aria-label="Choose a plan" value={plan} disabled={busy} onChange={e=>load(file,e.target.value)}
            style={{flex:1,minWidth:0,padding:10,border:'1px solid #cbd5e1',borderRadius:8}}>
            <option disabled value="">Choose a plan</option>
            {plans.map(p=><option key={p.name} value={p.name}>{p.name} · {p.count} rows</option>)}
          </select>
          {plan && <Btn disabled={busy} onClick={()=>load(file,plan)}>Refresh preview</Btn>}
        </div>}
        {busy && <div role="status">{rows.length ? 'Importing…' : 'Reading spreadsheet…'}</div>}
        {error && <div role="alert" style={{color:'#b91c1c'}}>{error}</div>}
        {!!rows.length && <>
          <div style={bar}>
            <Btn disabled={busy} onClick={()=>setSelected(rows.filter(bulkEligible).map(r=>r.source))}>Select existing only ({rows.filter(bulkEligible).length})</Btn>
            <Btn disabled={busy} onClick={()=>setSelected([])}>Clear</Btn>
          </div>
          <div style={{maxHeight:'42vh',overflowY:'auto'}}>
            {[...groups].map(([section,items])=><div key={section}>
              <div style={{background:'#f1f5f9',padding:9,fontWeight:600}}>{section} · {items.length}</div>
              {items.map(r=><label key={r.source} style={{display:'flex',gap:8,padding:'12px 4px',alignItems:'flex-start',borderBottom:'1px solid #eee'}}>
                <input type="checkbox" disabled={busy || !r.previewToken || (!existing(r) && r.status!=='new')} checked={selected.includes(r.source)}
                  onChange={e=>setSelected(e.target.checked ? [...selected,r.source] : selected.filter(s=>s!==r.source))} />
                <span style={{minWidth:0,flex:1}}>
                  <strong>{r.name || r.savedName || r.source}</strong>
                  {r.savedName && r.savedName!==r.name && <div>Matched to {r.savedName}</div>}
                  <div style={detail}>{[r.source,r.platform,r.fields?.content_type,r.genre || r.fields?.genre].filter(Boolean).join(' · ')}</div>
                  <div style={detail}>{r.link || r.savedLink}</div>
                  {r.before && Object.entries(r.fields || {}).filter(([k,v])=>String(r.before[k]??'')!==String(v)).map(([k,v])=><div key={k} style={detail}>{k.replaceAll('_',' ')}: {String(r.before[k]??'—')} → {String(v)}</div>)}
                  {r.message && <div style={{color:'#92400e'}}>{r.message}</div>}
                </span>
                <strong style={{fontSize:12,color:existing(r)?'#047857':'#92400e'}}>{labels[r.status]}</strong>
              </label>)}
            </div>)}
          </div>
          <div style={detail}>Only selected rows will be imported. Blank cells keep saved values. Select new profiles and different-name matches individually.</div>
          <div style={{...bar,justifyContent:'space-between'}}>
            <strong>{chosen.length} selected · {creates} new profiles</strong>
            <Btn variant="primary" disabled={busy || !chosen.length} onClick={save}>Import selected</Btn>
          </div>
        </>}
      </div>
    </Modal>}
  </>;
}
