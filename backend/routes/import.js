const router = require('express').Router();
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db');
const auth = require('../middleware/auth');
const { createHash } = require('node:crypto');
const { classifyProfile, planRosterRows } = require('../creatorProfile');

router.use(auth);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Column name aliases — maps your spreadsheet headers to our DB fields
const COL_MAP = {
  // Name
  'name': 'name', 'influencer name': 'name', 'full name': 'name',
  // Category / tier
  'category': 'category', 'tier': 'category',
  // Domain / niche
  'domain': 'domain', 'niche': 'domain', 'genre': 'domain', "domain's tg": 'domain',
  // Platform
  'platform': 'platform', 'sm platform': 'platform',
  // Platform link — "SM Link", "Profile", "Link" are all common in real sheets
  'platform link': 'platform_link', 'sm link': 'platform_link',
  'profile link': 'platform_link', 'profile': 'platform_link',
  'link': 'platform_link', 'url': 'platform_link',
  // Followers — sheets often add a "(in count)" variant
  'followers': 'followers', 'followers (in count)': 'followers',
  'subscribers': 'followers', 'subscribers/followers': 'followers',
  // Region
  'region': 'region', 'city': 'region', 'location': 'region',
  // Average views
  'average views': 'avg_views', 'avg views': 'avg_views', 'avg. views': 'avg_views',
  // Rate — "cost", "commercials" are common in real sheets
  'rate': 'rate', 'rates': 'rate', 'price': 'rate',
  'cost': 'rate', 'cost for online session': 'rate',
  'commercials': 'rate', 'commercials (inr)': 'rate',
  // Deliverables
  'deliverables': 'deliverables', 'deliverable': 'deliverables',
  // Phone
  'phone number': 'phone_number', 'phone': 'phone_number', 'contact': 'phone_number', 'mobile number': 'phone_number', 'mobile': 'phone_number',
  'manager phone': 'manager_phone', 'manager contact': 'manager_phone',
  // Language / notes
  'language': 'language',
  'notes': 'notes', 'remarks': 'notes',
};

function normalizeHeader(h) {
  return h ? h.toString().toLowerCase().trim() : '';
}

// Fuzzy-match a header against existing COL_MAP keys.
// Returns the mapped DB field if any COL_MAP key is fully contained
// within the header string (longest match wins), otherwise null.
function fuzzyMapHeader(norm) {
  if (!norm) return null;
  let best = null;
  let bestLen = 0;
  for (const key of Object.keys(COL_MAP)) {
    if (norm.includes(key) && key.length > bestLen) {
      best = COL_MAP[key];
      bestLen = key.length;
    }
  }
  return best;
}

function parseNum(v) {
  if (!v) return 0;
  const s = v.toString().trim().replace(/[₹,]/g, '');
  // Handle K / M / B suffixes (e.g. "1.2M", "413K", "4.8 M")
  const m = s.match(/^([\d.]+)\s*([KkMmBb]?)$/);
  if (m) {
    let n = parseFloat(m[1]);
    const suffix = m[2].toUpperCase();
    if (suffix === 'K') n *= 1_000;
    else if (suffix === 'M') n *= 1_000_000;
    else if (suffix === 'B') n *= 1_000_000_000;
    return Math.round(n);
  }
  const n = parseFloat(s);
  return isNaN(n) ? 0 : Math.round(n);
}

// Normalise platform value to the DB enum: YT | Instagram | LinkedIn
function normalizePlatform(v) {
  if (!v) return null;
  const s = v.toString().trim().toLowerCase();
  if (s === 'yt' || s === 'youtube' || s === 'you tube') return 'YT';
  if (s === 'insta' || s === 'instagram' || s === 'ig') return 'Instagram';
  if (s === 'linkedin' || s === 'li') return 'LinkedIn';
  return v.toString().trim(); // pass through unknown values
}

// Derive category tier from follower count
function categoryFromFollowers(followers) {
  if (!followers || followers <= 0) return null;
  if (followers < 10_000) return 'nano';
  if (followers < 100_000) return 'micro';
  if (followers < 1_000_000) return 'macro';
  return 'mega';
}

