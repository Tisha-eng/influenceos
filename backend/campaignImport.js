const XLSX = require('xlsx');
const clean = v => String(v ?? '').trim();
const key = v => clean(v).toLowerCase().replace(/[\s_.-]+/g, '');
const platforms = new Map(Object.entries({ yt:'YT', youtube:'YT', instagram:'Instagram', ig:'Instagram', linkedin:'LinkedIn' }));
const statuses = ['outreach','script_pending','script_approved','content_live','paid'];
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
  return raw.toLowerCase();
}

function readRows(sheet) {
  if (!sheet?.['!ref']) return [];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const headers = new Set(['name','influencername','creatorname','influencer','smlink','profilelink','platformlink','socialmedialink','instagramlink','handle']);
  for (let r=range.s.r; r<=Math.min(range.e.r,range.s.r+24); r++) {
    const columns = [];
    for (let c=range.s.c; c<=range.e.c; c++) {
      const label = clean(sheet[XLSX.utils.encode_cell({r,c})]?.v);
      if (label) columns.push({c,label});
    }
    if (!columns.some(({label})=>headers.has(key(label)))) continue;
    const rows=XLSX.utils.sheet_to_json(sheet,{range:r});
    for (const row of rows) {
      for (const {c,label} of columns) {
        const target=sheet[XLSX.utils.encode_cell({r:row.__rowNum__,c})]?.l?.Target;
        if (!/^https?:\/\//i.test(target || '')) continue;
        if (/(link|url)$/.test(key(label))) row[label]=target;
        else if (headers.has(key(label)) && !columns.some(col=>/^(sm|profile|platform|socialmedia|instagram)link$/.test(key(col.label)))) row['SM Link']=target;
      }
    }
    return rows;
  }
  throw Error('No profile headers found. Include Name or SM Link in the first 25 rows.');
}

function dateValue(value, date1904) {
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value, { date1904 });
    if (!d) throw Error('Invalid Live Date');
    value = [d.y, String(d.m).padStart(2,'0'), String(d.d).padStart(2,'0')].join('-');
  }
  const match = clean(value).match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const iso = match ? [match[3],match[2].padStart(2,'0'),match[1].padStart(2,'0')].join('-') : clean(value);
  const date = new Date(iso);
  if (!/^\d{4}-\d\d-\d\d$/.test(iso) || !Number.isFinite(+date) || date.toISOString().slice(0,10)!==iso)
    throw Error('Use DD/MM/YYYY or YYYY-MM-DD for Live Date');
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
    if (!/^https?:\/\/[^\s]+$/i.test(value) || !URL.canParse(value) || value.length>500) throw Error('Invalid '+names[0]);
    return value;
  };
  const link = url('SM Link','Platform Link','Profile Link','Social Media Link','Instagram Link','Handle');
  const host = link && new URL(link).hostname.split('.').slice(-2).join('.');
  const inferred = {'youtube.com':'YT','youtu.be':'YT','instagram.com':'Instagram','linkedin.com':'LinkedIn'}[host];
  const platform = raw ? platforms.get(key(raw)) : inferred;
  if (raw && !platform || inferred && inferred!==platform) throw Error('Check Platform and SM Link');
  if (!name && !link) throw Error('Name or SM Link required');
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
    fields.status=key(status)==='live' ? 'content_live' : statuses.find(s=>key(s)===key(status));
    if (!fields.status) throw Error('Unknown Status');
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
    if (!Number.isInteger(number) || number<min || number>2147483647) throw Error('Invalid '+field);
    fields[field]=number;
  }
  return { name, platform, link, fields };
}

async function importRows(client,campaign,rows,date1904) {
  const people=(await client.query('SELECT id,name,platform,platform_link FROM influencers')).rows;
  const result={added:0,updated:0,skipped:0,errors:[]};
  const seen=new Set();
  for (const row of rows) {
    await client.query('SAVEPOINT import_row');
    try {
      const {name,platform,link,fields}=parseRow(row,date1904);
      const linked=link ? people.filter(p=>profileKey(p.platform_link,p.platform)===profileKey(link)) : [];
      const matches=linked.length ? linked : people.filter(p=>name && nameKey(p.name)===nameKey(name) && (!platform || platformKey(p.platform)===platform));
      if (matches.length>1) throw Error('Multiple matches — supply a unique SM Link');
      let person=matches[0];
      if (person && ((platform && person.platform && platformKey(person.platform)!==platform) || (link && person.platform_link && profileKey(person.platform_link,person.platform)!==profileKey(link))))
        throw Error('Profile conflicts with SM Link or Platform');
      if (!person) {
        if (!name || !platform || !link) throw Error('New profile needs Name, Platform and SM Link');
        person=(await client.query('INSERT INTO influencers (name,platform,platform_link) VALUES ($1,$2,$3) RETURNING id,name,platform,platform_link',[name,platform,link])).rows[0];
      }
      if (seen.has(person.id)) throw Error('Duplicate in spreadsheet');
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
      result.errors.push({row:row.__rowNum__+1,message:error.code?'Check field sizes and values':error.message});
    }
    await client.query('RELEASE SAVEPOINT import_row');
  }
  return result;
}
module.exports={parseRow,importRows,readRows};
