const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { youtubeProfile, lookupUrl, readChannel, changesYoutubeIdentity, nonnegativeInteger } = require('../youtubeRefresh');

const { instagramProfile, changesInstagramIdentity, getConfig, lookupInstagram, provenance, InstagramError } = require('../instagramRefresh');
const instagramInFlight=new Set();

// Standard Access pilot: only the verified app owner's existing BrandBikega
// account may invoke this provider. JWT email alone is not enough to establish
// a current unique user; reject a deleted or case-variant duplicate account.
const normalizedEmail=value=>typeof value==='string'?value.trim().toLowerCase():'';
async function pilotOwnerAuthorized(user){
  const owner=normalizedEmail(process.env.META_REFRESH_OWNER_EMAIL);
  if(!owner||!/^\S+@\S+\.\S+$/.test(owner)||normalizedEmail(user?.email)!==owner||typeof user?.id!=='string')return false;
  const result=await db.query('SELECT id,email FROM users WHERE LOWER(email)=$1 LIMIT 2',[owner]);
  return result.rows.length===1&&String(result.rows[0].id)===user.id&&normalizedEmail(result.rows[0].email)===owner;
}
const ownerOnlyNotice={skipped:true,reason:'instagram_owner_only',
  message:'Instagram refresh is currently restricted to the verified Meta app owner. Saved counts were not changed.'};

router.use(auth);