// Parse a notes/remarks string and extract structured field values.
// Only fills fields that are still blank — never overwrites explicit data.
function extractFromNotes(notes) {
  if (!notes) return {};
  const s = notes.toString();
  const extracted = {};

  // --- Phone number (extract first so we can exclude from rate detection) ---
  const phoneMatch = s.match(/(?:\+91[\s-]?)?[6-9]\d{9}/);
  if (phoneMatch) extracted.phone_number = phoneMatch[0].replace(/\s|-/g, '');
  // Strip phone digits so they don't pollute rate/follower extraction
  const sNoPhone = phoneMatch ? s.replace(phoneMatch[0], '') : s;

  // --- Deliverables ---
  const deliverablePattern = /\d+\s*(?:insta\s*)?(?:reel|story|stories|post|short|video|yt\s*(?:long\s*)?video|yt\s*short|youtube\s*video)s?(?:\s*\+\s*\d*\s*(?:reel|story|stories|post|short|video|yt\s*short)s?)*/gi;
  const delivMatch = s.match(deliverablePattern);
  if (delivMatch) extracted.deliverables = delivMatch.join(' + ').trim();

  // --- Platform (if mentioned explicitly in notes) ---
  if (!extracted.platform) {
    if (/\binstagram\b|\binsta\b|\big\b/i.test(s)) extracted.platform = 'Instagram';
    else if (/\byoutube\b|\byt\b/i.test(s)) extracted.platform = 'YT';
    else if (/\blinkedin\b/i.test(s)) extracted.platform = 'LinkedIn';
  }

  return extracted;
}

// Fill in blank fields by inferring from other available data in the row
function fillInferred(f) {
  // A valid profile is stronger platform evidence than unstructured Notes.
  if (!f.platform && f.platform_link) f.platform = classifyProfile(f.platform_link)?.platform;
  // Extract structured data buried in the notes field
  if (f.notes) {
    const fromNotes = extractFromNotes(f.notes);
    if (!f.deliverables && fromNotes.deliverables) f.deliverables = fromNotes.deliverables;
    if (!f.phone_number && fromNotes.phone_number) f.phone_number = fromNotes.phone_number;
    if (!f.platform && fromNotes.platform) f.platform = fromNotes.platform;
  }
  // Derive category from followers if not provided
  if (!f.category && f.followers) {
    f.category = categoryFromFollowers(f.followers);
  }
  return f;
}

// Normalise category value to the DB enum: nano | micro | macro | mega
function normalizeCategory(v) {
  if (!v) return null;
  const s = v.toString().trim().toLowerCase();
  if (s === 'nano') return 'nano';
  if (s === 'micro') return 'micro';
  if (s === 'macro') return 'macro';
  if (s === 'mega') return 'mega';
  // Derive from follower count if a number was accidentally put in category column
  const n = parseNum(v);
  if (n > 0) {
    if (n < 10_000) return 'nano';
    if (n < 100_000) return 'micro';
    if (n < 1_000_000) return 'macro';
    return 'mega';
  }
  return null;
}

// A master rate is an explicit positive INR amount, not a guessed metric or year.
// Do not use the permissive followers/views parser for commercial values.
function parseRate(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const source = String(v).trim().replace(/^(?:₹|INR\s*|Rs\.?\s*)/i, '').trim();
  // Accept Indian and western comma grouping, decimals with K/M suffixes.
  const match = source.match(/^((?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?)\s*([KM])?$/i);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, '')) * ({ K: 1000, M: 1000000 }[match[2]?.toUpperCase()] || 1);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 2147483647 ? amount : null;
}

// Notes may have many meanings. A currency/price-labelled number is only a
// suggestion for review, never a database value.
function noteSuggestion(v) {
  const match = String(v || '').match(/(?:₹|\b(?:rs\.?|inr|rate|cost|price)\s*[:=]?\s*)([\d,]+(?:\.\d+)?(?:\s*[KM]\b)?)/i);
  return match ? parseRate(match[1]) : null;
}

