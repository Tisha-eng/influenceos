const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { sendInvoice } = require('../invoiceDownload');
const multer = require('multer');
const { CAMPAIGN_STATUSES, normalizeAssignmentStatus, assignmentStatusSql } = require('../campaignStatus');
const { parseManualAssignment, addManualAssignment } = require('../manualAssignment');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.use(auth);

// Invoice bytes are served only by the dedicated authenticated download route.
// Preserve existing payment-term metadata for detail and write responses.
const PAYMENT_TERM_METADATA = `id, campaign_id, package_name, term_label, percentage,
  due_date, amount, gst, due_amount, status, created_at, updated_at, invoice_filename`;

// Existing Render services start with node server.js, without a migration step.
let schemaReady;
function ensureBriefs() {
  if (!schemaReady) {
    schemaReady = db.query("SELECT to_regclass('public.campaign_briefs') AS relation, to_regclass('public.campaign_brief_texts') AS texts")
      .then(async ({ rows }) => {
        if (!rows[0].relation) {
          const sql = require('fs').readFileSync(require.resolve('../migrations/007_campaign_briefs.sql'), 'utf8');
          await db.query(sql);
        }
        if (!rows[0].texts) {
          await db.query(require('fs').readFileSync(require.resolve('../migrations/008_campaign_brief_texts.sql'), 'utf8'));
        }
      }).catch(error => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

router.post('/:id/brief-text', async (req, res, next) => {
  const text = typeof req.body?.text === 'string' && req.body.text.trim();
  if (!text || text.length > 50000) return res.status(400).json({ error: 'Enter up to 50,000 characters.' });
  try {
    await ensureBriefs();
    const result = await db.query(
      "INSERT INTO campaign_brief_texts (campaign_id, body) SELECT id, $2 FROM campaigns WHERE id=$1 RETURNING id",
      [req.params.id, text]);
    if (!result.rows.length) return res.sendStatus(404);
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.delete('/:id/briefs/:kind/:item', async (req, res, next) => {
  const { id, kind, item } = req.params;
  if (!['file', 'text'].includes(kind)) return res.sendStatus(400);
  try {
    let result;
    if (item === 'legacy') {
      const expected = req.body?.expected;
      if (!expected || typeof expected !== 'string') return res.sendStatus(400);
      result = await db.query(kind === 'text'
        ? 'UPDATE campaigns SET brief=NULL WHERE id=$1 AND brief=$2 RETURNING id'
        : 'UPDATE campaigns SET brief_file=NULL, brief_filename=NULL, brief_mimetype=NULL WHERE id=$1 AND brief_filename=$2 RETURNING id',
      [id, expected]);
    } else {
      await ensureBriefs();
      result = await db.query(kind === 'text'
        ? 'DELETE FROM campaign_brief_texts WHERE campaign_id=$1 AND id=$2 RETURNING id'
        : 'DELETE FROM campaign_briefs WHERE campaign_id=$1 AND id=$2 RETURNING id', [id,item]);
    }
    if (!result.rows.length) return res.status(404).json({ error: 'Brief changed or already removed. Refresh the campaign.' });
    res.sendStatus(204);
  } catch (err) { next(err); }
});

// Keep legacy files readable. New uploads always append, including from older clients.
const briefsUpload = upload.array('brief', 5);
router.post(['/:id/briefs', '/:id/brief'], (req, res) => {
  briefsUpload(req, res, async err => {
    if (err || !req.files?.length || req.files.some(file => !file.size)) {
      return res.status(400).json({ error: 'Choose 1–5 non-empty files, up to 10 MB each.' });
    }
    try {
      await ensureBriefs();
      const values = [req.params.id];
      const rows = req.files.map(file => {
        values.push(file.originalname, file.buffer);
        return `($1, $${values.length - 1}, $${values.length})`;
      });
      const result = await db.query(
        `INSERT INTO campaign_briefs (campaign_id, filename, content) VALUES ${rows.join(',')} RETURNING id, filename`, values);
      res.status(201).json({ success: true, briefs: result.rows });
    } catch (error) { res.status(500).json({ error: 'Could not save briefs.' }); }
  });
});

router.get('/:id/briefs/:briefId', async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT filename, content FROM campaign_briefs WHERE campaign_id=$1 AND id=$2', [req.params.id, req.params.briefId]);
    if (!rows.length) return res.sendStatus(404);
    res.attachment(rows[0].filename).type('application/octet-stream').send(Buffer.from(rows[0].content));
  } catch (err) { next(err); }
});

// GET /api/campaigns/:id/brief — download the campaign brief attachment
router.get('/:id/brief', async (req, res) => {
  try {
    const result = await db.query('SELECT brief_file, brief_filename, brief_mimetype FROM campaigns WHERE id=$1', [req.params.id]);
    if (!result.rows.length || !result.rows[0].brief_file) return res.status(404).json({ error: 'No brief attachment found' });
    const brief = result.rows[0];
    res.set('Content-Type', brief.brief_mimetype || 'application/octet-stream');
    res.set('Content-Disposition', `inline; filename="${brief.brief_filename || 'brief'}"`);
    res.send(brief.brief_file);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/campaigns
router.get('/', async (req, res) => {
  try {
    const { status, client_id } = req.query;
    const conditions = [];
    const params = [];
    let p = 1;
    if (status) { conditions.push(`c.status = $${p}`); params.push(status); p++; }
    else { conditions.push("c.status IS DISTINCT FROM 'archived'"); }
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
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/campaigns/:id — full detail with influencers
router.get('/:id', async (req, res) => {
  try {
    const ready = await ensureBriefs().then(() => true, () => false);
    const camp = await db.query(
      `SELECT c.*, ${ready ? `COALESCE((SELECT json_agg(json_build_object('id', b.id, 'filename', b.filename)
         ORDER BY b.created_at DESC, b.id) FROM campaign_briefs b WHERE b.campaign_id=c.id), '[]')` : `'[]'::json`} AS briefs,
         ${ready ? `COALESCE((SELECT json_agg(json_build_object('id', t.id, 'text', t.body)
         ORDER BY t.created_at DESC) FROM campaign_brief_texts t WHERE t.campaign_id=c.id), '[]')` : `'[]'::json`} AS brief_texts,
         cl.name as client_name, cl.contact_name, cl.contact_email
       FROM campaigns c LEFT JOIN clients cl ON cl.id = c.client_id WHERE c.id=$1`, [req.params.id]
    );
    if (!camp.rows.length) return res.status(404).json({ error: 'Not found' });

    const influencers = await db.query(
      `SELECT ci.*, ${assignmentStatusSql('ci.status')} AS assignment_status, i.name, i.platform, i.platform_link, i.domain, i.followers, i.avg_views, i.rate
       FROM campaign_influencers ci JOIN influencers i ON i.id = ci.influencer_id
       WHERE ci.campaign_id = $1 ORDER BY ci.created_at`, [req.params.id]
    );

    const payments = await db.query(
      `SELECT p.id, p.campaign_influencer_id, p.influencer_id, p.campaign_id, p.amount, p.status,
       p.due_date, p.paid_date, p.payment_method, p.invoice_number, p.notes, p.created_at,
       p.updated_at, p.invoice_filename, i.name as influencer_name FROM payments p
       JOIN influencers i ON i.id = p.influencer_id WHERE p.campaign_id = $1`, [req.params.id]
    );

    const paymentTerms = await db.query(
      `SELECT ${PAYMENT_TERM_METADATA} FROM campaign_payment_terms WHERE campaign_id = $1 ORDER BY created_at`, [req.params.id]
    );

    delete camp.rows[0].brief_file;
    res.json({ ...camp.rows[0], influencers: influencers.rows, payments: payments.rows, payment_terms: paymentTerms.rows });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/campaigns
router.post('/', async (req, res) => {
  try {
    const f = req.body;
    const status = f.status === undefined ? 'planning' : f.status;
    if (!CAMPAIGN_STATUSES.has(status)) return res.status(400).json({ error: 'Choose a valid campaign status.' });
    const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
    const result = await db.query(
      `INSERT INTO campaigns (client_id, name, brief, platform, content_type, budget_total,
        start_date, end_date, status, goal_reach, goal_eng_rate, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [f.client_id, f.name, f.brief, f.platform, f.content_type, f.budget_total||0,
       f.start_date||null, f.end_date||null, status, intOrNull(f.goal_reach), intOrNull(f.goal_eng_rate), f.notes, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// PATCH /api/campaigns/:id/status — only modify lifecycle; preserve financial and briefing fields.
router.patch('/:id/status', async (req, res, next) => {
  const { status, expectedStatus } = req.body || {};
  if (!CAMPAIGN_STATUSES.has(status) || !(expectedStatus === null || (typeof expectedStatus === 'string' && expectedStatus.length <= 50)))
    return res.status(400).json({ error: 'Choose a valid campaign status.' });
  let client;
  try {
    client = await db.getClient();
    await client.query('BEGIN');
    const locked = await client.query('SELECT id, status FROM campaigns WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!locked.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Campaign not found.' });
    }
    if (locked.rows[0].status !== expectedStatus) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Campaign status changed. Refresh and try again.' });
    }
    if (status !== expectedStatus) {
      await client.query('UPDATE campaigns SET status=$1 WHERE id=$2', [status, req.params.id]);
      await client.query(
        "INSERT INTO activity_log (user_id, entity_type, entity_id, action, changes) VALUES ($1,'campaign',$2,'status_changed',$3)",
        [req.user.id, req.params.id, JSON.stringify({ from: expectedStatus, to: status })]
      );
    }
    await client.query('COMMIT');
    return res.json({ id: req.params.id, status });
  } catch (err) {
    if (client) await client.query('ROLLBACK');
    next(err);
  } finally { client?.release(); }
});

// PUT /api/campaigns/:id
router.put('/:id', async (req, res) => {
  try {
    const f = req.body;
    if (f.status !== undefined && !CAMPAIGN_STATUSES.has(f.status)) return res.status(400).json({ error: 'Choose a valid campaign status.' });
    const intOrNull = v => (v === '' || v === null || v === undefined) ? null : parseInt(v);
    const result = await db.query(
      `UPDATE campaigns SET client_id=$1, name=$2, brief=$3, platform=$4, content_type=$5,
        budget_total=$6, budget_spent=$7, start_date=$8, end_date=$9, status=COALESCE($10,status),
        goal_reach=$11, goal_eng_rate=$12, actual_reach=$13, actual_eng_rate=$14, notes=$15
       WHERE id=$16 RETURNING *`,
      [f.client_id, f.name, f.brief, f.platform, f.content_type,
       f.budget_total||0, f.budget_spent||0, f.start_date||null, f.end_date||null, f.status ?? null,
       intOrNull(f.goal_reach), intOrNull(f.goal_eng_rate), intOrNull(f.actual_reach), intOrNull(f.actual_eng_rate), f.notes, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/campaigns/:id/influencers — add influencer to campaign
router.post('/:id/influencers', async (req, res, next) => {
  let input;
  try { input = parseManualAssignment(req.body); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  let client;
  try {
    client = await db.getClient();
    await client.query('BEGIN');
    const result = await addManualAssignment(client, req.params.id, req.user.id, input);
    if (result.error) {
      await client.query('ROLLBACK');
      return res.status(result.status).json({ error: result.error });
    }
    await client.query('COMMIT');
    res.status(result.status).json({ ...result.assignment, already_assigned:result.already_assigned, payment_created:result.payment_created });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally { client?.release(); }
});

// Old clients must refresh before any import can write.
router.post('/:id/influencers/bulk', (req,res)=>res.status(409).json({error:'Refresh the page to preview your upload.'}));
router.post('/:id/influencers/bulk/:action', upload.single('file'), async (req,res,next)=>{
  const {action,id}=req.params;
  const {readRows,previewRows,importRows,attachPreviewTokens}=require('../campaignImport');
  if (!req.file || !['plans','preview','confirm'].includes(action))
    return res.status(400).json({error:'Choose a spreadsheet and preview it first.'});
  let workbook, rows, selected;
  try {
    workbook=require('xlsx').read(req.file.buffer,{type:'buffer',raw:true});
    if (action==='plans') {
      const plans=workbook.SheetNames.map(name=>({name,count:readRows(workbook.Sheets[name]).length})).filter(p=>p.count);
      if (!plans.length) return res.status(400).json({error:'No creator tables found. Include Name or SM Link.'});
      return res.json({plans});
    }
    if (!workbook.SheetNames.includes(req.body.plan)) throw Error();
    rows=readRows(workbook.Sheets[req.body.plan]);
    if (!rows.length || rows.length>2000) return res.status(400).json({error:'Choose a plan with 1–2,000 creator rows.'});
    if (action==='confirm') {
      selected=JSON.parse(req.body.selected);
      if (!Array.isArray(selected) || !selected.length || selected.some(x=>!x?.source)) throw Error();
    }
  } catch { return res.status(400).json({error:'Cannot read the spreadsheet or selection. Choose the file and plan again.'}); }
  const date1904=workbook.Workbook?.WBProps?.date1904;
  let client;
  try {
    client=await db.getClient();
    await client.query(action==='confirm'?'BEGIN':'BEGIN READ ONLY');
    if (action==='confirm') await client.query('LOCK TABLE influencers IN SHARE ROW EXCLUSIVE MODE');
    const campaign=await client.query('SELECT id FROM campaigns WHERE id=$1'+(action==='confirm'?' FOR UPDATE':''),[id]);
    if (!campaign.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({error:'Campaign not found'});
    }
    const people=(await client.query('SELECT id,name,platform,platform_link,archived_at FROM influencers')).rows;
    const assigned=(await client.query('SELECT id,influencer_id,status,genre,utm_link,live_url,live_date,comments,notes,content_type,deliverable_count,agreed_rate FROM campaign_influencers WHERE campaign_id=$1'+(action==='confirm'?' FOR UPDATE':''),[id])).rows;
    const preview=attachPreviewTokens(previewRows(people,rows,date1904,new Set(assigned.map(p=>p.influencer_id))),assigned,req.file.buffer,req.body.plan,id);
    if (action==='preview') {
      await client.query('COMMIT');
      return res.json({rows:preview});
    }
    const choices=new Map(selected.map(x=>[x.source,x]));
    const chosen=rows.filter(r=>choices.has(r.source));
    const stale=preview.some(p=>{
      const choice=choices.get(p.source);
      return choice && (!['new','match','update'].includes(p.status) || p.status!==choice.status ||
        p.profileId!==choice.profileId || p.name!==choice.name || p.link!==choice.link ||
        !choice.previewToken || p.previewToken!==choice.previewToken);
    });
    if (stale || chosen.length!==selected.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'The file, selection, or saved assignment changed. Preview again.'});
    }
    const result=await importRows(client,id,chosen,date1904,new Map(selected.map(x=>[x.source,x.profileId])));
    await client.query('COMMIT');
    res.status(201).json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally { client?.release(); }
});

// PUT /api/campaigns/:id/influencers/:ciId — update assignment status, links, actuals
router.put('/:id/influencers/:ciId', async (req, res) => {
  try {
    const fields = { ...req.body };
    if (Object.hasOwn(fields, 'status')) {
      const normalized = normalizeAssignmentStatus(fields.status);
      if (!normalized) return res.status(400).json({ error: 'Choose a valid assignment status.' });
      fields.status = normalized;
    }
    // Only explicit fields are updated: changing a status must not clear metrics,
    // notes, links or other fields that were not included in the request.
    const allowed = ['status','genre','utm_link','live_url','live_date','actual_reach','actual_likes','actual_comments','actual_views','comments','notes'];
    const keys = allowed.filter(key => Object.hasOwn(fields, key));
    if (!keys.length) return res.status(400).json({ error: 'Choose an assignment field to update.' });
    const values = keys.map(key => fields[key]);
    const set = keys.map((key, i) => `${key}=$${i + 1}`).join(', ');
    const result = await db.query(
      `UPDATE campaign_influencers SET ${set} WHERE id=$${keys.length + 1} AND campaign_id=$${keys.length + 2} RETURNING *`,
      [...values, req.params.ciId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Assignment not found.' });
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/campaigns/:id/payment-terms — add a payment tranche
router.post('/:id/payment-terms', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `INSERT INTO campaign_payment_terms (campaign_id, package_name, term_label, percentage, due_date, amount, gst, due_amount, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${PAYMENT_TERM_METADATA}`,
      [req.params.id, f.package_name, f.term_label, f.percentage||0, f.due_date, f.amount||0, f.gst||0, f.due_amount||0, f.status||'pending']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// PUT /api/campaigns/:id/payment-terms/:termId
router.put('/:id/payment-terms/:termId', async (req, res) => {
  try {
    const f = req.body;
    const result = await db.query(
      `UPDATE campaign_payment_terms SET package_name=$1, term_label=$2, percentage=$3, due_date=$4,
        amount=$5, gst=$6, due_amount=$7, status=$8
       WHERE id=$9 AND campaign_id=$10 RETURNING ${PAYMENT_TERM_METADATA}`,
      [f.package_name, f.term_label, f.percentage||0, f.due_date, f.amount||0, f.gst||0, f.due_amount||0, f.status||'pending', req.params.termId, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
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
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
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
    sendInvoice(res, invoice_pdf, invoice_filename);
  } catch (err) { res.status(500).json({ error: 'Unable to download invoice. Please try again.' }); }
});

// DELETE /api/campaigns/:id/payment-terms/:termId
router.delete('/:id/payment-terms/:termId', async (req, res) => {
  try {
    await db.query('DELETE FROM campaign_payment_terms WHERE id=$1 AND campaign_id=$2', [req.params.termId, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// Campaign deletion: preview and transaction use the same live-data checks.
const ACCOUNT_DELETE_ERROR = 'Permanent deletion requires a signed-in BrandBikega team account that still exists. Sign in again or contact your team administrator.';
async function deletionAccountExists(query, userId, lock = false) {
  if (!userId) return false;
  const result = await query(`SELECT id FROM users WHERE id=$1${lock ? ' FOR SHARE' : ''}`, [userId]);
  return Boolean(result.rows[0]?.id);
}
async function deletionImpact(query, id, lock = false) {
  const lockRows = lock ? ' FOR UPDATE' : '';
  const { rows: campaignRows } = await query(`SELECT id, name, status, budget_spent,
    brief_file IS NOT NULL AS has_file, brief_filename, brief FROM campaigns WHERE id=$1${lockRows}`, [id]);
  const campaign = campaignRows[0];
  if (!campaign) return null;
  const { rows: assignments } = await query(`SELECT id, agreed_rate, status FROM campaign_influencers WHERE campaign_id=$1${lockRows}`, [id]);
  // A payment can reference the campaign directly or cascade via an assignment.
  // Only an untouched, zero-value pending placeholder linked to this campaign's own assignment is removable.
  const { rows: paymentRows } = await query(`SELECT p.id,
    (p.campaign_id IS NOT DISTINCT FROM $1 AND p.amount=0 AND p.status='pending'
     AND p.created_at IS NOT NULL AND p.updated_at=p.created_at
     AND p.due_date IS NULL AND p.paid_date IS NULL AND COALESCE(BTRIM(p.payment_method),'')=''
     AND COALESCE(BTRIM(p.invoice_number),'')='' AND COALESCE(BTRIM(p.notes),'')=''
     AND p.invoice_pdf IS NULL AND COALESCE(BTRIM(p.invoice_filename),'')=''
     AND EXISTS(SELECT 1 FROM campaign_influencers ci WHERE ci.id=p.campaign_influencer_id AND ci.campaign_id=$1 AND ci.influencer_id=p.influencer_id)) IS TRUE AS placeholder
    FROM payments p WHERE p.campaign_id=$1 OR EXISTS(SELECT 1 FROM campaign_influencers ci WHERE ci.id=p.campaign_influencer_id AND ci.campaign_id=$1)${lock ? ' FOR UPDATE OF p' : ''}`, [id]);
  const { rows: terms } = await query(`SELECT id FROM campaign_payment_terms WHERE campaign_id=$1${lockRows}`, [id]);
  const { rows: files } = await query(`SELECT id FROM campaign_briefs WHERE campaign_id=$1${lockRows}`, [id]);
  const { rows: texts } = await query(`SELECT id FROM campaign_brief_texts WHERE campaign_id=$1${lockRows}`, [id]);
  const placeholderIds = paymentRows.filter(row => row.placeholder).map(row => row.id);
  const placeholders = placeholderIds.length;
  const financialPayments = paymentRows.length - placeholders;
  const paidAssignments = assignments.filter(row => Number(row.agreed_rate) !== 0 || row.status === 'paid').length;
  const impact = {
    assignments: assignments.length,
    files: files.length + Number(Boolean(campaign.has_file || campaign.brief_filename)),
    texts: texts.length + Number(Boolean(campaign.brief?.trim())),
    placeholders,
  };
  const blockers = [];
  if (financialPayments) blockers.push(`${financialPayments} payment record(s) contain financial details or history.`);
  if (terms.length) blockers.push(`${terms.length} payment term(s) must be preserved.`);
  if (paidAssignments) blockers.push(`${paidAssignments} assignment(s) have a recorded fee or paid status.`);
  if (Number(campaign.budget_spent) !== 0) blockers.push('Recorded campaign spend must be preserved.');
  return { campaign, impact, blockers, placeholderIds };
}
// GET /api/campaigns/:id/deletion-preview — authoritative current team account and deletion impact
router.get('/:id/deletion-preview', async (req, res, next) => {
  try {
    if (!await deletionAccountExists(db.query, req.user.id)) return res.status(403).json({ error: ACCOUNT_DELETE_ERROR });
    await ensureBriefs();
    const preview = await deletionImpact(db.query, req.params.id);
    if (!preview) return res.status(404).json({ error: 'Campaign not found.' });
    res.json({ name: preview.campaign.name, impact: preview.impact, blockers: preview.blockers, canDelete: !preview.blockers.length });
  } catch (err) { next(err); }
});

// DELETE /api/campaigns/:id — explicit typed confirmation, existing authenticated team account, and impact recheck.
router.delete('/:id', async (req, res, next) => {
  let client;
  try {
    // All authenticated team members may delete; recheck account existence before and within the transaction.
    if (!await deletionAccountExists(db.query, req.user.id)) return res.status(403).json({ error: ACCOUNT_DELETE_ERROR });
    await ensureBriefs();
    client = await db.getClient();
    await client.query('BEGIN');
    const query = client.query.bind(client);
    const fail = async (code, error) => { await query('ROLLBACK'); return res.status(code).json({ error }); };
    if (!await deletionAccountExists(query, req.user.id, true)) return await fail(403, ACCOUNT_DELETE_ERROR);
    const result = await deletionImpact(query, req.params.id, true);
    if (!result) return await fail(404, 'Campaign not found.');
    const { campaign, impact, blockers, placeholderIds } = result;
    if (req.body?.confirmName !== campaign.name) return await fail(400, 'Confirm the exact campaign name before deleting.');
    if (blockers.length) return await fail(409, 'Cannot delete without losing financial history. ' + blockers.join(' '));
    const expected = req.body?.expectedImpact;
    if (!expected || Object.keys(impact).some(key => expected[key] !== impact[key]))
      return await fail(409, 'Campaign records changed or deletion preview is missing. Reopen Delete to review the latest impact.');
    // Assignment/file/text cascades remove only campaign-specific content; master creators remain.
    // The payment check above and row locks ensure no actual payment can be removed via cascade.
    await query("INSERT INTO activity_log (user_id, entity_type, entity_id, action, changes) VALUES ($1,'campaign',$2,'deleted',$3)",
      [req.user.id, campaign.id, JSON.stringify({ name: campaign.name, status: campaign.status, impact })]);
    if (placeholderIds.length) await query('DELETE FROM payments WHERE id=ANY($1::uuid[]) AND campaign_id=$2', [placeholderIds, campaign.id]);
    await query('DELETE FROM campaigns WHERE id=$1', [campaign.id]);
    await query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    if (client) await client.query('ROLLBACK');
    next(err);
  } finally { client?.release(); }
});

module.exports = router;
