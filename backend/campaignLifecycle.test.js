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
const none = { assignments:false, payments:false, terms:false, files:false, texts:false };
function setup(campaign=empty, dependencies=none) {
  const calls=[];
  const client={ query: async (sql, params) => {
    calls.push({sql,params});
    if (sql.startsWith('SELECT id,')) return { rows:campaign ? [campaign] : [] };
    if (sql.startsWith('SELECT\n')) return { rows:[dependencies] };
    return { rows:[] };
  }, release:()=>calls.push({sql:'release'}) };
  db.query = async () => ({rows:[{relation:true,texts:true}]});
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
test('only admin may delete and exact name is required',async()=>{
  let calls=setup();assert.equal((await invoke('delete /:id',{confirmName:'Synthetic'},'member')).code,403);assert.equal(calls.length,0);
  calls=setup();assert.equal((await invoke('delete /:id',{confirmName:'wrong'})).code,400);assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
});
test('all dependent data and meaningful campaign state block deletion', async()=>{
  for(const name of Object.keys(none)) {
    const calls=setup(empty,{...none,[name]:true});assert.equal((await invoke('delete /:id',{confirmName:'Synthetic'})).code,409,name);
    assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')),name);
  }
  for(const campaign of [{...empty,brief:'text'},{...empty,has_file:true},{...empty,notes:'note'},{...empty,budget_total:1},{...empty,budget_spent:1},{...empty,actual_reach:0},{...empty,status:'completed'},{...empty,status:'active'}]) {
    const calls=setup(campaign);assert.equal((await invoke('delete /:id',{confirmName:'Synthetic'})).code,409);
    assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
  }
});
test('empty confirmed campaign deletes under lock and logs it',async()=>{
  const calls=setup();assert.equal((await invoke('delete /:id',{confirmName:'Synthetic'})).code,200);
  assert.ok(calls.some(c=>c.sql.includes('FOR UPDATE')));
  assert.ok(calls.some(c=>c.sql.startsWith('DELETE FROM campaigns')));
  assert.ok(calls.some(c=>c.sql.includes("'deleted'")));
  assert.ok(calls.some(c=>c.sql==='COMMIT'));
});
