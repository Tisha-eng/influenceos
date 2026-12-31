class ImportValidationError extends Error {}
const XLSX = require('xlsx');
const clean = v => String(v ?? '').trim();
const key = v => clean(v).toLowerCase().replace(/[\s_.-]+/g, '');
const { normalizeAssignmentStatus } = require('./campaignStatus');
const { classifyProfile, platformName, nameKey } = require('./creatorProfile');
const { createHash } = require('node:crypto');
function claimedAddress(value, platform) {
  let raw=clean(value);
  if (/^(?:(?:www|m)\.)?(?:instagram\.com|youtube\.com|linkedin\.com)\//i.test(raw)) raw='https://'+raw;
  return classifyProfile(raw,platform);
}
const nameHeaders = new Set(['name','influencername','creatorname','creatorsname','influencer']);
const linkHeaders = new Set(['smlink','profilelink','platformlink','socialmedialink','instagramlink','handle']);
function readRows(sheet) {
  if (!sheet?.['!ref']) return [];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  if (range.e.c > 255 || range.e.r > 50000) throw new ImportValidationError('Limit sheets to 256 columns and 50,000 rows.');
  const cell = (r,c) => r<0 || c<0 ? undefined : sheet[XLSX.utils.encode_cell({r,c})];
  const rows = [];
  let groups = [];
  for (let r=range.s.r; r<=range.e.r; r++) {
    const labels = [];
    for (let c=range.s.c; c<=range.e.c; c++) {
      const label=clean(cell(r,c)?.v);
      if (label) labels.push({c,label,k:key(label)});
    }
    if (!labels.length) continue;
    const names=labels.filter(x=>nameHeaders.has(x.k));
    if ((names.length || labels.some(x=>linkHeaders.has(x.k))) &&
        (!groups.length || labels.some(x=>['platform','deliverables','smlink'].includes(x.k)))) {
      const starts=[range.s.c,...names.slice(1).map(x=>x.c)];
      groups=starts.map((start,i)=>({
        columns:labels.filter(x=>x.c>=start && x.c<(starts[i+1]??Infinity)),
        section:clean(cell(r-1,start)?.v || cell(r-1,start-1)?.v) || 'Creators',
        start
      }));
      continue;
    }
    for (const group of groups) {
      const row=Object.create(null);
      const profileInputs=[];
      for (const {c,label,k} of group.columns) {
        const entry=cell(r,c);
        if (!entry) continue;
        const target=/^https?:\/\//i.test(entry.l?.Target) ? entry.l.Target : '';
        const value=entry.v;
        if (nameHeaders.has(k)) {
          row.Name=value;
          if (target) profileInputs.push(target);
        } else if (k==='platform' && /^(https?:\/\/|www\.)/i.test(clean(target||value))) {
          profileInputs.push(target||value);
        } else if (linkHeaders.has(k)) profileInputs.push(target||value);
        else row[label]=target && /(link|url)$/.test(k) ? target : value;
      }
      const inputs=profileInputs.filter(v=>clean(v)&&! /^(?:-|—|n\/a)$/i.test(clean(v)));
      if(inputs.length) row['SM Link']=inputs[0];
      Object.defineProperty(row,'profileInputs',{value:inputs});
      if (!clean(row.Name) && !clean(row['SM Link'])) {
        const title=clean(cell(r,group.start)?.v);
        if (title && !/^\d/.test(title)) group.section=title;
        continue;
      }
      Object.defineProperties(row,{
        __rowNum__:{value:r}, section:{value:group.section},
        source:{value:XLSX.utils.encode_cell({r,c:group.columns.find(x=>nameHeaders.has(x.k)||linkHeaders.has(x.k)).c})}
      });
      rows.push(row);
    }
  }
  return rows;
}

function dateValue(value, date1904) {
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value, { date1904 });
    if (!d) throw new ImportValidationError('Invalid Live Date');
    value = [d.y, String(d.m).padStart(2,'0'), String(d.d).padStart(2,'0')].join('-');
  }
  const match = clean(value).match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const iso = match ? [match[3],match[2].padStart(2,'0'),match[1].padStart(2,'0')].join('-') : clean(value);
  const date = new Date(iso);
  if (!/^\d{4}-\d\d-\d\d$/.test(iso) || !Number.isFinite(+date) || date.toISOString().slice(0,10)!==iso)
    throw new ImportValidationError('Use DD/MM/YYYY or YYYY-MM-DD for Live Date');
  return iso;
}

