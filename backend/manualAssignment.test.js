'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseManualAssignment, addManualAssignment } = require('./manualAssignment');
const creator = '10000000-0000-4000-8000-000000000001';
const campaign = '10000000-0000-4000-8000-000000000002';
const actor = '10000000-0000-4000-8000-000000000003';
const request = { influencer_id:creator, agreed_rate:'10000', deliverable_count:'2', content_type:'reel', genre:'Awareness', payment_amount_basis:'assignment_total' };

test('manual amount explicitly means total for all deliverables, no multiplication',()=>{
  assert.equal(parseManualAssignment(request).agreed_rate,10000);
  assert.equal(parseManualAssignment(request).deliverable_count,2);
  assert.throws(()=>parseManualAssignment({...request,payment_amount_basis:undefined}),/confirm the agreed total/);
  assert.throws(()=>parseManualAssignment({...request,payment_amount_basis:'per_deliverable'}),/confirm the agreed total/);
  for(const bad of [-1,'10.20','1e3','2147483648',true,'NaN']) assert.throws(()=>parseManualAssignment({...request,agreed_rate:bad}),/whole number/);
  assert.throws(()=>parseManualAssignment({...request,deliverable_count:0}),/whole number/);
  for(const blank of ['',undefined,null,'0']) assert.equal(parseManualAssignment({...request,agreed_rate:blank,payment_amount_basis:undefined}).agreed_rate,0);
});

// Simulated independent transactions with a per-campaign lock; SQL correctness
// and actual FK/rollback semantics are also exercised separately against Postgres.
function scenario(existing=null,payments=[],options={}) {
  const state={assignment:existing?{...existing}:null,payments:payments.map(p=>({...p})),activities:[]};
  const calls=[];let lock=Promise.resolve(),serial=0;
  async function run(input) {
    const id=++serial;let release,snapshot;
    const client={query:async(sql,args=[])=>{
      calls.push({id,sql,args});
      if(sql.startsWith('SELECT id FROM campaigns')) {
        const previous=lock;
        lock=new Promise(resolve=>{release=resolve});await previous;
        snapshot=structuredClone(state);
        return {rows:[{id:campaign}]};
      }
      if(sql.startsWith('SELECT id, archived_at FROM influencers')){assert.match(sql,/FOR SHARE/);return {rows:[{id:creator,archived_at:options.archived?'2026-12-31':null}]};}
      if(sql.startsWith('INSERT INTO campaign_influencers')) {
        if(state.assignment)return {rows:[]};
        state.assignment={id:'assignment',campaign_id:args[0],influencer_id:args[1],agreed_rate:args[2],content_type:args[3],deliverable_count:args[4],genre:args[5],notes:args[6]};
        return {rows:[{...state.assignment}]};
      }
      if(sql.startsWith('SELECT * FROM campaign_influencers'))return {rows:state.assignment?[{...state.assignment}]:[]};
      if(sql.startsWith('SELECT id FROM payments'))return {rows:state.payments.map(p=>({id:p.id}))};
      if(sql.startsWith('INSERT INTO payments')) {
        if(options.failPayment)throw Error('synthetic payment insert failure');
        const row={id:'generated',assignment_id:args[0],amount:args[3],status:'pending'};state.payments.push(row);return {rows:[{id:row.id}]};
      }
      if(sql.startsWith('INSERT INTO activity_log')) {
        if(options.failAudit)throw Error('synthetic audit failure');
        state.activities.push(JSON.parse(args[2]));return {rows:[]};
      }
      throw Error('Unexpected SQL '+sql);
    }};
    try {
      const result=await addManualAssignment(client,campaign,actor,input);
      if(result.error)Object.assign(state,snapshot);
      return result;
    } catch(error){Object.assign(state,snapshot);throw error}finally{release?.()}
  }
  return {state,run,calls};
}
test('concurrent identical submissions create one assignment and one generated total obligation',async()=>{
  const {state,run,calls}=scenario();
  const results=await Promise.all([run(parseManualAssignment(request)),run(parseManualAssignment(request))]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
  assert.equal(state.payments.length,1);
  assert.equal(state.payments[0].amount,10000);
  assert.equal(state.activities.length,1);
  assert.equal(state.activities[0].amount_basis,'assignment_total');
  assert.equal(calls.filter(c=>c.sql.startsWith('INSERT INTO payments')).length,1);
  assert.equal(calls.filter(c=>c.sql.includes('FROM campaigns WHERE id=$1 FOR UPDATE')).length,2);
});
test('concurrent conflicting fee requests reject one instead of overwriting or rebilling',async()=>{
  const {state,run}=scenario();
  const results=await Promise.all([run(parseManualAssignment(request)),run(parseManualAssignment({...request,agreed_rate:'25000'}))]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  assert.equal(state.assignment.agreed_rate,10000);
  assert.equal(state.payments.length,1);
  assert.equal(state.payments[0].amount,10000);
});
test('existing assignment replay never backfills, mutates or duplicates any historical payment',async()=>{
  const input=parseManualAssignment(request);
  const original={id:'assignment',...input};
  for(const historical of [[],[{id:'zero',amount:0,status:'pending'}],[{id:'paid',amount:10000,status:'paid'}],[{id:'invoice',amount:10000,invoice_number:'invoice'}],[{id:'part1',amount:5000},{id:'part2',amount:5000}]]) {
    const {state,run,calls}=scenario(original,historical);
    assert.equal((await run(input)).status,200);
    assert.equal((await run({...input,agreed_rate:20000})).status,409);
    assert.deepEqual(state.assignment,original);
    assert.deepEqual(state.payments,historical);
    assert.ok(!calls.some(c=>c.sql.startsWith('INSERT INTO payments')));
  }
});
test('blank or zero new assignment creates no payment and does not silently infer free work',async()=>{
  const {state,run}=scenario();
  const result=await run(parseManualAssignment({...request,agreed_rate:'',payment_amount_basis:undefined}));
  assert.equal(result.status,201);
  assert.equal(result.payment_created,false);
  assert.equal(state.payments.length,0);
  assert.equal(state.activities[0].generated_payment_id,null);
  assert.equal(state.activities[0].amount_basis,null);
});
test('existing unlinked payment history refuses new generation and rolls back the new assignment',async()=>{
  const historical=[{id:'old-payment',amount:5000,status:'paid'}];
  const {state,run}=scenario(null,historical);
  const result=await run(parseManualAssignment(request));
  assert.equal(result.status,409);
  assert.equal(state.assignment,null);
  assert.deepEqual(state.payments,historical);
});
test('payment or audit insertion failure rolls back the assignment and payment',async()=>{
  for(const options of [{failPayment:true},{failAudit:true}]) {
    const {state,run}=scenario(null,[],options);
    await assert.rejects(()=>run(parseManualAssignment(request)),/synthetic/);
    assert.equal(state.assignment,null);
    assert.equal(state.payments.length,0);
    assert.equal(state.activities.length,0);
  }
});

test('archived creators cannot be newly assigned or billed',async()=>{ const client={query:async(sql)=>{ if(sql.startsWith('SELECT id FROM campaigns'))return {rows:[{id:campaign}]};if(sql.startsWith('SELECT id, archived_at FROM influencers'))return {rows:[{id:creator,archived_at:'2026-12-31'}]};throw Error('Unexpected write to '+sql);}};const result=await addManualAssignment(client,campaign,actor,{influencer_id:creator});assert.equal(result.status,409);assert.match(result.error,/archived/i);});
