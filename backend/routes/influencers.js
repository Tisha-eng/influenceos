const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');

router.use(auth);

// GET /api/influencers — list with filters
router.get('/', async (req, res) => {
  try {
    const { search, niche, status, platform, sort = 'created_at', order = 'desc', page = 1, limit = 50 } = req.query;
    const conditions = [];
    const params = [];
    let p = 1;

    if (search) {
      conditions.push(`(name ILIKE $${p} OR ig_handle ILIKE $${p} OR yt_channel ILIKE $${p} OR li_handle ILIKE $${p})`);
      params.push(`%${search}%`); p++;
    }
    if (niche) { conditions.push(`niche = $${p}`); params.push(niche); p++; }
    if (status) { conditions.push(`status = $${p}`); params.push(status); p++; }
    if (platform === 'instagram') { conditions.push(`ig_followers > 0`); }
    if (platform === 'youtube') { conditions.push(`yt_subscribers > 0`); }
    if (platform === 'linkedin') { conditions.push(`li_followers > 0`); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const allowedSort = ['name','ig_followers','yt_subscribers','ig_eng_rate','rate_ig_reel','created_at'];
    const sortCol = allowedSort.includes(sort) ? sort : 'created_at';
    const sortDir = order === 'asc' ? 'ASC' : 'DESC';
    const offset = (parseInt(page) - 1) * parseInt(limit);

    const countResult = await db.query(`SELECT COUNT(*) FROM influencers ${where}`, params);
    const dataResult = await db.query(
      `SELECT * FROM influencers ${where} ORDER BY ${sortCol} ${sortDir} LIMIT $${p} OFFSET $${p+1}`,
      [...params, parseInt(limit), offset]
    );

    res.json({ total: parseInt(countResult.rows[0].count), data: dataResult.rows, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) { res.status(500).json({ error: err.message }); }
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
      `SELECT p.*, c.name as campaign_name FROM payments p
       LEFT JOIN campaigns c ON c.id = p.campaign_id
       WHERE p.influencer_id = $1 ORDER BY p.created_at DESC`, [req.params.id]
    );

    res.json({ ...inf.rows[0], campaigns: campaigns.rows, payments: payments.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/influencers
router.post('/', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `INSERT INTO influencers (name, ig_handle, ig_url, yt_channel, yt_url, li_handle, li_url,
        niche, sub_niche, city, language,
        ig_followers, ig_avg_likes, ig_avg_comments, ig_eng_rate,
        yt_subscribers, yt_avg_views, li_followers,
        rate_ig_reel, rate_ig_post, rate_ig_story, rate_yt_video, rate_yt_short, rate_li_post,
        manager_name, manager_email, manager_phone, agency_name,
        status, notes, tags)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)
       RETURNING *`,
      [f.name, f.ig_handle, f.ig_url, f.yt_channel, f.yt_url, f.li_handle, f.li_url,
       f.niche, f.sub_niche, f.city, f.language,
       f.ig_followers||0, f.ig_avg_likes||0, f.ig_avg_comments||0, f.ig_eng_rate||0,
       f.yt_subscribers||0, f.yt_avg_views||0, f.li_followers||0,
       f.rate_ig_reel||0, f.rate_ig_post||0, f.rate_ig_story||0, f.rate_yt_video||0, f.rate_yt_short||0, f.rate_li_post||0,
       f.manager_name, f.manager_email, f.manager_phone, f.agency_name,
       f.status||'active', f.notes, f.tags||[]]
    );
    await db.query(`INSERT INTO activity_log (user_id, entity_type, entity_id, action) VALUES ($1,'influencer',$2,'created')`,
      [req.user.id, result.rows[0].id]);
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/influencers/:id
router.put('/:id', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `UPDATE influencers SET name=$1, ig_handle=$2, ig_url=$3, yt_channel=$4, yt_url=$5,
        li_handle=$6, li_url=$7, niche=$8, sub_niche=$9, city=$10, language=$11,
        ig_followers=$12, ig_avg_likes=$13, ig_avg_comments=$14, ig_eng_rate=$15,
        yt_subscribers=$16, yt_avg_views=$17, li_followers=$18,
        rate_ig_reel=$19, rate_ig_post=$20, rate_ig_story=$21, rate_yt_video=$22, rate_yt_short=$23, rate_li_post=$24,
        manager_name=$25, manager_email=$26, manager_phone=$27, agency_name=$28,
        status=$29, notes=$30, tags=$31, stats_last_updated=$32
       WHERE id=$33 RETURNING *`,
      [f.name, f.ig_handle, f.ig_url, f.yt_channel, f.yt_url, f.li_handle, f.li_url,
       f.niche, f.sub_niche, f.city, f.language,
       f.ig_followers||0, f.ig_avg_likes||0, f.ig_avg_comments||0, f.ig_eng_rate||0,
       f.yt_subscribers||0, f.yt_avg_views||0, f.li_followers||0,
       f.rate_ig_reel||0, f.rate_ig_post||0, f.rate_ig_story||0, f.rate_yt_video||0, f.rate_yt_short||0, f.rate_li_post||0,
       f.manager_name, f.manager_email, f.manager_phone, f.agency_name,
       f.status, f.notes, f.tags||[], f.stats_last_updated||null, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    await db.query(`INSERT INTO activity_log (user_id, entity_type, entity_id, action, changes) VALUES ($1,'influencer',$2,'updated',$3)`,
      [req.user.id, req.params.id, JSON.stringify(f)]);
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/influencers/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM influencers WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/influencers/meta/niches
router.get('/meta/niches', async (req, res) => {
  const result = await db.query(`SELECT DISTINCT niche FROM influencers WHERE niche IS NOT NULL ORDER BY niche`);
  res.json(result.rows.map(r => r.niche));
});

module.exports = router;