function parseRow(row, date1904=false) {
  const cells = new Map(Object.entries(row).filter(([,v])=>clean(v)).map(([k,v])=>[key(k),v]));
  const get = (...names) => names.map(n=>cells.get(key(n))).find(v=>v!==undefined);
  const name = clean(get('Name','Influencer Name','Creator Name','Influencer'));
  const raw = get('Platform');
  const declared = raw ? platformName(raw) : (get('Instagram Link') ? 'Instagram' : undefined);
  if(raw && !declared) throw new ImportValidationError('Check Platform and SM Link');
  const url = (...names) => {
    let value = clean(get(...names));
    if (!value || /^(?:-|—|n\/a)$/i.test(value)) return '';
    if (/^(www\.|instagram\.com\/|youtube\.com\/|linkedin\.com\/)/i.test(value)) value='https://'+value;
    if (!/^https?:\/\/[^\s]+$/i.test(value) || !URL.canParse(value) || value.length>500) throw new ImportValidationError('Invalid '+names[0]);
    return value;
  };
  const rawLink=clean(get('SM Link','Platform Link','Profile Link','Social Media Link','Instagram Link','Handle'));
  const linkInput=/^(?:-|—|n\/a)$/i.test(rawLink)?'':rawLink;
  const profile=linkInput?claimedAddress(linkInput,declared):null;
  if(linkInput && !profile) throw new ImportValidationError('Use a valid creator profile matching Platform, not a post or other link');
  if(row.profileInputs?.some(v=>claimedAddress(v,declared)?.key!==profile?.key))
    throw new ImportValidationError('Conflicting creator profile links in this row; check the spreadsheet');
  const link=profile?.url||'';
  const platform=profile?.platform||declared;
  if (!name && !link) throw new ImportValidationError('Name or SM Link required');
  const fields = {};
  const add = (k,v) => { if (clean(v)) fields[k]=v; };
  add('genre',clean(get('Genre')));
  add('comments',clean(get('Comments','Comment')));
  add('notes',clean(get('Notes')));
  add('utm_link',url('UTM Link','UTM URL'));
  add('live_url',url('Live Content Link','Live URL','Live Link'));
  const date = get('Live Date');
  if (date!==undefined) fields.live_date=dateValue(date,date1904);
  const status = get('Status','Assignment Status');
  if (status) {
    fields.status=normalizeAssignmentStatus(status);
    if (!fields.status) throw new ImportValidationError('Unknown Status');
  }
  let type=clean(get('Deliverables','Deliverable'));
  const suffix=type.match(/^(.+?)\s*[×x*]\s*(\d+)$/i);
  const prefix=type.match(/^(\d+)(?:\s*[x×*]\s*|\s+)(.+)$/i);
  type=suffix?.[1] || prefix?.[2] || type;
  add('content_type',clean(get('Content Type')) || type);
  const count=get('Deliverable Count','Count') ?? suffix?.[2] ?? prefix?.[1];
  const rate=get('Agreed Rate','Rate');
  for (const [field,v,min] of [['deliverable_count',count,1],['agreed_rate',rate,0]]) {
    if (v===undefined) continue;
    const number=Number(clean(v).replace(/[₹,\s]/g,''));
    if (!Number.isInteger(number) || number<min || number>2147483647) throw new ImportValidationError('Invalid '+field);
    fields[field]=number;
  }
  const audience = clean(get('Followers')).replace(/,/g,'').match(/^([\d.]+)\s*([km]?)$/i);
  const followers = audience ? Math.round(Number(audience[1]) * ({ k:1000, m:1000000 }[audience[2].toLowerCase()] || 1)) : 0;
  return { name, platform, link, fields, ...(followers && followers<=2147483647 ? {followers} : {}) };
}

function resolveProfile(people,{name,platform,link}) {
  const profile=classifyProfile(link,platform);
  if(!profile) throw new ImportValidationError('Supply a valid SM Link; name alone cannot identify a creator');
  const linked=people.filter(p=>(claimedAddress(p.platform_link,p.platform)||claimedAddress(p.platform_link))?.key===profile.key);
  if(linked.length>1) throw new ImportValidationError('Multiple saved profiles claim this link; review the roster');
  if(linked.length===1){
    if(!claimedAddress(linked[0].platform_link,linked[0].platform)) throw new ImportValidationError('Saved profile conflicts with its platform; review the roster');
    if(linked[0].archived_at) throw new ImportValidationError('This influencer is archived. Restore the profile before importing a new assignment.');
    return linked[0];
  }
  if(!name) throw new ImportValidationError('New profile needs Name, Platform and SM Link');
  if(people.some(p=>nameKey(p.name)===nameKey(name)&&(!platformName(p.platform)||platformName(p.platform)===platform)&&!claimedAddress(p.platform_link,p.platform)))
    throw new ImportValidationError('Same-name legacy profile has no valid SM Link; review the roster before creating another');
  return undefined;
}

