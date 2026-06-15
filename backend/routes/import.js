const router = require('express').Router();
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db');
const auth = require('../middleware/auth');

router.use(auth);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Column name aliases — maps your spreadsheet headers to our DB fields
const COL_MAP = {
  'name': 'name', 'influencer name': 'name', 'full name': 'name',
  'instagram': 'ig_handle', 'ig handle': 'ig_handle', 'instagram handle': 'ig_handle', 'ig': 'ig_handle',
  'instagram url': 'ig_url', 'ig url': 'ig_url',
  'youtube': 'yt_channel', 'youtube channel': 'yt_channel', 'yt': 'yt_channel',
  'youtube url': 'yt_url', 'yt url': 'yt_url',
  'linkedin': 'li_handle', 'linkedin handle': 'li_handle', 'li': 'li_handle',
  'niche': 'niche', 'category': 'niche', 'genre': 'niche',
  'sub niche': 'sub_niche', 'sub-niche': 'sub_niche',
  'city': 'city', 'location': 'city',
  'language': 'language',
  'ig followers': 'ig_followers', 'instagram followers': 'ig_followers', 'followers': 'ig_followers',
  'ig avg likes': 'ig_avg_likes', 'avg likes': 'ig_avg_likes',
  'ig avg comments': 'ig_avg_comments', 'avg comments': 'ig_avg_comments',
  'engagement rate': 'ig_eng_rate', 'eng rate': 'ig_eng_rate', 'engagement': 'ig_eng_rate',
  'yt subscribers': 'yt_subscribers', 'youtube subscribers': 'yt_subscribers', 'subscribers': 'yt_subscribers',
  'yt avg views': 'yt_avg_views', 'avg views': 'yt_avg_views',
  'li followers': 'li_followers', 'linkedin followers': 'li_followers',
  'rate reel': 'rate_ig_reel', 'reel rate': 'rate_ig_reel', 'ig reel rate': 'rate_ig_reel',
  'rate post': 'rate_ig_post', 'post rate': 'rate_ig_post', 'ig post rate': 'rate_ig_post',
  'rate story': 'rate_ig_story', 'story rate': 'rate_ig_story',
  'rate yt video': 'rate_yt_video', 'youtube rate': 'rate_yt_video', 'yt video rate': 'rate_yt_video',
  'rate yt short': 'rate_yt_short',
  'rate li post': 'rate_li_post', 'linkedin rate': 'rate_li_post',
  'manager': 'manager_name', 'manager name': 'manager_name',
  'manager email': 'manager_email',
  'manager phone': 'manager_phone', 'manager contact': 'manager_phone',
  'agency': 'agency_name', 'agency name': 'agency_name',
  'status': 'status',
  'notes': 'notes', 'remarks': 'notes',
};

function normalizeHeader(h) {
  return h ? h.toString().toLowerCase().trim() : '';
}

function parseNum(v) {
  if (!v) return 0;
  const s = v.toString().replace(/[₹,\s]/g, '');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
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
      if (COL_MAP[norm]) mappedHeaders[h] = COL_MAP[norm];
      else unmapped.push(h);
    });

    // Preview first 5 rows
    const preview = raw.slice(0, 5).map(row => {
      const mapped = {};
      Object.entries(row).forEach(([k, v]) => {
        const dbField = mappedHeaders[k];
        if (dbField) mapped[dbField] = v;
      });
      return mapped;
    });

    res.json({ total_rows: raw.length, mapped_headers: mappedHeaders, unmapped_headers: unmapped, preview });
  } catch (err) { res.status(500).json({ error: err.message }); }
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
      if (COL_MAP[norm]) mappedHeaders[h] = COL_MAP[norm];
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
        // Upsert by ig_handle or name
        const existing = await db.query(
          `SELECT id FROM influencers WHERE (ig_handle=$1 AND ig_handle != '') OR name ILIKE $2`,
          [f.ig_handle || '', f.name]
        );

        const numFields = ['ig_followers','ig_avg_likes','ig_avg_comments','yt_subscribers','yt_avg_views','li_followers',
          'rate_ig_reel','rate_ig_post','rate_ig_story','rate_yt_video','rate_yt_short','rate_li_post'];
        numFields.forEach(field => { if (f[field] !== undefined) f[field] = parseNum(f[field]); });

        if (existing.rows.length) {
          await db.query(
            `UPDATE influencers SET name=$1, ig_handle=COALESCE(NULLIF($2,''),ig_handle),
              niche=COALESCE(NULLIF($3,''),niche), ig_followers=COALESCE(NULLIF($4,0),ig_followers),
              yt_subscribers=COALESCE(NULLIF($5,0),yt_subscribers), li_followers=COALESCE(NULLIF($6,0),li_followers),
              ig_eng_rate=COALESCE(NULLIF($7,0),ig_eng_rate),
              rate_ig_reel=COALESCE(NULLIF($8,0),rate_ig_reel), rate_ig_post=COALESCE(NULLIF($9,0),rate_ig_post),
              manager_name=COALESCE(NULLIF($10,''),manager_name), status=COALESCE(NULLIF($11,''),status),
              notes=COALESCE(NULLIF($12,''),notes)
             WHERE id=$13`,
            [f.name, f.ig_handle||'', f.niche||'', f.ig_followers||0, f.yt_subscribers||0,
             f.li_followers||0, f.ig_eng_rate||0, f.rate_ig_reel||0, f.rate_ig_post||0,
             f.manager_name||'', f.status||'', f.notes||'', existing.rows[0].id]
          );
          updated++;
        } else {
          await db.query(
            `INSERT INTO influencers (name, ig_handle, yt_channel, li_handle, niche, city, language,
              ig_followers, ig_avg_likes, ig_avg_comments, ig_eng_rate, yt_subscribers, yt_avg_views,
              li_followers, rate_ig_reel, rate_ig_post, rate_ig_story, rate_yt_video, rate_li_post,
              manager_name, manager_email, manager_phone, agency_name, status, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
            [f.name, f.ig_handle||'', f.yt_channel||'', f.li_handle||'', f.niche||'', f.city||'', f.language||'',
             f.ig_followers||0, f.ig_avg_likes||0, f.ig_avg_comments||0, f.ig_eng_rate||0,
             f.yt_subscribers||0, f.yt_avg_views||0, f.li_followers||0,
             f.rate_ig_reel||0, f.rate_ig_post||0, f.rate_ig_story||0, f.rate_yt_video||0, f.rate_li_post||0,
             f.manager_name||'', f.manager_email||'', f.manager_phone||'', f.agency_name||'',
             f.status||'active', f.notes||'']
          );
          inserted++;
        }
      } catch (rowErr) {
        errors.push({ row: i + 2, error: rowErr.message });
      }
    }

    await db.query(`INSERT INTO activity_log (user_id, entity_type, action, changes) VALUES ($1,'influencer','imported',$2)`,
      [req.user.id, JSON.stringify({ inserted, updated, errors: errors.length })]);

    res.json({ inserted, updated, errors, total: raw.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
