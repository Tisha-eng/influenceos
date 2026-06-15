const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
router.use(auth);

router.get('/', async (req, res) => {
  try {
    const { status, campaign_id } = req.query;
    const conditions = [];
    const params = [];
    let p = 1;
    if (status) { conditions.push(`p.status = $${p}`); params.push(status); p++; }
    if (campaign_id) { conditions.push(`p.campaign_id = $${p}`); params.push(campaign_id); p++; }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT p.*, i.name as influencer_name, c.name as campaign_name
       FROM payments p
       LEFT JOIN influencers i ON i.id = p.influencer_id
       LEFT JOIN campaigns c ON c.id = p.campaign_id
       ${where} ORDER BY p.due_date ASC NULLS LAST`,
      params
    );
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const { status, paid_date, payment_method, invoice_number, notes, amount } = req.body;
    const result = await db.query(
      `UPDATE payments SET status=$1, paid_date=$2, payment_method=$3, invoice_number=$4, notes=$5, amount=COALESCE($6,amount)
       WHERE id=$7 RETURNING *`,
      [status, paid_date, payment_method, invoice_number, notes, amount, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
