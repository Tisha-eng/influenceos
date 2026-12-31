// A manual assignment's agreed rate is the total creator fee for all deliverables.
// Older imports/rates are not reinterpreted or backfilled here.
const TOTAL_BASIS = 'assignment_total';
function integerValue(value, label, min, fallback) {
  if (value === '' || value === undefined || value === null) {
    if (fallback !== undefined) return fallback;
    throw Error('Enter ' + label + '.');
  }
  if ((typeof value !== 'string' && typeof value !== 'number') ||
      (typeof value === 'string' && !/^\d+$/.test(value.trim())))
    throw Error(label + ' must be a whole number.');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > 2147483647)
    throw Error(label + ' must be a whole number between ' + min + ' and 2147483647.');
  return number;
}
function optionalText(value, label, max) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) throw Error('Invalid ' + label + '.');
  return value;
}
function parseManualAssignment(body) {
  const influencerId = body?.influencer_id;
  if (typeof influencerId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(influencerId))
    throw Error('Choose an influencer.');
  const amount = integerValue(body.agreed_rate, 'Agreed total fee', 0, 0);
  const count = integerValue(body.deliverable_count, 'Deliverable count', 1, 1);
  if (amount > 0 && body.payment_amount_basis !== TOTAL_BASIS)
    throw Error('Refresh the campaign page and confirm the agreed total fee for all deliverables.');
  return {
    influencer_id: influencerId,
    agreed_rate: amount,
    deliverable_count: count,
    content_type: optionalText(body.content_type, 'content type', 100),
    genre: optionalText(body.genre, 'genre', 100),
    notes: optionalText(body.notes, 'notes', 50000),
  };
}

function matchesAssignment(existing, input) {
  return Number(existing.agreed_rate || 0) === input.agreed_rate &&
    Number(existing.deliverable_count) === input.deliverable_count &&
    ['content_type','genre','notes'].every(key => (existing[key] || null) === input[key]);
}

// Called only within the campaign transaction; the campaign row lock serializes
// manual adds, bulk confirms and deletion. The assignment unique key is the
// generation boundary: only the transaction that INSERTs a new assignment may
// insert its first generated payment. Never impose uniqueness on all installments.
async function addManualAssignment(client, campaignId, actorId, input) {
  const campaign = await client.query('SELECT id FROM campaigns WHERE id=$1 FOR UPDATE', [campaignId]);
  if (!campaign.rows.length) return { status:404, error:'Campaign not found.' };
  const creator = await client.query('SELECT id, archived_at FROM influencers WHERE id=$1 FOR SHARE', [input.influencer_id]);
  if (!creator.rows.length) return { status:404, error:'Influencer not found.' };
  if(creator.rows[0].archived_at) return { status:409,error:'This influencer is archived. Restore the profile before adding a new assignment.' };
  const values = [campaignId,input.influencer_id,input.agreed_rate,input.content_type,input.deliverable_count,input.genre,input.notes];
  const inserted = await client.query(
    `INSERT INTO campaign_influencers (campaign_id,influencer_id,agreed_rate,content_type,deliverable_count,genre,notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (campaign_id,influencer_id) DO NOTHING RETURNING *`, values);
  if (!inserted.rows.length) {
    const existing = (await client.query(
      'SELECT * FROM campaign_influencers WHERE campaign_id=$1 AND influencer_id=$2 FOR UPDATE',
      [campaignId,input.influencer_id])).rows[0];
    if (!existing) return { status:409, error:'Assignment changed. Refresh the campaign and try again.' };
    if (!matchesAssignment(existing,input)) {
      return { status:409, error:'This influencer is already assigned with different details. Existing assignment and payment history were not changed. Review the current assignment before changing its fee.' };
    }
    return { status:200, assignment:existing, already_assigned:true, payment_created:false };
  }
  const assignment = inserted.rows[0];
  let paymentId = null;
  if (input.agreed_rate > 0) {
    const existingHistory = await client.query(
      'SELECT id FROM payments WHERE campaign_id=$1 AND influencer_id=$2 FOR UPDATE',
      [campaignId,input.influencer_id]);
    if (existingHistory.rows.length)
      return { status:409, error:'Payment history already exists for this campaign and influencer. No new assignment or payment was saved. Review the existing payment records.' };
    const payment = await client.query(
      `INSERT INTO payments (campaign_influencer_id,influencer_id,campaign_id,amount,status)
        VALUES ($1,$2,$3,$4,'pending') RETURNING id`,
      [assignment.id,input.influencer_id,campaignId,input.agreed_rate]);
    paymentId = payment.rows[0].id;
  }
  // New payment provenance is recorded in the existing audit table. This is not
  // a heuristic that would relabel or modify existing historical records.
  await client.query(
    "INSERT INTO activity_log (user_id,entity_type,entity_id,action,changes) VALUES ($1,'campaign',$2,'assignment_added',$3)",
    [actorId,campaignId,JSON.stringify({
      assignment_id:assignment.id, influencer_id:input.influencer_id,
      generated_payment_id:paymentId, amount_basis:paymentId ? TOTAL_BASIS : null,
      agreed_total_fee:input.agreed_rate, deliverable_count:input.deliverable_count,
    })]);
  return { status:201, assignment, already_assigned:false, payment_created:Boolean(paymentId) };
}
module.exports = { parseManualAssignment, addManualAssignment, TOTAL_BASIS };
