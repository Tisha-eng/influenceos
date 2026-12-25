const router = require('express').Router();
const multer = require('multer');
const db = require('../db');
const auth = require('../middleware/auth');
const { sendInvoice } = require('../invoiceDownload');

router.use(auth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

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
      `SELECT p.id, p.campaign_id, p.influencer_id, p.amount, p.status, p.due_date,
              p.paid_date, p.payment_method, p.invoice_number, p.invoice_filename, p.notes,
              p.created_at, i.name as influencer_name, c.name as campaign_name
       FROM payments p
       LEFT JOIN influencers i ON i.id = p.influencer_id
       LEFT JOIN campaigns c ON c.id = p.campaign_id
       ${where} ORDER BY p.due_date ASC NULLS LAST`,
      params
    );
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

router.put('/:id', async (req, res) => {
  try {
    const { status, paid_date, payment_method, invoice_number, notes, amount } = req.body;
    const result = await db.query(
      `UPDATE payments SET status=$1, paid_date=$2, payment_method=$3, invoice_number=$4, notes=$5, amount=COALESCE($6,amount)
       WHERE id=$7 RETURNING id, campaign_id, influencer_id, amount, status, due_date, paid_date, payment_method, invoice_number, invoice_filename, notes`,
      [status, paid_date, payment_method, invoice_number, notes, amount, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/payments/:id/invoice — upload PDF
router.post('/:id/invoice', upload.single('invoice'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (req.file.mimetype !== 'application/pdf') return res.status(400).json({ error: 'Only PDF files are accepted' });
    await db.query(
      `UPDATE payments SET invoice_pdf=$1, invoice_filename=$2 WHERE id=$3`,
      [req.file.buffer, req.file.originalname, req.params.id]
    );
    res.json({ success: true, filename: req.file.originalname });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/payments/:id/invoice — download PDF
router.get('/:id/invoice', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT invoice_pdf, invoice_filename FROM payments WHERE id=$1`,
      [req.params.id]
    );
    const row = result.rows[0];
    if (!row || !row.invoice_pdf) return res.status(404).json({ error: 'No invoice uploaded' });
    sendInvoice(res, row.invoice_pdf, row.invoice_filename);
  } catch (err) { res.status(500).json({ error: 'Unable to download invoice. Please try again.' }); }
});

module.exports = router;
