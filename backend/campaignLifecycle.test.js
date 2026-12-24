'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const routes = new Map();
const router = new Proxy({}, { get(_, method) {
  return (path, ...handlers) => { if (method !== 'use') routes.set(method + ' ' + path, handlers.at(-1)); };
}});
const db = {};
const original = Module._load;
Module._load = function(name, parent, isMain) {
  if (parent?.filename.endsWith('/routes/campaigns.js')) {
    if (name === 'express') return { Router: () => router };
    if (name === '../db') return db;
    if (name === '../middleware/auth') return () => {};
    if (name === 'multer') return Object.assign(() => ({ single: () => {}, array: () => {} }), { memoryStorage: () => ({}) });
  }
  return original.call(this, name, parent, isMain);
};
try { require('./routes/campaigns'); } finally { Module._load = original; }

const empty = { id:'1', name:'Synthetic', status:'planning', budget_total:0, budget_spent:0 };
const none = { assignments:[], payments:[], terms:[], files:[], texts:[] };
const zeroImpact = { assignments:0, files:0, texts:0, placeholders:0 };
function setup(campaign=empty, dependencies=none, accountExists=true, lockedAccountExists=accountExists) {
  const calls=[];
  const client={ query: async (sql, params) => {
    calls.push({sql,params});
    if (sql.startsWith('SELECT id FROM users')) return { rows: lockedAccountExists ? [{ id:'team-user' }] : [] };
    if (sql.startsWith('SELECT id, name') || sql.startsWith('SELECT id, status FROM campaigns')) return { rows:campaign ? [campaign] : [] };
    if (sql.includes('FROM campaign_influencers WHERE campaign_id')) return { rows: dependencies.assignments };
    if (sql.includes('FROM payments p WHERE')) return { rows: dependencies.payments };
    if (sql.includes('FROM campaign_payment_terms WHERE')) return { rows: dependencies.terms };
    if (sql.includes('FROM campaign_briefs WHERE')) return { rows: dependencies.files };
    if (sql.includes('FROM campaign_brief_texts WHERE')) return { rows: dependencies.texts };
    return { rows:[] };
  }, release:()=>calls.push({sql:'release'}) };
  db.query = async (sql,params) => {
    if (sql.startsWith('SELECT id FROM users')) return { rows:accountExists ? [{id:'team-user'}] : [] };
    if (sql.startsWith('SELECT to_regclass')) return {rows:[{relation:true,texts:true}]};
    return client.query(sql,params);
  };
  db.getClient=async()=>client;
  return calls;
}
async function invoke(route, body, role='admin') {
  const res={code:200,status(code){this.code=code;return this},json(body){this.body=body;return this}};
  await routes.get(route)({params:{id:'1'},body,user:{id:'admin',role}},res,e=>{throw e});
  return res;
}
test('status changes only status and audits the update', async()=>{
  const calls=setup();
  const r=await invoke('patch /:id/status',{status:'active',expectedStatus:'planning'});
  assert.equal(r.code,200);assert.equal(r.body.status,'active');
  assert.ok(calls.some(c=>c.sql==='UPDATE campaigns SET status=$1 WHERE id=$2'));
  assert.ok(calls.some(c=>c.sql.includes('status_changed')));
  assert.ok(calls.some(c=>c.sql==='COMMIT'));
});
test('status validation, stale compare and archive/restore',async()=>{
  setup();assert.equal((await invoke('patch /:id/status',{status:'bad',expectedStatus:'planning'})).code,400);
  const calls=setup();assert.equal((await invoke('patch /:id/status',{status:'completed',expectedStatus:'active'})).code,409);
  assert.ok(!calls.some(c=>c.sql.startsWith('UPDATE')));
  setup();assert.equal((await invoke('patch /:id/status',{status:'archived',expectedStatus:'planning'})).body.status,'archived');
  setup({...empty,status:'archived'});assert.equal((await invoke('patch /:id/status',{status:'planning',expectedStatus:'archived'})).body.status,'planning');
});
test('existing authenticated members and admins can delete, missing accounts cannot',async()=>{
  for(const role of ['member','admin']) {
    const calls=setup();
    assert.equal((await invoke('get /:id/deletion-preview',{},role)).body.canDelete,true);
    assert.equal((await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact:zeroImpact},role)).code,200);
    assert.ok(calls.some(c=>c.sql.includes('SELECT id FROM users')&&c.sql.includes('FOR SHARE')));
  }
  let calls=setup(empty,none,false);
  assert.equal((await invoke('get /:id/deletion-preview',{},'admin')).code,403);
  assert.equal((await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact:zeroImpact},'admin')).code,403);
  assert.equal(calls.length,0);
  calls=setup(empty,none,true,false);
  assert.equal((await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact:zeroImpact},'admin')).code,403);
  assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
});
test('exact name and fresh impact are required', async()=>{
  let calls=setup();assert.equal((await invoke('delete /:id',{confirmName:'wrong',expectedImpact:zeroImpact})).code,400);
  assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
  for(const expectedImpact of [undefined,{...zeroImpact,assignments:1}]) {
    calls=setup();assert.equal((await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact})).code,409);
    assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
  }
});
test('nonfinancial linked data, active campaign and budget estimate do not block deletion',async()=>{
  const dependencies={...none,assignments:[{id:'a',agreed_rate:0,status:'outreach'}],files:[{id:'f'}],texts:[{id:'t'}],payments:[{id:'p',placeholder:true}]};
  const campaign={...empty,status:'active',budget_total:100,notes:'note',brief:'legacy',has_file:true,actual_reach:1};
  const calls=setup(campaign,dependencies);
  const preview=await invoke('get /:id/deletion-preview',{},'member');
  assert.equal(preview.body.canDelete,true);assert.deepEqual(preview.body.impact,{assignments:1,files:2,texts:2,placeholders:1});
  const r=await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact:preview.body.impact},'member');
  assert.equal(r.code,200);
  assert.ok(calls.some(c=>c.sql.includes('FOR UPDATE OF p')));
  assert.ok(calls.some(c=>c.sql.startsWith('DELETE FROM payments')&&c.params[0][0]==='p'));
  assert.ok(calls.some(c=>c.sql.startsWith('DELETE FROM campaigns')));
  assert.ok(calls.some(c=>c.sql.includes("'deleted'")));
  assert.ok(calls.some(c=>c.sql==='COMMIT'));
});
test('financial records, terms, agreed fees and recorded spend remain protected', async()=>{
  for(const [campaign,dependencies] of [
    [empty,{...none,payments:[{id:'p',placeholder:false}]}],
    [empty,{...none,terms:[{id:'t'}]}],
    [empty,{...none,assignments:[{id:'a',agreed_rate:1,status:'outreach'}]}],
    [empty,{...none,assignments:[{id:'a',agreed_rate:0,status:'paid'}]}],
    [{...empty,budget_spent:1},none]
  ]) {
    const calls=setup(campaign,dependencies);
    const preview=await invoke('get /:id/deletion-preview',{});
    assert.equal(preview.body.canDelete,false);assert.ok(preview.body.blockers.length);
    assert.equal((await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact:preview.body.impact})).code,409);
    assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
  }
});
test('empty confirmed campaign deletes under lock and logs it',async()=>{
  const calls=setup();assert.equal((await invoke('delete /:id',{confirmName:'Synthetic',expectedImpact:zeroImpact})).code,200);
  assert.ok(calls.some(c=>c.sql.includes('FOR UPDATE')));
  assert.ok(calls.some(c=>c.sql.startsWith('DELETE FROM campaigns')));
  assert.ok(calls.some(c=>c.sql.includes("'deleted'")));
  assert.ok(calls.some(c=>c.sql==='COMMIT'));
});