// GET /api/influencers — list with filters
router.get('/', async (req, res) => {
  try {
    const { search, category, platform, region, sort = 'created_at', order = 'desc', page = 1, limit = 50 } = req.query;
    const archive = req.query.archive || 'active';
    if(!['active','archived'].includes(archive))return res.status(400).json({error:'Choose active or archived profiles.'});
    const conditions = [archive==='archived'?'archived_at IS NOT NULL':'archived_at IS NULL'];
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
      `SELECT * FROM influencers ${where} ORDER BY ${sortCol} ${sortDir}${['rate','followers','avg_views'].includes(sortCol) ? ' NULLS LAST' : ''} LIMIT $${p} OFFSET $${p+1}`,
      [...params, parseInt(limit), offset]
    );

    res.json({ total: parseInt(countResult.rows[0].count), data: dataResult.rows, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/influencers/:id
router.get('/:id', async (req, res) => {
  try {
    const inf = await db.query('SELECT *, xmin::text AS edit_version FROM influencers WHERE id=$1', [req.params.id]);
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
    const metrics = {};
    for (const key of ['followers', 'avg_views']) {
      const raw = f[key];
      if (raw === undefined || raw === null || raw === '') metrics[key] = null;
      else {
        const value = nonnegativeInteger(raw);
        if (value === null || value > 2147483647) return res.status(400).json({ error: 'Enter a valid non-negative whole number for followers and average views.' });
        metrics[key] = value;
      }
    }
    const result = await db.query(
      `INSERT INTO influencers (name, category, domain, platform, platform_link, followers, region,
        avg_views, rate, deliverables, phone_number, manager_phone, language, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [f.name, f.category, f.domain, f.platform, f.platform_link, metrics.followers, f.region,
       metrics.avg_views, f.rate||0, f.deliverables, f.phone_number, f.manager_phone, f.language, f.notes]
    );
    await db.query(`INSERT INTO activity_log (user_id, entity_type, entity_id, action) VALUES ($1,'influencer',$2,'created')`,
      [req.user.id, result.rows[0].id]);
    res.status(201).json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// PUT /api/influencers/:id
router.put('/:id', async (req, res) => {
  try {
    const {changes,expected_version,confirm_channel_change}=req.body||{};
    if(typeof expected_version!=='string'||!/^\d+$/.test(expected_version)||!changes||typeof changes!=='object'||Array.isArray(changes))
      return res.status(409).json({error:'Refresh this profile before editing.'});
    const allowed=['name','category','domain','platform','platform_link','followers','region','avg_views','rate','deliverables','phone_number','manager_phone','language','notes'];
    const keys=Object.keys(changes);
    if(!keys.length||keys.some(k=>!allowed.includes(k)))return res.status(400).json({error:'Choose valid profile fields to edit.'});
    const values={};
    for(const k of keys){
      let v=changes[k];
      if(['followers','avg_views','rate'].includes(k)){
        if(v===null||v==='')v=null;
        else {v=nonnegativeInteger(v);if(v===null||v>2147483647)return res.status(400).json({error:'Enter a valid non-negative whole number.'});}
      }else if(v!==null&&typeof v!=='string')return res.status(400).json({error:'Invalid profile field.'});
      if(['category','platform'].includes(k)&&v==='')v=null;
      values[k]=v;
    }
    const row=await db.query('SELECT *, xmin::text AS edit_version FROM influencers WHERE id=$1',[req.params.id]);
    if(!row.rows.length)return res.status(404).json({error:'Not found'});
    const previous=row.rows[0];
    if(previous.edit_version!==expected_version)return res.status(409).json({error:'This profile changed. Reload it before saving.'});
    const instagramIdentityChanged=changesInstagramIdentity(previous,{...previous,...values});
    if(changesYoutubeIdentity(previous,{...previous,...values})||instagramIdentityChanged){
      if(confirm_channel_change!==true)return res.status(409).json({error:'Confirm the profile change; existing roster stats will become unavailable.'});
      if(keys.some(k=>k==='followers'||k==='avg_views'))return res.status(400).json({error:'Save the corrected profile first, then enter its own stats.'});
      values.followers=null;
      values.avg_views=null;
      if(instagramIdentityChanged)values.instagram_account_id=null;
    }
    // Manual edits are saved observations, not fresh Business Discovery metrics.
    if(Object.hasOwn(values,'followers')&&previous.instagram_followers_meta!=null)values.instagram_followers_meta=null;
    if(Object.hasOwn(values,'avg_views')&&previous.instagram_views_meta!=null)values.instagram_views_meta=null;
    const fields=Object.keys(values);
    const result=await db.query('UPDATE influencers SET '+fields.map((k,i)=>k+'=$'+(i+1)).join(', ')+' WHERE id=$'+(fields.length+1)+' AND xmin::text=$'+(fields.length+2)+' RETURNING *, xmin::text AS edit_version',[...fields.map(k=>values[k]),req.params.id,expected_version]);
    if(!result.rows.length)return res.status(409).json({error:'This profile changed. Reload it before saving.'});
    await db.query(`INSERT INTO activity_log (user_id, entity_type, entity_id, action, changes) VALUES ($1,'influencer',$2,'updated',$3)`,
      [req.user.id,req.params.id,JSON.stringify(values)]);
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

// PATCH /api/influencers/:id/archive — reversible roster removal, never deletes historical rows.
router.patch('/:id/archive', async (req,res) => {
  const { archived, expected_version }=req.body||{};
  if(typeof archived!=='boolean'||typeof expected_version!=='string'||!/^\d+$/.test(expected_version))
    return res.status(400).json({error:'Refresh this profile and choose Archive or Restore.'});
  let client;
  try{
    client=await db.getClient();
    await client.query('BEGIN');
    const current=(await client.query('SELECT id,archived_at,xmin::text AS edit_version FROM influencers WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!current){await client.query('ROLLBACK');return res.status(404).json({error:'Influencer not found.'});}
    if(current.edit_version!==expected_version){await client.query('ROLLBACK');return res.status(409).json({error:'This profile changed. Reload before archiving or restoring.'});}
    let saved=current;
    if(Boolean(current.archived_at)!==archived){
      saved=(await client.query('UPDATE influencers SET archived_at=CASE WHEN $1::boolean THEN NOW() ELSE NULL END WHERE id=$2 RETURNING id,archived_at,xmin::text AS edit_version',[archived,req.params.id])).rows[0];
      await client.query("INSERT INTO activity_log (user_id,entity_type,entity_id,action,changes) VALUES ($1,'influencer',$2,$3,$4)",[req.user.id,req.params.id,archived?'archived':'restored',JSON.stringify({archived})]);
    }
    await client.query('COMMIT');
    return res.json(saved);
  }catch(err){if(client)try{await client.query('ROLLBACK');}catch{}return res.status(500).json({error:'Unable to change archive state.'});}
  finally{client?.release();}
});

// Old clients must not cascade-delete campaign or payment history.
router.delete('/:id', (_req,res)=>res.status(405).json({error:'Permanent deletion is unavailable. Archive the influencer to remove them from the active pool without losing history.'}));

// GET /api/influencers/meta/domains
router.get('/meta/domains', async (req, res) => {
  const result = await db.query(`SELECT DISTINCT domain FROM influencers WHERE domain IS NOT NULL AND archived_at IS NULL ORDER BY domain`);
  res.json(result.rows.map(r => r.domain));
});

// POST /api/influencers/:id/refresh-stats — fetch live stats from YouTube
router.post('/:id/refresh-stats', async (req, res) => {
  try {
    const row = await db.query('SELECT *, xmin::text AS edit_version FROM influencers WHERE id=$1', [req.params.id]);
    if (!row.rows.length) return res.status(404).json({ error: 'Not found' });
    const inf = row.rows[0];

    if (inf.platform === 'Instagram') {
      const profile=instagramProfile(inf.platform_link,inf.platform);
      if(!profile)return res.status(400).json({error:'Use a valid Instagram profile link, not a Reel, post or other URL.'});
      const config=getConfig();
      if(!config)return res.json({skipped:true,reason:'instagram_oauth_required',
        message:'Instagram Business Discovery is not enabled with approved Meta authorization. Saved counts were not changed.'});
      if(!await pilotOwnerAuthorized(req.user))return res.json(ownerOnlyNotice);
      // Deployment gate: the reviewed additive migration must be applied first.
      if(!Object.hasOwn(inf,'instagram_account_id')||!Object.hasOwn(inf,'instagram_followers_meta')||!Object.hasOwn(inf,'instagram_views_meta'))
        return res.status(503).json({error:'Instagram refresh storage is not configured. Saved counts were not changed.'});
      if(instagramInFlight.has(inf.id))return res.status(409).json({error:'Instagram refresh is already running for this profile.'});
      if(instagramInFlight.size>=3)return res.status(429).json({error:'Instagram refresh is busy. Try again shortly.'});
      instagramInFlight.add(inf.id);
      try{
        const confirmation=req.body?.instagram_confirmation;
        if(confirmation&&confirmation.edit_version!==inf.edit_version)
          return res.status(409).json({error:'This profile changed. Refresh before confirming the Instagram account.'});
        const stats=await lookupInstagram(profile,config);
        if(!await pilotOwnerAuthorized(req.user))return res.json(ownerOnlyNotice);
        const current=await db.query('SELECT xmin::text AS edit_version FROM influencers WHERE id=$1',[inf.id]);
        if(current.rows[0]?.edit_version!==inf.edit_version)return res.status(409).json({error:'The profile or saved stats changed during refresh. No stats were overwritten.'});
        const sameAccount=inf.instagram_account_id===stats.account.id;
        const matchesConfirmation=confirmation?.account_id===stats.account.id&&confirmation?.username===stats.account.username&&confirmation?.edit_version===inf.edit_version;
        if(confirmation&&!matchesConfirmation)return res.status(409).json({error:'The returned Instagram account changed. Refresh and review it again.'});
        // Meta already verified the exact normalized username and stable target ID.
        // First-time binding is automatic; a changed saved stable ID still requires review.
        if(inf.instagram_account_id&&!sameAccount&&!matchesConfirmation)return res.json({skipped:true,reason:'instagram_account_review',edit_version:inf.edit_version,
          instagram_account_id:stats.account.id,instagram_username:stats.account.username,previous_instagram_account_id:inf.instagram_account_id,
          message:'Instagram returned a different stable account ID. Verify the account before replacing the saved identity and counts. Counts unavailable for the new account will be cleared.'});
        if(stats.followers===null&&stats.average===null)return res.json({skipped:true,reason:'instagram_incomplete',edit_version:inf.edit_version,
          message:'Instagram did not return usable counts. Saved stats and identity were not changed.'});
        const meta=provenance(stats,config);
        const rebinding=!!inf.instagram_account_id&&!sameAccount;
        const followers=stats.followers!==null?stats.followers:rebinding?null:inf.followers;
        const views=stats.average!==null?stats.average.value:rebinding?null:inf.avg_views;
        const followersMeta=meta.followers??(rebinding?null:inf.instagram_followers_meta);
        const viewsMeta=meta.avg_views??(rebinding?null:inf.instagram_views_meta);
        const saved=await db.query(
          'UPDATE influencers SET followers=$1, avg_views=$2, instagram_account_id=$3, instagram_followers_meta=$4, instagram_views_meta=$5 WHERE id=$6 AND xmin::text=$7 AND platform=$8 AND platform_link IS NOT DISTINCT FROM $9 RETURNING followers,avg_views,instagram_account_id,instagram_followers_meta,instagram_views_meta',
          [followers,views,stats.account.id,followersMeta,viewsMeta,inf.id,inf.edit_version,inf.platform,inf.platform_link]);
        if(!saved.rows.length)return res.status(409).json({error:'The profile or saved stats changed during refresh. No stats were overwritten.'});
        return res.json({updated:true,platform:'Instagram',...saved.rows[0],refreshed_fields:[...(meta.followers?['followers']:[]),...(meta.avg_views?['avg_views']:[])],
          unavailable:[...(meta.followers?[]:['followers']),...(meta.avg_views?[]:['average views'])]});
      }catch(err){
        if(err instanceof InstagramError)return res.json({skipped:true,reason:err.reason,message:err.message});
        return res.status(502).json({error:'Instagram refresh failed. No additional details were exposed.'});
      }finally{instagramInFlight.delete(inf.id);}
    }

    if (inf.platform !== 'YT') {
      return res.json({ skipped: true, reason: 'unsupported_platform',
        message: `Auto-refresh is not supported for ${inf.platform || 'this platform'}.` });
    }

    const profile=youtubeProfile(inf.platform_link,inf.platform);
    if(!profile)return res.status(400).json({error:'Use a valid YouTube channel profile URL, not a video or other link.'});
    const apiKey=process.env.YOUTUBE_API_KEY;
    if(!apiKey)return res.status(500).json({error:'YouTube refresh is not configured on the server.'});
    const ytRes=await fetch(lookupUrl(profile,apiKey),{signal:AbortSignal.timeout(12000)});
    if(!ytRes.ok)return res.status(502).json({error:'YouTube could not return channel statistics.'});
    const data=await ytRes.json();
    const stats=readChannel(data,profile);
    if(!stats)return res.status(404).json({error:'The requested YouTube channel could not be uniquely verified. No stats changed.'});
    if(profile.kind!=='channel'||stats.followers===null||stats.avg_views===null){
      const current=await db.query('SELECT xmin::text AS edit_version FROM influencers WHERE id=$1',[inf.id]);
      if(current.rows[0]?.edit_version!==inf.edit_version)return res.status(409).json({error:'The profile or saved stats changed during refresh. No stats were overwritten.'});
    }
    // A mutable handle or legacy username may be reassigned. Without stored
    // provider-ID provenance, report the resolved channel for explicit review
    // rather than writing counts as if it were a known identity.
    if(profile.kind!=='channel')return res.json({skipped:true,reason:'channel_review',edit_version:inf.edit_version,channel_url:'https://www.youtube.com/channel/'+stats.id,channel_title:stats.title,
      message:'Confirm the resolved channel before saving stats. No stats changed.'});
    // A partial response is not a fresh pair of statistics. Existing values
    // are saved observations only; never synthesize zero or a denominator.
    if(stats.followers===null||stats.avg_views===null)return res.json({skipped:true,reason:'incomplete_statistics',edit_version:inf.edit_version,
      unavailable:[...(stats.followers===null?['subscribers']:[]),...(stats.avg_views===null?['average views']:[])],
      message:'YouTube did not return complete public statistics. Saved stats were not refreshed.'});
    const saved=await db.query('UPDATE influencers SET followers=$1, avg_views=$2 WHERE id=$3 AND xmin::text=$4 AND platform=$5 AND platform_link IS NOT DISTINCT FROM $6 AND followers IS NOT DISTINCT FROM $7 AND avg_views IS NOT DISTINCT FROM $8 RETURNING followers,avg_views',
      [stats.followers,stats.avg_views,inf.id,inf.edit_version,inf.platform,inf.platform_link,inf.followers,inf.avg_views]);
    if(!saved.rows.length)return res.status(409).json({error:'The profile or saved stats changed during refresh. No stats were overwritten.'});
    res.json({updated:true,followers:saved.rows[0].followers,avg_views:saved.rows[0].avg_views,video_count:stats.video_count});
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
