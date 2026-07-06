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
  } catch (err) { res.status(500).json({ error: err.message }); }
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
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/influencers/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM influencers WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/influencers/meta/domains
router.get('/meta/domains', async (req, res) => {
  const result = await db.query(`SELECT DISTINCT domain FROM influencers WHERE domain IS NOT NULL ORDER BY domain`);
  res.json(result.rows.map(r => r.domain));
});

module.exports = router;