test('an explicit valid new campaign status can repair an unknown or null legacy state', async()=>{
  for (const status of ['legacy_unknown',null]) {
    const calls=setup({...empty,status});
    assert.equal((await invoke('patch /:id/status',{status:'planning',expectedStatus:status})).code,200);
    assert.ok(calls.some(call=>call.sql==='UPDATE campaigns SET status=$1 WHERE id=$2'));
  }
  setup(); assert.equal((await invoke('patch /:id/status',{status:'planning'})).code,400);
  setup(); assert.equal((await invoke('post /',{status:'invalid'})).code,400);
  setup(); assert.equal((await invoke('put /:id',{status:'invalid'})).code,400);
});

test('assignment status edit affects only supplied fields and legacy aliases normalize', async()=>{
  const calls=[];
  db.query=async(sql,params)=>{calls.push({sql,params});return {rows:[{id:'assignment',status:params[0]}]};};
  assert.equal((await invoke('put /:id/influencers/:ciId',{status:'published'})).body.status,'content_live');
  assert.equal(calls[0].sql,'UPDATE campaign_influencers SET status=$1 WHERE id=$2 AND campaign_id=$3 RETURNING *');
  assert.equal((await invoke('put /:id/influencers/:ciId',{comments:'note'})).code,200);
  assert.equal(calls[1].sql,'UPDATE campaign_influencers SET comments=$1 WHERE id=$2 AND campaign_id=$3 RETURNING *');
  assert.equal((await invoke('put /:id/influencers/:ciId',{status:'invalid'})).code,400);
  assert.equal(calls.length,2);
});
