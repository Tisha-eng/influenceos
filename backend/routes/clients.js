// routes/clients.js
const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
router.use(auth);

router.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT c.*, COUNT(DISTINCT camp.id) as campaign_count,
        COALESCE(SUM(camp.budget_total),0) as total_spend
       FROM clients c LEFT JOIN campaigns camp ON camp.client_id = c.id
       GROUP BY c.id ORDER BY c.name`
    );
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

router.get('/:id', async (req, res) => {
  try {
    const client = await db.query('SELECT * FROM clients WHERE id=$1', [req.params.id]);
    const campaigns = await db.query('SELECT * FROM campaigns WHERE client_id=$1 ORDER BY created_at DESC', [req.params.id]);
    res.json({ ...client.rows[0], campaigns: campaigns.rows });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

router.post('/', async (req, res) => {
  try {
    const { name, industry, contact_name, contact_email, contact_phone, notes } = req.body;
    const result = await db.query(
      'INSERT INTO clients (name, industry, contact_name, contact_email, contact_phone, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [name, industry, contact_name, contact_email, contact_phone, notes]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

router.put('/:id', async (req, res) => {
  try {
    const { name, industry, contact_name, contact_email, contact_phone, notes } = req.body;
    const result = await db.query(
      'UPDATE clients SET name=$1, industry=$2, contact_name=$3, contact_email=$4, contact_phone=$5, notes=$6 WHERE id=$7 RETURNING *',
      [name, industry, contact_name, contact_email, contact_phone, notes, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM clients WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
