'use strict';
const {createHash}=require('node:crypto');
const ADMIN_ERROR='Permanent influencer deletion requires a current BrandBikega administrator.';
const STALE_ERROR='The influencer or related records changed. Reopen Delete to review the latest impact.';
const validUUID=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

// The signed token identifies the account; the database is authoritative for role.
async function isAdmin(query,userId,lock=false){
  if(!validUUID(userId))return false;
  const row=(await query('SELECT role FROM users WHERE id=$1'+(lock?' FOR SHARE':''),[userId])).rows[0];
  return row?.role==='admin';
}
const expectedFKs=new Set([
  'campaign_influencers:influencers:influencer_id:id',
  'payments:influencers:influencer_id:id',
  'payments:campaign_influencers:campaign_influencer_id:id',
]);
async function unknownFKs(query){
  const {rows}=await query(`SELECT child.relname AS child, parent.relname AS parent,
    child_ns.nspname AS child_schema, parent_ns.nspname AS parent_schema,
    (SELECT string_agg(a.attname,',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(n,ord)
       JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n) AS child_columns,
    (SELECT string_agg(a.attname,',' ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY AS k(n,ord)
       JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.n) AS parent_columns
    FROM pg_constraint c JOIN pg_class child ON child.oid=c.conrelid
    JOIN pg_class parent ON parent.oid=c.confrelid
    JOIN pg_namespace child_ns ON child_ns.oid=child.relnamespace
    JOIN pg_namespace parent_ns ON parent_ns.oid=parent.relnamespace
    WHERE c.contype='f' AND parent_ns.nspname='public'
      AND parent.relname IN ('influencers','campaign_influencers','payments')
    ORDER BY child_ns.nspname,child.relname,c.conname`);
  return rows.filter(r=>r.child_schema!=='public'||!expectedFKs.has([r.child,r.parent,r.child_columns,r.parent_columns].join(':')));
}
function breakdown(payments){
  const byStatus=new Map();let total=0n;
  for(const row of payments){
    const amount=BigInt(row.amount);total+=amount;
    const status=row.status??'unspecified',prev=byStatus.get(status)||{count:0,amount:0n};
    byStatus.set(status,{count:prev.count+1,amount:prev.amount+amount});
  }
  return {total_amount:String(total),by_status:[...byStatus].sort(([a],[b])=>a.localeCompare(b)).map(([status,v])=>({status,count:v.count,amount:String(v.amount)}))};
}
async function impactFor(query,id,actor){
  const target=(await query('SELECT id,name,platform,platform_link,xmin::text AS version FROM influencers WHERE id=$1',[id])).rows[0];
  if(!target)return null;
  id=target.id;
  const assignments=(await query('SELECT id,campaign_id,xmin::text AS version FROM campaign_influencers WHERE influencer_id=$1 ORDER BY id',[id])).rows;
  // A payment can point to the target directly or via its assignment. Inspect both
  // paths so FK cascades cannot silently delete another creator's conflicting row.
  const candidates=(await query(`SELECT p.id,p.influencer_id,p.campaign_id,p.campaign_influencer_id,
    p.amount,p.status,p.xmin::text AS version,
    (p.invoice_pdf IS NOT NULL OR COALESCE(BTRIM(p.invoice_filename),'')<>'' OR COALESCE(BTRIM(p.invoice_number),'')<>'') AS has_invoice,
    ci.influencer_id AS linked_influencer_id,ci.campaign_id AS linked_campaign_id
    FROM payments p LEFT JOIN campaign_influencers ci ON ci.id=p.campaign_influencer_id
    WHERE p.influencer_id=$1 OR ci.influencer_id=$1 ORDER BY p.id`,[id])).rows;
  const blockers=[];
  const ambiguous=p=>p.influencer_id!==null&&p.influencer_id!==id||
    (p.campaign_influencer_id!==null&&(p.linked_influencer_id!==id||
      (p.campaign_id!==null&&p.campaign_id!==p.linked_campaign_id)));
  const conflicts=candidates.filter(ambiguous);
  if(conflicts.length)blockers.push(conflicts.length+' payment record(s) have conflicting creator or campaign links. Correct those links before deleting; no records will be changed.');
  const unknown=await unknownFKs(query);
  if(unknown.length)blockers.push('Additional database relationships require review before permanent deletion. No records will be changed.');
  const payments=candidates.filter(p=>!ambiguous(p));
  const linkedCampaigns=[...new Set([...assignments.map(a=>a.campaign_id),...payments.flatMap(p=>[p.campaign_id,p.linked_campaign_id])].filter(Boolean))].sort();
  const campaigns=linkedCampaigns.length?(await query(`SELECT c.id,c.name,c.xmin::text AS version,
    (SELECT COUNT(*)::int FROM campaign_influencers a WHERE a.campaign_id=c.id) AS assignment_count,
    (SELECT COUNT(*)::int FROM payments p WHERE p.campaign_id=c.id OR EXISTS(SELECT 1 FROM campaign_influencers a WHERE a.id=p.campaign_influencer_id AND a.campaign_id=c.id)) AS payment_count
    FROM campaigns c WHERE c.id=ANY($1::uuid[]) ORDER BY c.id`,[linkedCampaigns])).rows:[];
  if(campaigns.length!==linkedCampaigns.length)blockers.push('Some related campaign links cannot be resolved. No records will be changed.');
  const impact={assignments:assignments.length,payments:payments.length,invoices:payments.filter(p=>p.has_invoice).length,
    ...breakdown(payments),
    campaigns:campaigns.map(c=>{
      const removed=assignments.filter(a=>a.campaign_id===c.id).length;
      const affected=payments.filter(p=>p.campaign_id===c.id||p.linked_campaign_id===c.id);
      return {id:c.id,name:c.name,removed_assignments:removed,remaining_assignments:c.assignment_count-removed,
        removed_payments:affected.length,remaining_payments:c.payment_count-affected.length};
    })};
  const previewToken=createHash('sha256').update(JSON.stringify([actor,target,assignments,candidates,campaigns,unknown,blockers])).digest('hex');
  return {target,assignments,payments,impact,blockers,previewToken};
}
function publicPreview(result){
  const {target,impact,blockers,previewToken}=result;
  return {name:target.name,platform:target.platform,profile:target.platform_link,impact,blockers,canDelete:!blockers.length,previewToken};
}
// Lock every known table whose writes could change the preview or cascade scope.
// Lock before recomputing, then explicitly delete the exact reviewed row IDs.
function mountInfluencerDeletion(router,db){
  router.get('/:id/deletion-preview',async(req,res)=>{
    let client;
    try{
      if(!validUUID(req.params.id))return res.status(400).json({error:'Invalid influencer ID.'});
      client=await db.getClient();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const query=client.query.bind(client);
      if(!await isAdmin(query,req.user.id)){await query('ROLLBACK');return res.status(403).json({error:ADMIN_ERROR});}
      const result=await impactFor(query,req.params.id,req.user.id);
      if(!result){await query('ROLLBACK');return res.status(404).json({error:'Influencer not found.'});}
      await query('COMMIT');return res.json(publicPreview(result));
    }catch(err){if(client)try{await client.query('ROLLBACK');}catch{}return res.status(500).json({error:'Unable to preview influencer deletion.'});}
    finally{client?.release();}
  });
  router.delete('/:id',async(req,res)=>{
    const {confirmName,confirmRelatedHistory,expectedToken}=req.body||{};
    if(!validUUID(req.params.id)||typeof confirmName!=='string'||confirmRelatedHistory!==true||typeof expectedToken!=='string'||!/^[a-f0-9]{64}$/.test(expectedToken))
      return res.status(400).json({error:'Review the deletion impact, type the exact influencer name and confirm permanent removal of linked payment and campaign history.'});
    let client;
    try{
      client=await db.getClient();await client.query('BEGIN');
      const query=client.query.bind(client);
      const fail=async(status,error)=>{await query('ROLLBACK');return res.status(status).json({error});};
      await query("SET LOCAL lock_timeout='5s'");await query("SET LOCAL statement_timeout='30s'");
      if(!await isAdmin(query,req.user.id,true))return await fail(403,ADMIN_ERROR);
      // SHARE ROW EXCLUSIVE excludes concurrent writers while allowing normal reads.
      // No campaign row UPDATE lock is needed; we preserve manually entered fields.
      await query('LOCK TABLE influencers,campaign_influencers,payments,campaigns IN SHARE ROW EXCLUSIVE MODE');
      const result=await impactFor(query,req.params.id,req.user.id);
      if(!result)return await fail(404,'Influencer not found.');
      if(confirmName!==result.target.name)return await fail(400,'Type the exact influencer name before deleting.');
      if(result.previewToken!==expectedToken)return await fail(409,STALE_ERROR);
      if(result.blockers.length)return await fail(409,result.blockers.join(' '));
      // Do not guess at manually recorded campaign totals or rewrite campaign/client terms.
      // Live assignment counts and payment-based dashboard totals recalculate from remaining rows.
      if(result.payments.length){
        const removed=await query('DELETE FROM payments WHERE id=ANY($1::uuid[]) RETURNING id',[result.payments.map(p=>p.id)]);
        if(removed.rows.length!==result.payments.length)return await fail(409,STALE_ERROR);
      }
      if(result.assignments.length){
        const removed=await query('DELETE FROM campaign_influencers WHERE id=ANY($1::uuid[]) RETURNING id',[result.assignments.map(a=>a.id)]);
        if(removed.rows.length!==result.assignments.length)return await fail(409,STALE_ERROR);
      }
      const removed=await query('DELETE FROM influencers WHERE id=$1 RETURNING id',[req.params.id]);
      if(removed.rows.length!==1)return await fail(409,STALE_ERROR);
      // Minimal audit, no raw payment, invoice, name, profile or financial details.
      await query("INSERT INTO activity_log (user_id,entity_type,entity_id,action,changes) VALUES ($1,'influencer',$2,'deleted',$3)",
        [req.user.id,req.params.id,JSON.stringify({removed_assignments:result.impact.assignments,removed_payments:result.impact.payments,affected_campaigns:result.impact.campaigns.length})]);
      await query('COMMIT');return res.json({success:true});
    }catch(err){if(client)try{await client.query('ROLLBACK');}catch{}
      return res.status(['55P03','40P01','40001'].includes(err.code)?409:500).json({error:'Deletion was not completed. Refresh the preview and try again.'});}
    finally{client?.release();}
  });
}
module.exports={mountInfluencerDeletion,impactFor,publicPreview,isAdmin};
