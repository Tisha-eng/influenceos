'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');
const jwt = require('jsonwebtoken');
const { previewRows, importRows } = require('./campaignImport');
const requestErrors = require('./requestErrors');

test('router errors and malformed bodies never return internal exception contents', async () => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'isolated-synthetic-test-secret';
  const token = jwt.sign({id:'synthetic',role:'member'}, process.env.JWT_SECRET);
  const marker = 'SYNTHETIC_SECRET postgres://fixture:credential@invalid/db';
  const mockedDb = {query: async sql => {
    if (sql.includes('INSERT INTO activity_log')) return {rows:[]};
    throw Error(marker);
  }};
  const originalLoad = Module._load;
  Module._load = function(name,parent,isMain) {
    if (name==='../db' && /\/routes\//.test(parent?.filename)) return mockedDb;
    return originalLoad.call(this,name,parent,isMain);
  };
  const app=express();
  app.use(express.json());
  try {
    for(const name of ['auth','campaigns','clients','payments','influencers','dashboard','import'])
      app.use('/api/'+name,require('./routes/'+name));
  } finally { Module._load=originalLoad; }
  app.get('/synthetic-global', (req,res,next) => next(Object.assign(Error(marker),{status:403})));
  app.get('/synthetic-invalid-status', (req,res,next) => next(Object.assign(Error(marker),{status:200})));
  app.use(requestErrors);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const headers={Authorization:'Bearer '+token};
  try {
    for(const url of ['/api/auth/me','/api/campaigns','/api/clients','/api/payments','/api/influencers','/api/dashboard','/synthetic-invalid-status']) {
      const r=await fetch(origin+url,{headers});
      assert.equal(r.status,500,url);
      assert.deepEqual(await r.json(),{error:'Internal server error'},url);
    }
    const denied=await fetch(origin+'/synthetic-global');
    assert.equal(denied.status,403);
    assert.deepEqual(await denied.json(),{error:'Access denied.'});
    const malformed=await fetch(origin+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"password":"'+marker});
    assert.equal(malformed.status,400);
    assert.deepEqual(await malformed.json(),{error:'Invalid request.'});
    const missing=await fetch(origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    assert.deepEqual(await missing.json(),{error:'All fields required'});
    const noAuth=await fetch(origin+'/api/campaigns');
    assert.equal(noAuth.status,401);
    assert.deepEqual(await noAuth.json(),{error:'No token provided'});
    // Master roster import uses a real multipart CSV; database failures on rows
    // must not surface raw driver error messages even in partial success.
    const file=new FormData();
    file.append('file',new Blob(['Name,Platform\nSynthetic,Instagram\n']),'fake.csv');
    const imported=await fetch(origin+'/api/import/influencers',{method:'POST',headers,body:file});
    assert.equal(imported.status,200);
    assert.deepEqual((await imported.json()).errors,[{row:2,error:'Unable to import this row. Check field sizes and values.'}]);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    if(originalSecret===undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET=originalSecret;
  }
});

test('campaign import preserves authored validation but masks unexpected row failures', async () => {
  const valid={Name:'Asha','SM Link':'https://instagram.com/asha',Platform:'Instagram',source:'row1',__rowNum__:1};
  assert.equal(previewRows([], [{...valid,Status:'unknown'}])[0].message,'Unknown Status');
  const client={query:async (sql)=>{
    if(sql.startsWith('SELECT'))return {rows:[{id:1,name:'Asha',platform:'Instagram',platform_link:valid['SM Link']}]};
    if(sql.startsWith('INSERT'))throw Error('SYNTHETIC_SECRET internal DB text');
  }};
  assert.deepEqual((await importRows(client,'synthetic',[valid])).errors,[{row:2,message:'Check field sizes and values'}]);
});
