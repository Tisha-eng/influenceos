const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');

router.use(auth);

// GET /api/influencers — list with filters
router.get('/', async (req, res) => {
  try {
    const { search, category, platform, region, sort = 'created_at', order = 'desc', page = 1, limit = 50 } = req.query;
    const conditions = [];
    const params = [];
    let p = 1;

    if (search) {
      conditions.push(`(name ILIKE $${p} OR domain ILIKE $${p})`);
      params.push(`%${search}%`); p++;
    }
    if (category) { conditions.push(`category ILIKE $${p}`); params.push(category); p++; }
    if (platform) { conditions.push(`platform ILIKE $${p}`); params.push(platform); p++; }
    if (region) { conditions.push(`region = $${p}`); params.push(region); p++; }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const allowedSort = ['name','followers','avg_views','rate','created_at'];
    const sortCol = allowedSort.includes(sort) ? sort : 'created_at';
    const sortDir = order === 'asc' ? 'ASC' : 'DESC';
    const offset = (parseInt(page) - 1) * parseInt(limit);

    const countResult = await db.query(`SELECT COUNT(*) FROM influencers ${where}`, params);
    const dataResult = await db.query(
      `SELECT * FROM influencers ${where} ORDER BY ${sortCol} ${sortDir}${sortCol === 'rate' ? ' NULLS LAST' : ''} LIMIT $${p} OFFSET $${p+1}`,
      [...params, parseInt(limit), offset]
    );

    res.json({ total: parseInt(countResult.rows[0].count), data: dataResult.rows, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/influencers/:id
router.get('/:id', async (req, res) => {
  try {
    const inf = await db.query('SELECT * FROM influencers WHERE id=$1', [req.params.id]);
    if (!inf.rows.length) return res.status(404).json({ error: 'Not found' });

    // campaigns this influencer is in
    const campaigns = await db.query(
      `SELECT c.id, c.name, c.status, ci.status as assignment_status, ci.agreed_rate, ci.live_url, ci.live_date
       FROM campaign_influencers ci JOIN campaigns c ON c.id = ci.campaign_id
       WHERE ci.influencer_id = $1 ORDER BY c.created_at DESC`, [req.params.id]
    );

    // payment history
    const payments = await db.query(
      `SELECT p.id, p.campaign_influencer_id, p.influencer_id, p.campaign_id, p.amount, p.status,
       p.due_date, p.paid_date, p.payment_method, p.invoice_number, p.notes, p.created_at,
       p.updated_at, p.invoice_filename, c.name as campaign_name FROM payments p
       LEFT JOIN campaigns c ON c.id = p.campaign_id
       WHERE p.influencer_id = $1 ORDER BY p.created_at DESC`, [req.params.id]
    );

    res.json({ ...inf.rows[0], campaigns: campaigns.rows, payments: payments.rows });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/influencers
router.post('/', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region,
        avg_views, rate, deliverables, phone_number, manager_phone, language, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [f.name, f.category, f.domain, f.platform, f.platform_link, f.followers||0, f.region,
       f.avg_views||0, f.rate||0, f.deliverables, f.phone_number, f.manager_phone, f.language, f.notes]
    );
    await db.query(`INSERT INTO activity_log (user_id, entity_type, entity_id, action) VALUES ($1,'influencer',$2,'created')`,
      [req.user.id, result.rows[0].id]);
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// PUT /api/influencers/:id
router.put('/:id', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `UPDATE influencers SET name=$1, category=$2, domain=$3, platform=$4, platform_link=$5,
        followers=$6, region=$7, avg_views=$8, rate=$9, deliverables=$10,
        phone_number=$11, manager_phone=$12, language=$13, notes=$14
       WHERE id=$15 RETURNING *`,
      [f.name, f.category, f.domain, f.platform, f.platform_link, f.followers||0, f.region,
       f.avg_views||0, f.rate||0, f.deliverables, f.phone_number, f.manager_phone, f.language, f.notes,
       req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    await db.query(`INSERT INTO activity_log (user_id, entity_type, entity_id, action, changes) VALUES ($1,'influencer',$2,'updated',$3)`,
      [req.user.id, req.params.id, JSON.stringify(f)]);
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// DELETE /api/influencers/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM influencers WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/influencers/meta/domains
router.get('/meta/domains', async (req, res) => {
  const result = await db.query(`SELECT DISTINCT domain FROM influencers WHERE domain IS NOT NULL ORDER BY domain`);
  res.json(result.rows.map(r => r.domain));
});

// Extract a YouTube channel identifier and type from a profile URL
function parseYouTubeUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    const path = u.pathname.replace(/\/$/, '');
    // /@handle or /handle starting with @
    const handleMatch = path.match(/^\/@?(.+)$/);
    if (path.startsWith('/@') || (u.hostname.includes('youtube') && path.match(/^\/@/))) {
      return { type: 'handle', value: `@${path.replace(/^\/@?/, '')}` };
    }
    // /channel/UCxxxxxx
    const channelMatch = path.match(/^\/channel\/(UC[\w-]+)/);
    if (channelMatch) return { type: 'id', value: channelMatch[1] };
    // /c/name or /user/name
    const cMatch = path.match(/^\/(?:c|user)\/(.+)/);
    if (cMatch) return { type: 'username', value: cMatch[1] };
    // bare handle after @
    if (path.match(/^\/@/)) return { type: 'handle', value: path.replace(/^\//, '') };
    // fallback: treat last path segment as handle
    const last = path.split('/').filter(Boolean).pop();
    if (last) return { type: 'handle', value: last.startsWith('@') ? last : `@${last}` };
  } catch {}
  return null;
}

// POST /api/influencers/:id/refresh-stats — fetch live stats from YouTube
router.post('/:id/refresh-stats', async (req, res) => {
  try {
    const row = await db.query('SELECT * FROM influencers WHERE id=$1', [req.params.id]);
    if (!row.rows.length) return res.status(404).json({ error: 'Not found' });
    const inf = row.rows[0];

    if (inf.platform === 'Instagram') {
      return res.json({ skipped: true, reason: 'instagram_oauth_required',
        message: 'Instagram requires the influencer to connect their own account via OAuth. Stats must be entered manually.' });
    }

    if (inf.platform !== 'YT') {
      return res.json({ skipped: true, reason: 'unsupported_platform',
        message: `Auto-refresh is not supported for ${inf.platform || 'this platform'}.` });
    }

    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'YOUTUBE_API_KEY not configured on the server' });

    const parsed = parseYouTubeUrl(inf.platform_link);
    if (!parsed) return res.status(400).json({ error: 'Could not parse YouTube channel URL' });

    // Build YouTube API request
    let ytUrl;
    const base = 'https://www.googleapis.com/youtube/v3/channels';
    const parts = 'part=statistics,contentDetails';
    if (parsed.type === 'handle') ytUrl = `${base}?${parts}&forHandle=${encodeURIComponent(parsed.value)}&key=${apiKey}`;
    else if (parsed.type === 'id') ytUrl = `${base}?${parts}&id=${encodeURIComponent(parsed.value)}&key=${apiKey}`;
    else ytUrl = `${base}?${parts}&forUsername=${encodeURIComponent(parsed.value)}&key=${apiKey}`;

    const ytRes = await fetch(ytUrl);
    if (!ytRes.ok) return res.status(502).json({ error: `YouTube API error: ${ytRes.status}` });
    const ytData = await ytRes.json();

    if (!ytData.items?.length) return res.status(404).json({ error: 'YouTube channel not found. Check the profile URL.' });

    const stats = ytData.items[0].statistics;
    const subscribers = parseInt(stats.subscriberCount || 0);
    const totalViews = parseInt(stats.viewCount || 0);
    const videoCount = parseInt(stats.videoCount || 1);
    const avgViews = videoCount > 0 ? Math.round(totalViews / videoCount) : 0;

    await db.query(
      `UPDATE influencers SET followers=$1, avg_views=$2 WHERE id=$3`,
      [subscribers, avgViews, req.params.id]
    );

    res.json({ updated: true, followers: subscribers, avg_views: avgViews, video_count: videoCount });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
