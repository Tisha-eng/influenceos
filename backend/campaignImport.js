class ImportValidationError extends Error {}
const XLSX = require('xlsx');
const clean = v => String(v ?? '').trim();
const key = v => clean(v).toLowerCase().replace(/[\s_.-]+/g, '');
const platforms = new Map(Object.entries({ yt:'YT', youtube:'YT', instagram:'Instagram', ig:'Instagram', linkedin:'LinkedIn' }));
const { normalizeAssignmentStatus } = require('./campaignStatus');
const nameKey = v => clean(v).normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
const platformKey = v => platforms.get(key(v)) || clean(v);
function profileUrl(value, platform) {
  const raw = clean(value);
  const base = { Instagram:'instagram.com/', YT:'youtube.com/@', LinkedIn:'linkedin.com/in/' }[platform];
  if (base && /^@?[\w.-]+$/.test(raw)) return 'https://' + base + raw.replace(/^@/,'');
  return raw;
}
function profileKey(value, platform) {
  const raw = profileUrl(value, platformKey(platform)).replace(/^https?:\/\//i,'')
    .replace(/^(www|m)\./i,'').split(/[?#]/)[0].replace(/\/+$/, '');
  if (/^youtube\.com\/channel\//i.test(raw)) return raw;
  return raw.toLowerCase().replace(/^(youtube\.com\/@[^/]+)\/(videos|featured|shorts)$/, '$1');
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
      for (const {c,label,k} of group.columns) {
        const entry=cell(r,c);
        if (!entry) continue;
        const target=/^https?:\/\//i.test(entry.l?.Target) ? entry.l.Target : '';
        const value=entry.v;
        if (nameHeaders.has(k)) {
          row.Name=value;
          if (target) row['SM Link']=target;
        } else if (k==='platform' && /^(https?:\/\/|www\.)/i.test(clean(target||value))) {
          row['SM Link']=target||value;
        } else if (linkHeaders.has(k)) row['SM Link']=target||value;
        else row[label]=target && /(link|url)$/.test(k) ? target : value;
      }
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
  const declared = platforms.get(key(raw)) || (get('Instagram Link') ? 'Instagram' : undefined);
  const url = (...names) => {
    let value = clean(get(...names));
    if (!value || /^(?:-|—|n\/a)$/i.test(value)) return '';
    if (names[0]==='SM Link') value=profileUrl(value,declared);
    if (/^(www\.|instagram\.com\/|youtube\.com\/|linkedin\.com\/)/i.test(value)) value='https://'+value;
    if (!/^https?:\/\/[^\s]+$/i.test(value) || !URL.canParse(value) || value.length>500) throw new ImportValidationError('Invalid '+names[0]);
    return value;
  };
  const link = url('SM Link','Platform Link','Profile Link','Social Media Link','Instagram Link','Handle');
  const host = link && new URL(link).hostname.split('.').slice(-2).join('.');
  const inferred = {'youtube.com':'YT','youtu.be':'YT','instagram.com':'Instagram','linkedin.com':'LinkedIn'}[host];
  const platform = raw ? platforms.get(key(raw)) : inferred;
  if (raw && !platform || inferred && inferred!==platform) throw new ImportValidationError('Check Platform and SM Link');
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
  if (inferred==='Instagram' && /^\/(reel|reels|p|stories|tv)\//i.test(new URL(link).pathname))
    throw new ImportValidationError('Use the creator profile instead of a post or reel');
  const audience = clean(get('Followers')).replace(/,/g,'').match(/^([\d.]+)\s*([km]?)$/i);
  const followers = audience ? Math.round(Number(audience[1]) * ({ k:1000, m:1000000 }[audience[2].toLowerCase()] || 1)) : 0;
  return { name, platform, link, fields, ...(followers && followers<=2147483647 ? {followers} : {}) };
}

function resolveProfile(people,{name,platform,link}) {
  const linked=link ? people.filter(p=>profileKey(p.platform_link,p.platform)===profileKey(link)) : [];
  const matches=linked.length ? linked : people.filter(p=>name && nameKey(p.name)===nameKey(name) && (!platform || platformKey(p.platform)===platform));
  if (matches.length>1) throw new ImportValidationError('Multiple matches — supply a unique SM Link');
  let person=matches[0];
  if (person && ((platform && person.platform && platformKey(person.platform)!==platform) || (link && person.platform_link && profileKey(person.platform_link,person.platform)!==profileKey(link))))
    throw new ImportValidationError('Profile conflicts with SM Link or Platform');
  if (!person) {
    if (!name || !platform || !link) throw new ImportValidationError('New profile needs Name, Platform and SM Link');
  }
  return person;
}

function previewRows(people,rows,date1904,assigned=new Set()) {
  const seen=new Map();
  return rows.map(row=>{
    const entry={source:row.source,section:row.section,name:clean(row.Name),link:clean(row['SM Link'])};
    try {
      const parsed=parseRow(row,date1904);
      Object.assign(entry,parsed);
      const person=resolveProfile(people,parsed);
      const identity=person?.id || profileKey(parsed.link);
      if (seen.has(identity)) return {...entry,status:'duplicate',message:'Duplicate of '+seen.get(identity)};
      seen.set(identity,row.source);
      return {...entry,status:person ? (assigned.has(person.id)?'update':'match') : 'new',
        profileId:person?.id || null, savedName:person?.name, savedLink:person?.platform_link};
    } catch(error) { return {...entry,status:'review',message:error instanceof ImportValidationError ? error.message : 'Unable to validate row. Check the spreadsheet fields.'}; }
  });
}

async function importRows(client,campaign,rows,date1904,approved=new Map()) {
  const people=(await client.query('SELECT id,name,platform,platform_link FROM influencers')).rows;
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
      if ((!person.platform_link && link) || (!person.platform && platform)) {
        person=(await client.query("UPDATE influencers SET platform_link=COALESCE(NULLIF(platform_link,''),$2), platform=COALESCE(platform,$3) WHERE id=$1 RETURNING id,name,platform,platform_link",[person.id,link||null,platform||null])).rows[0];
      }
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
module.exports={parseRow,importRows,readRows,previewRows};
