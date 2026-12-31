'use strict';
// Optional actual PostgreSQL(WASM) integration fixture. Run:
// npm install --no-save --ignore-scripts @electric-sql/pglite
// node --test influencerDeletion.pg.test.js
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),jwt=require('jsonwebtoken'),Module=require('node:module');
let PGlite;try{({PGlite}=require('@electric-sql/pglite'));}catch{}
const ids=Object.fromEntries(Array.from({length:20},(_,i)=>['i'+(i+1),'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')]));
const {i1:admin,i2:member,i3:target,i4:other,i5:clientId,i6:c1,i7:c2,i8:a1,i9:a2,i10:o1,i11:p1,i12:p2,i13:p3,i14:p4,i15:p5,i16:term,i17:ambiguous,i18:ambiguous2,i19:unknown}=ids;
test('permanent influencer deletion: real PostgreSQL constraints, rollback, authorization, exact stale impact and related history', {skip:!PGlite},async()=>{
 const pg=new PGlite();
 await pg.exec(`
 CREATE TABLE users(id uuid PRIMARY KEY,role text);
 CREATE TABLE clients(id uuid PRIMARY KEY,name text);
 CREATE TABLE campaigns(id uuid PRIMARY KEY,client_id uuid REFERENCES clients(id),name text,budget_spent integer,actual_reach integer,actual_eng_rate numeric);
 CREATE TABLE influencers(id uuid PRIMARY KEY,name text,platform text,platform_link text);
 CREATE TABLE campaign_influencers(id uuid PRIMARY KEY,campaign_id uuid REFERENCES campaigns(id) ON DELETE CASCADE,influencer_id uuid REFERENCES influencers(id) ON DELETE CASCADE,actual_reach integer,actual_views integer,agreed_rate integer,status text);
 CREATE TABLE payments(id uuid PRIMARY KEY,campaign_influencer_id uuid REFERENCES campaign_influencers(id) ON DELETE CASCADE,influencer_id uuid REFERENCES influencers(id),campaign_id uuid REFERENCES campaigns(id),amount integer NOT NULL,status text,invoice_pdf bytea,invoice_filename text,invoice_number text);
 CREATE TABLE campaign_payment_terms(id uuid PRIMARY KEY,campaign_id uuid REFERENCES campaigns(id) ON DELETE CASCADE,amount integer,invoice_pdf bytea);
 CREATE TABLE activity_log(user_id uuid REFERENCES users(id),entity_type text,entity_id uuid,action text,changes jsonb);
 INSERT INTO users VALUES('${admin}','admin'),('${member}','member');
 INSERT INTO clients VALUES('${clientId}','Synthetic University');
 INSERT INTO campaigns VALUES('${c1}','${clientId}','Synthetic one',7777,111,2.5),('${c2}','${clientId}','Synthetic two',8000,222,3.5);
 INSERT INTO influencers VALUES('${target}','Skydive synthetic','Instagram','https://instagram.com/example'),('${other}','Other synthetic','YT','https://youtube.com/@example');
 INSERT INTO campaign_influencers VALUES('${a1}','${c1}','${target}',100,1000,1500,'paid'),('${a2}','${c2}','${target}',200,2000,1000,'pending'),('${o1}','${c1}','${other}',50,500,900,'paid');
 INSERT INTO payments VALUES('${p1}','${a1}','${target}','${c1}',1500,'paid',decode('01','hex'),'target.pdf','target-invoice'),
 ('${p2}','${a2}',NULL,'${c2}',1000,'pending',NULL,NULL,NULL),
 ('${p3}',NULL,'${target}','${c1}',700,'overdue',NULL,NULL,NULL),
 ('${p4}','${o1}','${other}','${c1}',900,'paid',decode('0203','hex'),'other.pdf','other-invoice'),
 ('${p5}',NULL,'${other}','${c2}',400,'pending',NULL,NULL,NULL);
 INSERT INTO campaign_payment_terms VALUES('${term}','${c1}',20000,decode('0405','hex'));
 `);
 // One in-memory PostgreSQL connection; serialize app transactions as a fixture
 // would a pool checkout. Production also takes explicit real table locks.
 let last=Promise.resolve();
 const seen=[];
 const db={getClient:async()=>{let release;const prev=last;last=new Promise(r=>release=r);await prev;return {query:async(sql,params)=>{seen.push(sql);return pg.query(sql,params);},release};}};
 const secretBefore=process.env.JWT_SECRET;process.env.JWT_SECRET='synthetic-only-delete-secret';
 const token=id=>jwt.sign({id,role:'admin'},process.env.JWT_SECRET);
 const app=express();app.use(express.json());const oldLoad=Module._load;Module._load=function(name,parent,isMain){if(name==='../db'&&parent?.filename?.endsWith('influencers.js'))return db;return oldLoad.call(this,name,parent,isMain);};try{app.use('/api/influencers',require('./routes/influencers'));}finally{Module._load=oldLoad;}
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port+'/api/influencers/'+target;
 const call=async(method='GET',body,actor=admin)=>{const r=await fetch(base+(method==='GET'?'/deletion-preview':''),{method,headers:{Authorization:'Bearer '+token(actor),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};};
 const confirm=p=>({confirmName:p.name,confirmRelatedHistory:true,expectedToken:p.previewToken});
 const tally=async table=>Number((await pg.query('SELECT COUNT(*) FROM '+table)).rows[0].count);
 const snapshot=async()=>JSON.stringify((await pg.query('SELECT * FROM campaigns ORDER BY id')).rows);
 try{
  assert.equal((await call('GET',undefined,member)).status,403);
  assert.equal((await call('GET',undefined,ids.i20)).status,403);
  let preview=await call();assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.canDelete,true,JSON.stringify(preview.body));
  assert.equal(preview.body.impact.assignments,2);assert.equal(preview.body.impact.payments,3);assert.equal(preview.body.impact.invoices,1);assert.equal(preview.body.impact.total_amount,'3200');
  assert.equal(preview.body.impact.campaigns.length,2);
  assert.equal((await call('DELETE',{...confirm(preview.body),confirmRelatedHistory:false})).status,400);
  assert.equal((await call('DELETE',{...confirm(preview.body),confirmName:'Other synthetic'})).status,400);
  assert.equal((await call('DELETE',confirm(preview.body),member)).status,403);
  await pg.query('UPDATE users SET role=$1 WHERE id=$2',['member',admin]);assert.equal((await call('DELETE',confirm(preview.body))).status,403);
  await pg.query('UPDATE users SET role=$1 WHERE id=$2',['admin',admin]);
  await pg.query('UPDATE payments SET amount=amount+1 WHERE id=$1',[p1]);assert.equal((await call('DELETE',confirm(preview.body))).status,409);
  assert.equal(await tally('payments'),5);assert.equal(await tally('campaign_influencers'),3);assert.equal(await tally('influencers'),2);
  await pg.exec(`INSERT INTO payments VALUES('${ambiguous}','${o1}','${target}','${c1}',100,'paid',NULL,NULL,NULL),('${ambiguous2}','${a1}','${other}','${c1}',200,'paid',NULL,NULL,NULL)`);
  preview=await call();assert.equal(preview.body.canDelete,false);assert.match(preview.body.blockers.join(' '),/conflicting creator/);assert.equal((await call('DELETE',confirm(preview.body))).status,409);assert.equal(await tally('payments'),7);
  await pg.query('DELETE FROM payments WHERE id=ANY($1::uuid[])',[[ambiguous,ambiguous2]]);
  await pg.exec('CREATE TABLE future_related(id uuid PRIMARY KEY,payment_id uuid REFERENCES payments(id) ON DELETE CASCADE)');
  await pg.query('INSERT INTO future_related VALUES($1,$2)',[unknown,p1]);
  preview=await call();assert.equal(preview.body.canDelete,false);assert.match(preview.body.blockers.join(' '),/Additional database/);assert.equal((await call('DELETE',confirm(preview.body))).status,409);assert.equal(await tally('future_related'),1);
  await pg.exec('DROP TABLE future_related');
  await pg.exec("CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END; $$; CREATE TRIGGER reject_audit BEFORE INSERT ON activity_log FOR EACH ROW EXECUTE FUNCTION reject_audit()");
  preview=await call();assert.equal(preview.body.impact.total_amount,'3201');const beforeCampaigns=await snapshot();
  assert.equal((await call('DELETE',confirm(preview.body))).status,500);assert.equal(await tally('influencers'),2);assert.equal(await tally('payments'),5);assert.equal(await tally('campaign_influencers'),3);
  await pg.exec('DROP TRIGGER reject_audit ON activity_log; DROP FUNCTION reject_audit()');
  preview=await call();const results=await Promise.all([call('DELETE',confirm(preview.body)),call('DELETE',confirm(preview.body))]);assert.deepEqual(results.map(r=>r.status).sort(),[200,404],JSON.stringify(results));
  assert.equal(await tally('influencers'),1);assert.equal(await tally('campaign_influencers'),1);assert.equal(await tally('payments'),2);assert.equal(await tally('campaigns'),2);assert.equal(await tally('clients'),1);assert.equal(await tally('campaign_payment_terms'),1);
  assert.equal(await snapshot(),beforeCampaigns);
  assert.equal((await pg.query('SELECT amount,octet_length(invoice_pdf) as bytes FROM payments WHERE id=$1',[p4])).rows[0].amount,900);
  assert.equal((await pg.query('SELECT octet_length(invoice_pdf) as bytes FROM payments WHERE id=$1',[p4])).rows[0].bytes,2);
  assert.equal((await pg.query('SELECT octet_length(invoice_pdf) as bytes FROM campaign_payment_terms WHERE id=$1',[term])).rows[0].bytes,2);
  const remaining=(await pg.query('SELECT SUM(amount) AS total FROM payments')).rows[0].total;assert.equal(Number(remaining),1300);
  const audit=(await pg.query('SELECT * FROM activity_log')).rows;assert.equal(audit.length,1);assert.equal(audit[0].entity_id,target);assert.deepEqual(audit[0].changes,{removed_assignments:2,removed_payments:3,affected_campaigns:2});
  assert(seen.some(sql=>/^LOCK TABLE influencers,campaign_influencers,payments,campaigns IN SHARE ROW EXCLUSIVE MODE/.test(sql)));
 }finally{if(secretBefore===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=secretBefore;await new Promise(r=>server.close(r));await pg.close();}
});
