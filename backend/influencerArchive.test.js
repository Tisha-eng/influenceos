'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),express=require('express'),jwt=require('jsonwebtoken');
test('archive keeps historical associations, filters active and archived, restores and rejects stale or hard delete',async()=>{
 const originalSecret=process.env.JWT_SECRET;process.env.JWT_SECRET='synthetic-archive-test-secret';
 const token=jwt.sign({id:'synthetic',role:'member'},process.env.JWT_SECRET);
 const row={id:'creator',name:'Test Profile',followers:100,archived_at:null,edit_version:'1'}, campaign=[{id:'history',name:'Historical campaign'}], payment=[{id:'paid',amount:1500,status:'paid'}], audit=[];
 let snapshot=null,failAudit=false;const queries=[];
 const query=async(sql,args=[])=>{
  queries.push(sql);
  if(sql==='BEGIN'){snapshot={row:{...row},audit:audit.slice()};return {rows:[]};}
  if(sql==='ROLLBACK'){if(snapshot){Object.assign(row,snapshot.row);audit.splice(0,audit.length,...snapshot.audit);}return {rows:[]};}
  if(sql==='COMMIT'){snapshot=null;return {rows:[]};}
  if(sql.startsWith('SELECT COUNT(*) FROM influencers'))return {rows:[{count:Number(sql.includes('archived_at IS NOT NULL')?!!row.archived_at:!row.archived_at)}]};
  if(sql.startsWith('SELECT * FROM influencers WHERE'))return {rows:(sql.includes('archived_at IS NOT NULL')?!!row.archived_at:!row.archived_at)?[{...row}]:[]};
  if(sql.startsWith('SELECT *, xmin'))return {rows:[{...row}]};
  if(sql.startsWith('SELECT id,archived_at,xmin'))return {rows:[{id:row.id,archived_at:row.archived_at,edit_version:row.edit_version}]};
  if(sql.startsWith('SELECT c.id, c.name'))return {rows:campaign.slice()};
  if(sql.startsWith('SELECT p.id, p.campaign_influencer_id'))return {rows:payment.slice()};
  if(sql.startsWith('UPDATE influencers SET archived_at')){row.archived_at=args[0]?'2026-12-31T00:00:00Z':null;row.edit_version=String(Number(row.edit_version)+1);return {rows:[{id:row.id,archived_at:row.archived_at,edit_version:row.edit_version}]};}
  if(sql.startsWith('INSERT INTO activity_log')){if(failAudit)throw Error('audit');audit.push(args);return {rows:[]};}
  throw Error('Unexpected SQL '+sql);
 };
 const db={query,getClient:async()=>({query,release(){}})};
 const old=Module._load;Module._load=function(n,p,i){if(n==='../db'&&/\/routes\/influencers\.js$/.test(p?.filename))return db;return old.call(this,n,p,i);};
 const app=express();app.use(express.json());try{app.use('/api/influencers',require('./routes/influencers'));}finally{Module._load=old;}
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port+'/api/influencers';
 const call=async(path='',method='GET',body)=>{const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};};
 const archive=(archived,expected_version=row.edit_version)=>call('/creator/archive','PATCH',{archived,expected_version});
 try{
  assert.equal((await call()).body.total,1);assert.equal((await call('?archive=archived')).body.total,0);
  assert.equal((await call('?archive=unknown')).status,400);
  assert.equal((await archive(true,'0')).status,409);assert.equal(row.archived_at,null);
  assert.equal((await archive('true')).status,400);
  assert.equal((await archive(true)).status,200);assert.ok(row.archived_at);assert.equal(audit.length,1);
  assert.equal((await call()).body.total,0);assert.equal((await call('?archive=archived')).body.total,1);
  const detail=(await call('/creator')).body;assert.deepEqual(detail.campaigns,campaign);assert.deepEqual(detail.payments,payment);assert.equal(detail.followers,100);
  assert.equal((await call('/creator','DELETE')).status,405);assert.equal((await archive(true)).status,200);assert.equal(audit.length,1);
  assert.equal((await archive(false)).status,200);assert.equal(row.archived_at,null);assert.equal((await call()).body.total,1);assert.equal(audit.length,2);
  failAudit=true;assert.equal((await archive(true)).status,500);assert.equal(row.archived_at,null);assert.equal(audit.length,2);
  assert(!queries.some(q=>/^DELETE|^UPDATE campaign_influencers|^UPDATE payments/.test(q)));
 }finally{if(originalSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=originalSecret;await new Promise(r=>server.close(r));}
});
