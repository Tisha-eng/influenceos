const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const rollups = require('../services/rollups');
const { computeReport } = require('../services/reportEngine');
const { buildReportPdfBuffer } = require('../services/export/pdf');
const { buildReportDocxBuffer } = require('../services/export/docx');

router.use(auth);

function sanitizeFilename(name) {
  return (name || 'campaign').replace(/[^a-zA-Z0-9\- ]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'campaign';
}

// GET /api/campaigns
router.get('/', async (req, res) => {
  try {
    const { status, client_id } = req.query;
    const conditions = [];
    const params = [];
    let p = 1;
    if (status) { conditions.push(`c.status = $${p}`); params.push(status); p++; }
    if (client_id) { conditions.push(`c.client_id = $${p}`); params.push(client_id); p++; }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await db.query(
      `SELECT c.*, cl.name as client_name,
        (SELECT COUNT(*) FROM campaign_influencers WHERE campaign_id = c.id) as influencer_count
       FROM campaigns c LEFT JOIN clients cl ON cl.id = c.client_id
       ${where} ORDER BY c.created_at DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/campaigns/:id — full detail with influencers
router.get('/:id', async (req, res) => {
  try {
    const camp = await db.query(
      `SELECT c.*, cl.name as client_name, cl.contact_name, cl.contact_email
       FROM campaigns c LEFT JOIN clients cl ON cl.id = c.client_id WHERE c.id=$1`, [req.params.id]
    );
    if (!camp.rows.length) return res.status(404).json({ error: 'Not found' });

    const influencers = await db.query(
      `SELECT ci.*, i.name, i.platform, i.platform_link, i.domain, i.followers, i.avg_views, i.rate
       FROM campaign_influencers ci JOIN influencers i ON i.id = ci.influencer_id
       WHERE ci.campaign_id = $1 ORDER BY ci.created_at`, [req.params.id]
    );

    const payments = await db.query(
      `SELECT p.*, i.name as influencer_name FROM payments p
       JOIN influencers i ON i.id = p.influencer_id WHERE p.campaign_id = $1`, [req.params.id]
    );

    const paymentTerms = await db.query(
      `SELECT * FROM campaign_payment_terms WHERE campaign_id = $1 ORDER BY created_at`, [req.params.id]
    );

    const deliverables = await db.query(
      `SELECT cd.*, i.name as influencer_name FROM campaign_deliverables cd
       JOIN campaign_influencers ci ON ci.id = cd.campaign_influencer_id
       JOIN influencers i ON i.id = ci.influencer_id
       WHERE cd.campaign_id = $1 ORDER BY cd.sort_order`, [req.params.id]
    );

    res.json({ ...camp.rows[0], influencers: influencers.rows, payments: payments.rows, payment_terms: paymentTerms.rows, deliverables: deliverables.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/campaigns
router.post('/', async (req, res) => {
  try {
    const f = req.body;
    const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
    const result = await db.query(
      `INSERT INTO campaigns (client_id, name, brief, platform, content_type, budget_total,
        start_date, end_date, status, goal_reach, goal_eng_rate, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [f.client_id, f.name, f.brief, f.platform, f.content_type, f.budget_total||0,
       f.start_date||null, f.end_date||null, f.status||'planning', intOrNull(f.goal_reach), intOrNull(f.goal_eng_rate), f.notes, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/campaigns/:id
router.put('/:id', async (req, res) => {
  try {
    const f = req.body;
    const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
    const result = await db.query(
      `UPDATE campaigns SET client_id=$1, name=$2, brief=$3, platform=$4, content_type=$5,
        budget_total=$6, budget_spent=$7, start_date=$8, end_date=$9, status=$10,
        goal_reach=$11, goal_eng_rate=$12, actual_reach=$13, actual_eng_rate=$14, notes=$15
       WHERE id=$16 RETURNING *`,
      [f.client_id, f.name, f.brief, f.platform, f.content_type,
       f.budget_total||0, f.budget_spent||0, f.start_date||null, f.end_date||null, f.status,
       intOrNull(f.goal_reach), intOrNull(f.goal_eng_rate), intOrNull(f.actual_reach), intOrNull(f.actual_eng_rate), f.notes, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/campaigns/:id/influencers — add influencer to campaign
router.post('/:id/influencers', async (req, res) => {
  try {
    const { influencer_id, agreed_rate, content_type, deliverable_count, genre, notes } = req.body;
    const result = await db.query(
      `INSERT INTO campaign_influencers (campaign_id, influencer_id, agreed_rate, content_type, deliverable_count, genre, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (campaign_id, influencer_id) DO UPDATE
       SET agreed_rate=$3, content_type=$4, deliverable_count=$5, genre=$6, notes=$7 RETURNING *`,
      [req.params.id, influencer_id, agreed_rate||0, content_type, deliverable_count||1, genre, notes]
    );
    // create payment record
    await db.query(
      `INSERT INTO payments (campaign_influencer_id, influencer_id, campaign_id, amount, status)
       VALUES ($1,$2,$3,$4,'pending') ON CONFLICT DO NOTHING`,
      [result.rows[0].id, influencer_id, req.params.id, agreed_rate||0]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/campaigns/:id/influencers/:ciId — update assignment status, links, actuals
router.put('/:id/influencers/:ciId', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `UPDATE campaign_influencers SET status=$1, genre=$2, utm_link=$3, live_url=$4, live_date=$5,
        actual_reach=$6, actual_likes=$7, actual_comments=$8, actual_views=$9, comments=$10, notes=$11
       WHERE id=$12 AND campaign_id=$13 RETURNING *`,
      [f.status, f.genre, f.utm_link, f.live_url, f.live_date, f.actual_reach, f.actual_likes,
       f.actual_comments, f.actual_views, f.comments, f.notes, req.params.ciId, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/campaigns/:id/payment-terms — add a payment tranche
router.post('/:id/payment-terms', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `INSERT INTO campaign_payment_terms (campaign_id, package_name, term_label, percentage, due_date, amount, gst, due_amount, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.params.id, f.package_name, f.term_label, f.percentage||0, f.due_date, f.amount||0, f.gst||0, f.due_amount||0, f.status||'pending']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/campaigns/:id/payment-terms/:termId
router.put('/:id/payment-terms/:termId', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `UPDATE campaign_payment_terms SET package_name=$1, term_label=$2, percentage=$3, due_date=$4,
        amount=$5, gst=$6, due_amount=$7, status=$8
       WHERE id=$9 AND campaign_id=$10 RETURNING *`,
      [f.package_name, f.term_label, f.percentage||0, f.due_date, f.amount||0, f.gst||0, f.due_amount||0, f.status||'pending', req.params.termId, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/campaigns/:id/payment-terms/:termId/invoice — upload client invoice PDF
router.post('/:id/payment-terms/:termId/invoice', upload.single('invoice'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (req.file.mimetype !== 'application/pdf') return res.status(400).json({ error: 'Only PDF files accepted' });
    await db.query(
      `UPDATE campaign_payment_terms SET invoice_pdf=$1, invoice_filename=$2 WHERE id=$3 AND campaign_id=$4`,
      [req.file.buffer, req.file.originalname, req.params.termId, req.params.id]
    );
    res.json({ success: true, filename: req.file.originalname });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/campaigns/:id/payment-terms/:termId/invoice — download client invoice PDF
router.get('/:id/payment-terms/:termId/invoice', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT invoice_pdf, invoice_filename FROM campaign_payment_terms WHERE id=$1 AND campaign_id=$2`,
      [req.params.termId, req.params.id]
    );
    if (!result.rows.length || !result.rows[0].invoice_pdf) return res.status(404).json({ error: 'No invoice found' });
    const { invoice_pdf, invoice_filename } = result.rows[0];
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `inline; filename="${invoice_filename || 'invoice.pdf'}"`);
    res.send(invoice_pdf);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/campaigns/:id/payment-terms/:termId
router.delete('/:id/payment-terms/:termId', async (req, res) => {
  try {
    await db.query('DELETE FROM campaign_payment_terms WHERE id=$1 AND campaign_id=$2', [req.params.termId, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/campaigns/:id/influencers/:ciId/deliverables — record a published post for a roster entry.
// A creator can have more than one deliverable (e.g. an Instagram reel + a YouTube Short),
// which is exactly why this lives in its own table instead of on campaign_influencers.
router.post('/:id/influencers/:ciId/deliverables', async (req, res) => {
  try {
    const ci = await db.query(`SELECT id FROM campaign_influencers WHERE id=$1 AND campaign_id=$2`, [req.params.ciId, req.params.id]);
    if (!ci.rows.length) return res.status(404).json({ error: 'Influencer is not on this campaign' });

    const f = req.body;
    if (!f.platform) return res.status(400).json({ error: 'platform is required' });
    const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
    const statusOrNull = v => (v === '' || v === null || v === undefined) ? null : v;
    // YouTube structurally has no shares/saves concept — default to N/A unless told otherwise.
    const sharesStatus = f.shares_status !== undefined ? statusOrNull(f.shares_status) : (f.platform === 'YT' ? 'na' : null);
    const savesStatus = f.saves_status !== undefined ? statusOrNull(f.saves_status) : (f.platform === 'YT' ? 'na' : null);

    const nextSort = await db.query(`SELECT COALESCE(MAX(sort_order),0)+1 as next FROM campaign_deliverables WHERE campaign_id=$1`, [req.params.id]);

    const result = await db.query(
      `INSERT INTO campaign_deliverables
        (campaign_influencer_id, campaign_id, platform, content_type, live_url, post_date, sort_order,
         views, comments, likes, likes_status, shares, shares_status, saves, saves_status, metrics_source, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [req.params.ciId, req.params.id, f.platform, f.content_type || null, f.live_url || null, f.post_date || null,
       f.sort_order !== undefined ? intOrNull(f.sort_order) : nextSort.rows[0].next,
       intOrNull(f.views), intOrNull(f.comments), intOrNull(f.likes), statusOrNull(f.likes_status),
       intOrNull(f.shares), sharesStatus, intOrNull(f.saves), savesStatus, f.metrics_source || 'manual', f.notes || null]
    );
    await rollups.recomputeForDeliverable(req.params.ciId, req.params.id);
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/campaigns/:id/deliverables/:deliverableId
// platform and sort_order are NOT NULL columns, so unlike the full-replace PUTs
// elsewhere in this file, omitted fields here fall back to their current value
// instead of being blindly overwritten (which would 500 on a NOT NULL violation
// the moment a caller — frontend bug, curl, future automation — leaves one out).
router.put('/:id/deliverables/:deliverableId', async (req, res) => {
  try {
    const existing = await db.query(`SELECT * FROM campaign_deliverables WHERE id=$1 AND campaign_id=$2`, [req.params.deliverableId, req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Not found' });
    const cur = existing.rows[0];
    const f = req.body;
    const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
    const statusOrNull = v => (v === '' || v === null || v === undefined) ? null : v;
    const keep = (val, fallback) => (val !== undefined ? val : fallback);

    const result = await db.query(
      `UPDATE campaign_deliverables SET platform=$1, content_type=$2, live_url=$3, post_date=$4, sort_order=$5,
        views=$6, comments=$7, likes=$8, likes_status=$9, shares=$10, shares_status=$11, saves=$12, saves_status=$13, notes=$14
       WHERE id=$15 AND campaign_id=$16 RETURNING *`,
      [keep(f.platform, cur.platform), keep(f.content_type, cur.content_type), keep(f.live_url, cur.live_url), keep(f.post_date, cur.post_date),
       f.sort_order !== undefined ? intOrNull(f.sort_order) : cur.sort_order,
       f.views !== undefined ? intOrNull(f.views) : cur.views,
       f.comments !== undefined ? intOrNull(f.comments) : cur.comments,
       f.likes !== undefined ? intOrNull(f.likes) : cur.likes,
       f.likes_status !== undefined ? statusOrNull(f.likes_status) : cur.likes_status,
       f.shares !== undefined ? intOrNull(f.shares) : cur.shares,
       f.shares_status !== undefined ? statusOrNull(f.shares_status) : cur.shares_status,
       f.saves !== undefined ? intOrNull(f.saves) : cur.saves,
       f.saves_status !== undefined ? statusOrNull(f.saves_status) : cur.saves_status,
       keep(f.notes, cur.notes), req.params.deliverableId, req.params.id]
    );
    await rollups.recomputeForDeliverable(result.rows[0].campaign_influencer_id, req.params.id);
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/campaigns/:id/deliverables/:deliverableId
router.delete('/:id/deliverables/:deliverableId', async (req, res) => {
  try {
    const result = await db.query(
      `DELETE FROM campaign_deliverables WHERE id=$1 AND campaign_id=$2 RETURNING campaign_influencer_id`,
      [req.params.deliverableId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    await rollups.recomputeForDeliverable(result.rows[0].campaign_influencer_id, req.params.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Loads the campaign + its deliverables and runs them through the report engine.
// Shared by the live preview and the persisted-snapshot endpoints below so
// there is exactly one query path feeding the one computation path.
async function loadComputedReport(campaignId) {
  const campRes = await db.query(
    `SELECT c.*, cl.name as client_name FROM campaigns c LEFT JOIN clients cl ON cl.id = c.client_id WHERE c.id=$1`,
    [campaignId]
  );
  if (!campRes.rows.length) return null;
  const delivRes = await db.query(
    `SELECT cd.*, i.name as influencer_name FROM campaign_deliverables cd
     JOIN campaign_influencers ci ON ci.id = cd.campaign_influencer_id
     JOIN influencers i ON i.id = ci.influencer_id
     WHERE cd.campaign_id = $1 ORDER BY cd.sort_order`, [campaignId]
  );
  return computeReport(campRes.rows[0], delivRes.rows);
}

// GET /api/campaigns/:id/report/preview — live computed report, nothing persisted.
router.get('/:id/report/preview', async (req, res) => {
  try {
    const report = await loadComputedReport(req.params.id);
    if (!report) return res.status(404).json({ error: 'Not found' });
    res.json(report);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/campaigns/:id/reports — render PDF+DOCX and store an immutable snapshot
router.post('/:id/reports', async (req, res) => {
  try {
    const report = await loadComputedReport(req.params.id);
    if (!report) return res.status(404).json({ error: 'Not found' });
    if (!report.rows.length) return res.status(400).json({ error: 'Add at least one deliverable before generating a report' });

    const [pdfBuffer, docxBuffer] = await Promise.all([buildReportPdfBuffer(report), buildReportDocxBuffer(report)]);
    const saved = await db.query(
      `INSERT INTO campaign_reports (campaign_id, report_json, pdf_file, docx_file, generated_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
      [req.params.id, JSON.stringify(report), pdfBuffer, docxBuffer, req.user.id]
    );
    res.status(201).json({ id: saved.rows[0].id, created_at: saved.rows[0].created_at, report });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/campaigns/:id/reports — snapshot history
router.get('/:id/reports', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT cr.id, cr.created_at, u.name as generated_by_name
       FROM campaign_reports cr LEFT JOIN users u ON u.id = cr.generated_by
       WHERE cr.campaign_id = $1 ORDER BY cr.created_at DESC`, [req.params.id]
    );
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/campaigns/:id/reports/:reportId/pdf
router.get('/:id/reports/:reportId/pdf', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT cr.pdf_file, c.name as campaign_name FROM campaign_reports cr JOIN campaigns c ON c.id = cr.campaign_id
       WHERE cr.id=$1 AND cr.campaign_id=$2`, [req.params.reportId, req.params.id]
    );
    if (!result.rows.length || !result.rows[0].pdf_file) return res.status(404).json({ error: 'Not found' });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `inline; filename="${sanitizeFilename(result.rows[0].campaign_name)}-report.pdf"`);
    res.send(result.rows[0].pdf_file);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/campaigns/:id/reports/:reportId/docx
router.get('/:id/reports/:reportId/docx', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT cr.docx_file, c.name as campaign_name FROM campaign_reports cr JOIN campaigns c ON c.id = cr.campaign_id
       WHERE cr.id=$1 AND cr.campaign_id=$2`, [req.params.reportId, req.params.id]
    );
    if (!result.rows.length || !result.rows[0].docx_file) return res.status(404).json({ error: 'Not found' });
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.set('Content-Disposition', `attachment; filename="${sanitizeFilename(result.rows[0].campaign_name)}-report.docx"`);
    res.send(result.rows[0].docx_file);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/campaigns/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM campaigns WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
