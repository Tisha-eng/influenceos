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

  // --- Rate / price ---
  // First try to find an explicitly labelled amount (₹, INR, cost, rate, price)
  const explicitRate = sNoPhone.match(/(?:₹|rs\.?\s*|inr\s*|rate[:\s]+|cost[:\s]+|price[:\s]+)([\d,]+\.?\d*\s*[KkMm]?)/i);
  if (explicitRate) {
    const n = parseNum(explicitRate[1]);
    if (n >= 100) extracted.rate = n;
  }
  // Fallback: any K/M-suffixed number, or bare 4-7 digit number (rates; phone already stripped)
  if (!extracted.rate) {
    const allNums = [...sNoPhone.matchAll(/([\d,]+\.?\d*\s*[KkMm])/gi)].map(m => parseNum(m[1]));
    const plainNums = [...sNoPhone.matchAll(/\b(\d{4,7})\b/g)].map(m => parseNum(m[1]));
    const candidate = [...allNums, ...plainNums].find(n => n >= 1000);
    if (candidate) extracted.rate = candidate;
  }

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
    if (!f.rate && fromNotes.rate) f.rate = fromNotes.rate;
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

// POST /api/import/preview — returns parsed rows without saving
router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });
    if (!raw.length) return res.status(400).json({ error: 'Spreadsheet is empty' });

    // Map headers
    const headers = Object.keys(raw[0]);
    const mappedHeaders = {};
    const unmapped = [];
    headers.forEach(h => {
      const norm = normalizeHeader(h);
      const dbField = COL_MAP[norm] || fuzzyMapHeader(norm);
      if (dbField) mappedHeaders[h] = dbField;
      else unmapped.push(h);
    });

    // Preview first 5 rows (apply same normalizations as actual import)
    const preview = raw.slice(0, 5).map(row => {
      const mapped = {};
      Object.entries(row).forEach(([k, v]) => {
        const dbField = mappedHeaders[k];
        if (!dbField) return;
        if (['followers', 'avg_views', 'rate'].includes(dbField)) mapped[dbField] = parseNum(v);
        else if (dbField === 'platform') mapped[dbField] = normalizePlatform(v);
        else if (dbField === 'category') mapped[dbField] = normalizeCategory(v);
        else mapped[dbField] = v;
      });
      return fillInferred(mapped);
    });

    res.json({ total_rows: raw.length, mapped_headers: mappedHeaders, unmapped_headers: unmapped, preview });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/import/influencers — actually import
router.post('/influencers', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });

    const headers = Object.keys(raw[0]);
    const mappedHeaders = {};
    headers.forEach(h => {
      const norm = normalizeHeader(h);
      const dbField = COL_MAP[norm] || fuzzyMapHeader(norm);
      if (dbField) mappedHeaders[h] = dbField;
    });

    let inserted = 0, updated = 0, errors = [];

    for (let i = 0; i < raw.length; i++) {
      const row = raw[i];
      const f = {};
      Object.entries(row).forEach(([k, v]) => {
        const dbField = mappedHeaders[k];
        if (dbField) f[dbField] = v;
      });

      if (!f.name) { errors.push({ row: i + 2, error: 'Missing name' }); continue; }

      try {
        const numFields = ['followers', 'avg_views', 'rate'];
        numFields.forEach(field => { if (f[field] !== undefined) f[field] = parseNum(f[field]); });
        if (f.platform !== undefined) f.platform = normalizePlatform(f.platform);
        if (f.category !== undefined) f.category = normalizeCategory(f.category);
        fillInferred(f);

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
             f.followers||0, f.region||null, f.avg_views||0, f.rate||0, f.deliverables||null,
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

    res.json({ inserted, updated, errors, total: raw.length });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