// Metrics are nonnegative counts. Do not turn blank/unparseable values into zero.
function parseMetric(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const match = String(v).trim().match(/^((?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?)\s*([KMB])?$/i);
  if (!match) return null;
  const [whole, fraction = ''] = match[1].replace(/,/g, '').split('.');
  const factor = { K: 1000n, M: 1000000n, B: 1000000000n }[match[2]?.toUpperCase()] || 1n;
  // Integer arithmetic avoids rounding a fractional count down to a false zero.
  if (whole.length + fraction.length > 32) return null;
  const numerator = BigInt(whole + fraction) * factor;
  const denominator = 10n ** BigInt(fraction.length);
  if (numerator % denominator !== 0n || numerator / denominator > 2147483647n) return null;
  return Number(numerator / denominator);
}
const SENSITIVE_FIELDS = new Set(['rate', 'platform_link', 'followers', 'avg_views']);
function prepareRows(raw, choices = {}) {
  const candidates = Object.create(null), mapped = Object.create(null);
  const unmapped = [], collisions = [], skipped = [];
  for (const h of Object.keys(raw[0])) {
    const norm = normalizeHeader(h);
    const exact = Object.hasOwn(COL_MAP, norm) ? COL_MAP[norm] : undefined;
    // Rate-like fuzzy matches (e.g. engagement rate) are not valid rate columns.
    // SheetJS suffixes duplicate column labels with _1, _2 etc.
    const plain = norm.replace(/_\d+$/, '');
    const duplicateAlias = Object.hasOwn(COL_MAP, plain) ? COL_MAP[plain] : undefined;
    const field = exact || duplicateAlias || fuzzyMapHeader(norm);
    if (!field || (field === 'rate' && exact !== 'rate' && duplicateAlias !== 'rate')) { unmapped.push(h); continue; }
    (candidates[field] ||= []).push(h);
  }
  for (const [field, headers] of Object.entries(candidates)) {
    if (SENSITIVE_FIELDS.has(field) && headers.length > 1) {
      const choice = Object.hasOwn(choices, field) ? choices[field] : undefined;
      const resolved = choice === null || headers.includes(choice);
      const examples = Object.fromEntries(headers.map(h => [h, raw.slice(0, 5).map(row => String(row[h] ?? '').trim().slice(0, 100)).filter(Boolean).slice(0, 3)]));
      collisions.push({ field, headers, resolved, examples, selected: resolved ? choice : undefined });
      for (const h of headers) {
        if (resolved && choice === h) mapped[h] = field;
        else skipped.push(h);
      }
    } else {
      // Preserve prior mapping behavior for unrelated fields.
      for (const h of headers) mapped[h] = field;
    }
  }
  const issues = [], issueCounts = {};
  function issue(row, code, message) {
    issueCounts[code] = (issueCounts[code] || 0) + 1;
    if (issues.length < 100) issues.push({ row, code, message });
  }
  const rows = raw.map((row, i) => {
    const f = {};
    const number = row.__rowNum__ !== undefined ? row.__rowNum__ + 1 : i + 2;
    for (const [k, v] of Object.entries(row)) {
      const field = mapped[k];
      if (!field) continue;
      if (field === 'rate') {
        const amount = parseRate(v);
        if (amount !== null) f.rate = amount;
        else issue(number, 'rate_skipped', 'Explicit rate is blank, zero or invalid; existing rate will be preserved.');
      } else if (field === 'platform_link') {
        const link = String(v ?? '').trim();
        if (!link) {
          issue(number, 'profile_link_skipped', 'Profile link is blank; the row needs identity review.');
        } else {
          // Keep the original input for review; profile purpose and declared
          // platform are validated together after all source columns are mapped.
          f.platform_link = link;
        }
      } else if (['followers', 'avg_views'].includes(field)) {
        const amount = parseMetric(v);
        if (amount !== null) f[field] = amount;
        else if (String(v ?? '').trim()) issue(number, 'metric_skipped', 'Invalid ' + (field === 'followers' ? 'follower count' : 'average views') + '; saved count will be preserved.');
      }
      else if (field === 'platform') f.platform = normalizePlatform(v);
      else if (field === 'category') f.category = normalizeCategory(v);
      else f[field] = v;
    }
    if (!f.name) issue(number, 'missing_name', 'Missing name; row will be skipped.');
    if (f.rate === undefined && f.notes && /\d/.test(String(f.notes))) {
      const amount = noteSuggestion(f.notes);
      issue(number, 'notes_rate_not_imported', amount !== null
        ? 'Notes price suggestion ₹' + amount + ' (not imported; confirm separately).'
        : 'Numbers in Notes are not imported as rates.');
    }
    return fillInferred(f);
  });
  return { rows, mapped_headers: mapped, unmapped_headers: unmapped, collisions,
    skipped_headers: skipped, issues, issue_counts: issueCounts };
}

function readChoices(req) {
  if (req.body?.mapping === undefined) return {};
  try {
    const choices = JSON.parse(req.body.mapping);
    if (!choices || typeof choices !== 'object' || Array.isArray(choices) ||
       Object.entries(choices).some(([key, value]) => !SENSITIVE_FIELDS.has(key) ||
         (value !== null && typeof value !== 'string'))) return null;
    return choices;
  } catch { return null; }
}

function readRows(req) {
  const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
}

// Match only against claimed profile addresses, not provider-verified identities.
// Use the same plan for preview and commit. A changed profile or saved row
// invalidates the preview rather than applying updates to stale data.
const ROSTER_FIELDS = 'id,name,category,domain,platform,platform_link,followers,region,avg_views,instagram_account_id,instagram_followers_meta,instagram_views_meta,archived_at,rate,deliverables,phone_number,manager_phone,language,notes';
async function prepareIdentity(queryable, req, prepared, choices, raw) {
  const people = (await queryable.query('SELECT '+ROSTER_FIELDS+' FROM influencers')).rows;
  const plan = planRosterRows(prepared.rows,people);
  const identity_summary={new:0,update:0,review:0}, identityIssues=[], zero_overwrites=[];
  plan.forEach((decision,i)=>{
    identity_summary[decision.status]++;
    if(decision.status==='update'){
      for(const field of ['followers','avg_views']){
        if(prepared.rows[i][field]===0 && decision.person[field]>0){
          zero_overwrites.push({key:i+':'+field,index:i,row:raw[i].__rowNum__!==undefined?raw[i].__rowNum__+1:i+2,
            field,previous:decision.person[field],name:decision.person.name,platform:decision.person.platform,
            profile:decision.person.platform_link});
        }
      }
    }
    if(decision.status==='review'){
      prepared.issue_counts.identity_review=(prepared.issue_counts.identity_review||0)+1;
      if(identityIssues.length<100)identityIssues.push({row:raw[i].__rowNum__!==undefined?raw[i].__rowNum__+1:i+2,code:'identity_review',message:decision.message});
    }
  });
  prepared.issues=[...identityIssues,...prepared.issues].slice(0,100);
  const preview_token=createHash('sha256')
    .update(req.file.buffer)
    .update(JSON.stringify(Object.entries(choices).sort(([a],[b])=>a.localeCompare(b))))
    .update(JSON.stringify(plan)).update(JSON.stringify(zero_overwrites)).digest('hex');
  return {plan,identity_summary,preview_token,zero_overwrites};
}

// POST /api/import/preview — returns parsed rows and identity decisions without saving
router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const raw = readRows(req);
    if (!raw.length) return res.status(400).json({ error: 'Spreadsheet is empty' });
    const choices = readChoices(req);
    if (!choices) return res.status(400).json({ error: 'Invalid column selection' });
    const prepared=prepareRows(raw,choices);
    const {plan,identity_summary,preview_token,zero_overwrites}=await prepareIdentity(db,req,prepared,choices,raw);
    const { rows, ...mapping }=prepared;
    res.json({ total_rows:raw.length,...mapping,identity_summary,preview_token,zero_overwrites,
      preview:rows.slice(0,5).map((row,i)=>({...row,identity_status:plan[i].status,
        identity_note:plan[i].status==='review'?plan[i].message:undefined})) });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/import/influencers — require a current preview and only write unambiguous rows
router.post('/influencers', upload.single('file'), async (req, res) => {
  let client;
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const raw = readRows(req);
    if (!raw.length) return res.status(400).json({ error: 'Spreadsheet is empty' });
    const choices = readChoices(req);
    if (!choices) return res.status(400).json({ error: 'Invalid column selection' });
    const prepared = prepareRows(raw, choices);
    if (prepared.collisions.some(c => !c.resolved))
      return res.status(400).json({ error: 'Choose or skip each conflicting source column in preview before importing.' });
    if(!/^[a-f0-9]{64}$/.test(req.body?.preview_token||''))
      return res.status(409).json({error:'Preview the file again before importing.'});

    client=await db.getClient();
    await client.query('BEGIN');
    // Same short-lived roster lock used by campaign import. No external calls.
    await client.query('LOCK TABLE influencers IN SHARE ROW EXCLUSIVE MODE');
    const {plan,identity_summary,preview_token,zero_overwrites}=await prepareIdentity(client,req,prepared,choices,raw);
    if(preview_token!==req.body.preview_token){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'The file, profile matches, or saved values changed. Preview again.'});
    }
    // The full-file review is separate from the first-five-row sample.
    // Require an exact choice for every saved positive value becoming zero,
    // even when the operator chooses to preserve it. Old clients cannot bypass it.
    let zeroDecisions;
    try { zeroDecisions=JSON.parse(req.body.zero_decisions ?? '{}'); } catch {}
    const expectedKeys=new Set(zero_overwrites.map(item=>item.key));
    if(!zeroDecisions || typeof zeroDecisions!=='object' || Array.isArray(zeroDecisions) ||
       Object.keys(zeroDecisions).length!==expectedKeys.size ||
       Object.entries(zeroDecisions).some(([key,choice])=>!expectedKeys.has(key)||!['preserve','replace'].includes(choice))){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Review every existing positive count that would be replaced by zero before importing.'});
    }
    let zero_replaced=0,zero_preserved=0;
    for(const item of zero_overwrites){
      if(zeroDecisions[item.key]==='preserve'){
        prepared.rows[item.index][item.field]=null;
        zero_preserved++;
      }
      // Actual successful replacement counts are recorded after the row writes.
    }
    let inserted=0,updated=0,errors=[];
    const approvedByIndex=new Map();
    for(const item of zero_overwrites)if(zeroDecisions[item.key]==='replace')approvedByIndex.set(item.index,(approvedByIndex.get(item.index)||0)+1);

    for(let i=0;i<raw.length;i++){
      const f=prepared.rows[i],decision=plan[i], rowNumber=raw[i].__rowNum__!==undefined?raw[i].__rowNum__+1:i+2;
      if(decision.status==='review'){
        errors.push({row:rowNumber,error:decision.message});continue;
      }
      const {profile,person}=decision;
      await client.query('SAVEPOINT master_import_row');
      try{
        if(decision.status==='update'){
          // Preserve the existing claimed name and URL representation. A
          // spreadsheet is not permission to rebind an existing creator.
          await client.query(
            `UPDATE influencers SET category=COALESCE(NULLIF($1,''),category),
              domain=COALESCE(NULLIF($2,''),domain),
              followers=COALESCE($3,followers),
              instagram_followers_meta=CASE WHEN $3::integer IS NOT NULL THEN NULL ELSE instagram_followers_meta END,
              region=COALESCE(NULLIF($4,''),region),
              avg_views=COALESCE($5,avg_views),
              instagram_views_meta=CASE WHEN $5::integer IS NOT NULL THEN NULL ELSE instagram_views_meta END,
              rate=COALESCE(NULLIF($6,0),rate),
              deliverables=COALESCE(NULLIF($7,''),deliverables),
              phone_number=COALESCE(NULLIF($8,''),phone_number),
              manager_phone=COALESCE(NULLIF($9,''),manager_phone),
              language=COALESCE(NULLIF($10,''),language),
              notes=COALESCE(NULLIF($11,''),notes)
             WHERE id=$12`,
            [f.category||'',f.domain||'',f.followers??null,f.region||'',f.avg_views??null,
             f.rate||0,f.deliverables||'',f.phone_number||'',f.manager_phone||'',
             f.language||'',f.notes||'',person.id]);
          updated++;
          zero_replaced+=approvedByIndex.get(i)||0;
        }else{
          await client.query(
            `INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region,
              avg_views, rate, deliverables, phone_number, manager_phone, language, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [f.name,f.category||null,f.domain||null,profile.platform,profile.url,
             f.followers??null,f.region||null,f.avg_views??null,f.rate??null,f.deliverables||null,
             f.phone_number||null,f.manager_phone||null,f.language||null,f.notes||null]);
          inserted++;
        }
      }catch(rowErr){
        await client.query('ROLLBACK TO SAVEPOINT master_import_row');
        if(!rowErr.code || !/^(22|23)/.test(rowErr.code))throw rowErr;
        errors.push({row:rowNumber,error:'Unable to import this row. Check field sizes and values.'});
      }
      await client.query('RELEASE SAVEPOINT master_import_row');
    }
    if(inserted||updated)await client.query(`INSERT INTO activity_log (user_id, entity_type, action, changes) VALUES ($1,'influencer','imported',$2)`,
      [req.user.id,JSON.stringify({inserted,updated,errors:errors.length,zero_replaced,zero_preserved})]);
    await client.query('COMMIT');
    res.json({inserted,updated,errors,zero_replaced,zero_preserved,total:raw.length,identity_summary,issues:prepared.issues,issue_counts:prepared.issue_counts,skipped_headers:prepared.skipped_headers});
  } catch(err){
    if(client)try{await client.query('ROLLBACK');}catch{}
    res.status(500).json({error:'Internal server error'});
  } finally {client?.release();}
});

module.exports = router;
