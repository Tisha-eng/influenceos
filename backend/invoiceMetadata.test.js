'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');
const jwt = require('jsonwebtoken');

test('ordinary financial JSON includes metadata only and downloads still return the distinct invoice bytes', async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'isolated-metadata-test-signing-value';
  const headers = { Authorization: 'Bearer ' + jwt.sign({id:'qa', role:'member'}, process.env.JWT_SECRET, {expiresIn:'5m'}) };
  const creatorPdf = Buffer.from('%PDF-1.4\nsynthetic creator invoice\n%%EOF\n');
  const clientPdf = Buffer.from('%PDF-1.4\nsynthetic client invoice\n%%EOF\n');
  const creator = {id:'payment', campaign_influencer_id:'assignment', influencer_id:'creator', campaign_id:'camp',
    amount:100, status:'pending', due_date:null, paid_date:null, payment_method:null, invoice_number:'QA1',
    notes:'ordinary notes', created_at:'2026-01-01', updated_at:'2026-01-02', invoice_filename:'Creator.pdf',
    invoice_pdf:creatorPdf};
  const term = {id:'term', campaign_id:'camp', package_name:'QA', term_label:'Advance', percentage:50,
    due_date:null, amount:100, gst:18, due_amount:118, status:'pending', created_at:'2026-01-01',
    updated_at:'2026-01-02', invoice_filename:'Client.pdf', invoice_pdf:clientPdf};

  // Model the returned columns, including wildcard behavior, rather than
  // pre-filtering the fixture. A wildcard regression will expose the buffer.
  function project(sql, row) {
    const clause = sql.match(/\bRETURNING\s+([\s\S]+)$/i)?.[1] ||
      sql.match(/^SELECT\s+([\s\S]+?)\s+FROM\b/i)?.[1];
    assert.ok(clause,sql);
    if (/(?:^|[,\s])(?:p\.)?\*(?:$|[,\s])/.test(clause)) return {...row};
    const output = {};
    for (const field of clause.split(',').map(x=>x.trim())) {
      const alias = field.match(/\s+as\s+(\w+)$/i)?.[1];
      const column = alias || field.replace(/^p\./,'');
      if (alias) output[alias] = alias === 'campaign_name' ? 'QA campaign' : 'QA creator';
      else {
        assert.ok(Object.hasOwn(row,column), 'unknown metadata column: '+column);
        output[column] = row[column];
      }
    }
    return output;
  }
  const db = {query:async (sql, args) => {
    const trimmed=sql.trim();
    if (trimmed.includes('to_regclass')) return {rows:[{relation:'campaign_briefs',texts:'campaign_brief_texts'}]};
    if (trimmed.startsWith('SELECT c.*')) return {rows:[{id:'camp',name:'QA campaign',status:'planning',briefs:[],brief_texts:[]}]};
    if (trimmed.startsWith('SELECT ci.*') || trimmed.startsWith('SELECT c.id,')) return {rows:[]};
    if (trimmed.startsWith('SELECT *, xmin::text AS edit_version FROM influencers')) return {rows:[{id:'creator',name:'QA creator'}]};
    if (trimmed.startsWith('SELECT invoice_pdf, invoice_filename')) {
      if (trimmed.includes('campaign_payment_terms')) return {rows:[{invoice_pdf:clientPdf,invoice_filename:'Client.pdf'}]};
      return {rows:[{invoice_pdf:creatorPdf,invoice_filename:'Creator.pdf'}]};
    }
    if (trimmed.includes('FROM payments p')) return {rows:[project(trimmed,creator)]};
    if (trimmed.includes('FROM campaign_payment_terms') || trimmed.startsWith('UPDATE campaign_payment_terms'))
      return {rows:[project(trimmed,term)]};
    if (trimmed.startsWith('INSERT INTO campaign_payment_terms'))
      return {rows:[project(trimmed,{...term,id:'new-term',invoice_pdf:null,invoice_filename:null})]};
    throw Error('Unexpected synthetic SQL: '+trimmed);
  }};
  const app=express();
  app.use(express.json());
  const originalLoad=Module._load;
  Module._load=function(name,parent,isMain) {
    if(name==='../db' && /\/routes\/(campaigns|influencers|payments)\.js$/.test(parent?.filename)) return db;
    return originalLoad.call(this,name,parent,isMain);
  };
  try {
    app.use('/api/campaigns',require('./routes/campaigns'));
    app.use('/api/influencers',require('./routes/influencers'));
    app.use('/api/payments',require('./routes/payments'));
  } finally { Module._load=originalLoad; }
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function get(path,status=200,opts={}) {
    const res=await fetch(base+path,{headers,...opts});
    assert.equal(res.status,status, path);
    const data=await res.json();
    assert.ok(!JSON.stringify(data).includes('invoice_pdf'),path);
    return data;
  }
  try {
    const detail=await get('/api/campaigns/camp');
    const {invoice_pdf:_,...creatorMetadata}=creator;
    const {invoice_pdf:__,...termMetadata}=term;
    assert.deepEqual(detail.payments,[{...creatorMetadata,influencer_name:'QA creator'}]);
    assert.deepEqual(detail.payment_terms,[termMetadata]);
    const influencer=await get('/api/influencers/creator');
    assert.deepEqual(influencer.payments,[{...creatorMetadata,campaign_name:'QA campaign'}]);
    const list=await get('/api/payments');
    assert.equal(list[0].invoice_filename,'Creator.pdf');
    const payload={headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(termMetadata)};
    assert.deepEqual(await get('/api/campaigns/camp/payment-terms/term',200,{...payload,method:'PUT'}),termMetadata);
    assert.deepEqual(await get('/api/campaigns/camp/payment-terms',201,{...payload,method:'POST'}),
      {...termMetadata,id:'new-term',invoice_filename:null});
    for (const [url,pdf] of [['/api/payments/payment/invoice',creatorPdf],
      ['/api/campaigns/camp/payment-terms/term/invoice',clientPdf]]) {
      const r=await fetch(base+url,{headers});
      assert.equal(r.status,200);
      assert.equal(r.headers.get('cache-control'),'private, no-store');
      assert.deepEqual(Buffer.from(await r.arrayBuffer()),pdf);
      assert.equal((await fetch(base+url)).status,401);
    }
    for (const url of ['/api/campaigns/camp','/api/influencers/creator','/api/payments']) {
      assert.equal((await fetch(base+url)).status,401);
    }
  } finally {
    await new Promise(resolve=>server.close(resolve));
    if(previousSecret===undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET=previousSecret;
  }
});