function previewRows(people,rows,date1904,assigned=new Set()) {
  const entries=rows.map(row=>{
    const entry={source:row.source,section:row.section,name:clean(row.Name),link:clean(row['SM Link'])};
    try {
      const parsed=parseRow(row,date1904);
      Object.assign(entry,parsed);
      const person=resolveProfile(people,parsed);
      const identity=classifyProfile(parsed.link,parsed.platform).key;
      const requiresIndividual=!!person && !!parsed.name && nameKey(person.name)!==nameKey(parsed.name);
      return {...entry,identity,status:person ? (assigned.has(person.id)?'update':'match') : 'new',
        profileId:person?.id || null, savedName:person?.name, savedLink:person?.platform_link,
        savedPlatform:person?.platform, requiresIndividual,
        ...(requiresIndividual?{message:'Different saved name; confirm this exact profile individually.'}:{})};
    } catch(error) { return {...entry,status:'review',message:error instanceof ImportValidationError ? error.message : 'Unable to validate row. Check the spreadsheet fields.'}; }
  });
  const counts=new Map();
  for(const entry of entries) if(entry.identity) counts.set(entry.identity,(counts.get(entry.identity)||0)+1);
  return entries.map(entry=>entry.identity&&counts.get(entry.identity)>1
    ? {...entry,status:'duplicate',message:'Duplicate claimed profile in this plan; keep one verified row'}:entry);
}

// The snapshot contains only fields this row can replace, plus assignment ID.
// Confirm recomputes it under assignment row locks, so unrelated field changes
// do not block a review and old proof/status cannot overwrite a newer correction.
function attachPreviewTokens(preview,assignments,file,plan,campaign) {
  const fileHash=createHash('sha256').update(file).digest('hex');
  const assigned=new Map(assignments.map(a=>[a.influencer_id,a]));
  return preview.map(row=>{
    if(!['match','update','new'].includes(row.status)) return row;
    const previous=assigned.get(row.profileId);
    const before=previous?Object.fromEntries(Object.keys(row.fields).sort().map(k=>[k,previous[k]??null])):null;
    const previewToken=createHash('sha256').update(JSON.stringify([fileHash,plan,campaign,row,previous?.id??null,before])).digest('hex');
    return {...row,previewToken,before};
  });
}

async function importRows(client,campaign,rows,date1904,approved=new Map()) {
  const people=(await client.query('SELECT id,name,platform,platform_link,archived_at FROM influencers')).rows;
  const result={added:0,updated:0,skipped:0,errors:[]};
  const seen=new Set();
  for (const row of rows) {
    await client.query('SAVEPOINT import_row');
    try {
      const parsed=parseRow(row,date1904);
      const {name,platform,link,fields,followers}=parsed;
      let person=resolveProfile(people,parsed);
      if (approved.has(row.source) && approved.get(row.source)!==(person?.id || null))
        throw new ImportValidationError('Match changed. Preview again.');
      if (!person) {
        if (approved.get(row.source)!==null) throw new ImportValidationError('Profile creation was not selected');
        person=(await client.query('INSERT INTO influencers (name,platform,platform_link,followers) VALUES ($1,$2,$3,$4) RETURNING id,name,platform,platform_link',[name,platform,link,followers||0])).rows[0];
      }
      if (seen.has(person.id)) throw new ImportValidationError('Duplicate in spreadsheet');
      const keys=Object.keys(fields);
      const cols=['campaign_id','influencer_id',...keys];
      const update=keys.length ? 'UPDATE SET '+keys.map(k=>k+'=EXCLUDED.'+k).join(',') : 'NOTHING';
      const saved=await client.query('INSERT INTO campaign_influencers ('+cols.join(',')+') VALUES ('+cols.map((_,i)=>'$'+(i+1)).join(',')+') ON CONFLICT (campaign_id,influencer_id) DO '+update+' RETURNING (xmax = 0) AS inserted',[campaign,person.id,...Object.values(fields)]);
      if (!saved.rows.length) {
        result.skipped++;
        result.errors.push({row:row.__rowNum__+1,message:'Already in this campaign with no new fields to update'});
      } else result[saved.rows[0].inserted?'added':'updated']++;
      seen.add(person.id);
      const index=people.findIndex(p=>p.id===person.id);
      if(index<0) people.push(person); else people[index]=person;
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT import_row');
      if (error.code && !/^(22|23)/.test(error.code)) throw error;
      result.skipped++;
      result.errors.push({row:row.__rowNum__+1,message:error instanceof ImportValidationError ? error.message : 'Check field sizes and values'});
    }
    await client.query('RELEASE SAVEPOINT import_row');
  }
  return result;
}
module.exports={parseRow,importRows,readRows,previewRows,attachPreviewTokens};
