'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');
const jwt = require('jsonwebtoken');
const { invoiceFilename } = require('./invoiceDownload');

test('invoice attachment names remain safe and preserve ordinary Unicode', () => {
  assert.equal(invoiceFilename('Creator invoice 2026.pdf'),'Creator invoice 2026.pdf');
  assert.equal(invoiceFilename('भुगतान ₹.pdf'),'भुगतान ₹.pdf');
  assert.equal(invoiceFilename('C:\\unsafe\\invoice\r\n.pdf'),'invoice.pdf');
  assert.equal(invoiceFilename('../quote".pdf'),'quote".pdf');
  assert.equal(invoiceFilename('..'),'invoice.pdf');
});

test('both invoice routes use bearer-only auth, preserve bytes and safe headers', async () => {
  // Completely synthetic signer. This process reads no deployed keys or data.
  process.env.JWT_SECRET = 'isolated-invoice-test-signing-value';
  const token = jwt.sign({ id:'synthetic', email:'qa@example.invalid', role:'member' }, process.env.JWT_SECRET, { expiresIn:'5m' });
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
  const sharedDb = {
    query: async (sql, args) => {
      if (sql.includes('SELECT invoice_pdf, invoice_filename')) {
        if (args[0]==='error') throw Error('synthetic sensitive database failure');
        if (args[0]==='missing') return {rows:[]};
        if (sql.includes('campaign_payment_terms') && args[1]!=='camp') return {rows:[]};
        return { rows:[{ invoice_pdf:pdf, invoice_filename:'भुगतान "Invoice".pdf' }] };
      }
      if (sql.includes('SELECT brief_file, brief_filename, brief_mimetype'))
        return { rows:[{ brief_file:pdf, brief_filename:'Campaign brief.pdf', brief_mimetype:'application/pdf' }] };
      if (sql.includes('SELECT id, name, email, role, created_at FROM users'))
        return { rows:[{id:'synthetic',name:'QA',email:'qa@example.invalid',role:'member'}] };
      throw Error('Unexpected synthetic SQL');
    },
  };
  const original = Module._load;
  Module._load = function(name,parent,isMain) {
    if (parent?.filename.endsWith('/routes/payments.js') ||
        parent?.filename.endsWith('/routes/campaigns.js') ||
        parent?.filename.endsWith('/routes/auth.js')) {
      if (name==='../db') return sharedDb;
    }
    return original.call(this,name,parent,isMain);
  };
  const app=express();
  try {
    app.use('/api/payments',require('./routes/payments'));
    app.use('/api/campaigns',require('./routes/campaigns'));
    app.use('/api/auth',require('./routes/auth'));
  } finally { Module._load=original; }
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const headers={Authorization:'Bearer '+token};
  try {
    for(const path of ['/api/payments/payment/invoice','/api/campaigns/camp/payment-terms/term/invoice']) {
      const response=await fetch(origin+path,{headers});
      assert.equal(response.status,200);
      assert.match(response.headers.get('content-type'),/^application\/pdf/);
      assert.match(response.headers.get('content-disposition'),/^attachment;/);
      assert.match(response.headers.get('content-disposition'),/filename\*=UTF-8''/i);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),pdf);
      for(const invalid of [
        {url:origin+path+'?token='+encodeURIComponent(token)},
        {url:origin+path,headers:{Authorization:'Basic '+token}},
        {url:origin+path,headers:{Authorization:'Bearer invalid'}},
        {url:origin+path},
      ]) {
        const denied=await fetch(invalid.url,{headers:invalid.headers});
        assert.equal(denied.status,401);
        assert.ok(!(await denied.text()).includes(token));
      }
    }
    const brief=await fetch(origin+'/api/campaigns/camp/brief',{headers});
    assert.equal(brief.status,200);
    assert.deepEqual(Buffer.from(await brief.arrayBuffer()),pdf);
    const me=await fetch(origin+'/api/auth/me',{headers});
    assert.equal(me.status,200);
    assert.equal((await me.json()).role,'member');
    for(const path of ['/api/payments/missing/invoice','/api/campaigns/camp/payment-terms/missing/invoice','/api/campaigns/wrong/payment-terms/term/invoice'])
      assert.equal((await fetch(origin+path,{headers})).status,404);
    for(const path of ['/api/payments/error/invoice','/api/campaigns/camp/payment-terms/error/invoice']) {
      const response=await fetch(origin+path,{headers});
      assert.equal(response.status,500);
      assert.deepEqual(await response.json(),{error:'Unable to download invoice. Please try again.'});
    }
  } finally {
    await new Promise(resolve=>server.close(resolve));
    delete process.env.JWT_SECRET;
  }
});
