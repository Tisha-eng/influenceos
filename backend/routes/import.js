const router = require('express').Router();
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db');
const auth = require('../middleware/auth');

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

// Infer platform from a profile URL when no platform column is present
function inferPlatformFromUrl(url) {
  if (!url) return null;
  const s = url.toString().toLowerCase();
  if (s.includes('instagram.com')) return 'Instagram';
  if (s.includes('youtube.com') || s.includes('youtu.be')) return 'YT';
  if (s.includes('linkedin.com')) return 'LinkedIn';
  return null;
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
  // Extract structured data buried in the notes field
  if (f.notes) {
    const fromNotes = extractFromNotes(f.notes);
    if (!f.deliverables && fromNotes.deliverables) f.deliverables = fromNotes.deliverables;
    if (!f.phone_number && fromNotes.phone_number) f.phone_number = fromNotes.phone_number;
    if (!f.platform && fromNotes.platform) f.platform = fromNotes.platform;
  }
  // Derive platform from profile link if still not set
  if (!f.platform && f.platform_link) {
    f.platform = inferPlatformFromUrl(f.platform_link);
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

const SENSITIVE_FIELDS = new Set(['rate', 'platform_link']);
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
          issue(number, 'profile_link_skipped', 'Profile link is blank; existing profile link will be preserved.');
        } else {
          try {
            const url = new URL(link);
            if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password || /\s/.test(link) || link.length > 500) throw Error('invalid');
            f.platform_link = link;
          } catch {
            issue(number, 'profile_link_skipped', 'Profile link is invalid; enter an absolute HTTP(S) URL. Existing profile link will be preserved.');
          }
        }
      } else if (['followers', 'avg_views'].includes(field)) f[field] = parseNum(v);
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

// POST /api/import/preview — returns parsed rows without saving
router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const raw = readRows(req);
    if (!raw.length) return res.status(400).json({ error: 'Spreadsheet is empty' });
    const choices = readChoices(req);
    if (!choices) return res.status(400).json({ error: 'Invalid column selection' });
    const { rows, ...mapping } = prepareRows(raw, choices);
    res.json({ total_rows: raw.length, ...mapping, preview: rows.slice(0, 5) });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/import/influencers — actually import using the same mapping and validation
router.post('/influencers', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const raw = readRows(req);
    if (!raw.length) return res.status(400).json({ error: 'Spreadsheet is empty' });
    const choices = readChoices(req);
    if (!choices) return res.status(400).json({ error: 'Invalid column selection' });
    const prepared = prepareRows(raw, choices);
    if (prepared.collisions.some(c => !c.resolved))
      return res.status(400).json({ error: 'Choose or skip each conflicting rate and profile-link column in preview before importing.' });

    let inserted = 0, updated = 0, errors = [];

    for (let i = 0; i < raw.length; i++) {
      const f = prepared.rows[i];
      if (!f.name) { errors.push({ row: i + 2, error: 'Missing name' }); continue; }

      try {
        // Upsert by (name, platform) — an influencer can have one row per platform.
        // Match on IS NOT DISTINCT FROM so NULL platform matches NULL correctly.
        const existing = await db.query(
          `SELECT id FROM influencers WHERE name ILIKE $1 AND platform IS NOT DISTINCT FROM $2`,
          [f.name, f.platform || null]
        );

        if (existing.rows.length) {
          await db.query(
            `UPDATE influencers SET name=$1,
              category=COALESCE(NULLIF($2,''),category),
              domain=COALESCE(NULLIF($3,''),domain),
              platform=COALESCE($4,platform),
              platform_link=COALESCE(NULLIF($5,''),platform_link),
              followers=COALESCE(NULLIF($6,0),followers),
              region=COALESCE(NULLIF($7,''),region),
              avg_views=COALESCE(NULLIF($8,0),avg_views),
              rate=COALESCE(NULLIF($9,0),rate),
              deliverables=COALESCE(NULLIF($10,''),deliverables),
              phone_number=COALESCE(NULLIF($11,''),phone_number),
              manager_phone=COALESCE(NULLIF($12,''),manager_phone),
              language=COALESCE(NULLIF($13,''),language),
              notes=COALESCE(NULLIF($14,''),notes)
             WHERE id=$15`,
            [f.name, f.category||'', f.domain||'', f.platform||null, f.platform_link||'',
             f.followers||0, f.region||'', f.avg_views||0, f.rate||0, f.deliverables||'',
             f.phone_number||'', f.manager_phone||'', f.language||'', f.notes||'',
             existing.rows[0].id]
          );
          updated++;
        } else {
          await db.query(
            `INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region,
              avg_views, rate, deliverables, phone_number, manager_phone, language, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [f.name, f.category||null, f.domain||null, f.platform||null, f.platform_link||null,
             f.followers||0, f.region||null, f.avg_views||0, f.rate ?? null, f.deliverables||null,
             f.phone_number||null, f.manager_phone||null, f.language||null, f.notes||null]
          );
          inserted++;
        }
      } catch (rowErr) {
        errors.push({ row: i + 2, error: 'Unable to import this row. Check field sizes and values.' });
      }
    }

    await db.query(`INSERT INTO activity_log (user_id, entity_type, action, changes) VALUES ($1,'influencer','imported',$2)`,
      [req.user.id, JSON.stringify({ inserted, updated, errors: errors.length })]);

    res.json({ inserted, updated, errors, total: raw.length, issues: prepared.issues, issue_counts: prepared.issue_counts, skipped_headers: prepared.skipped_headers });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
