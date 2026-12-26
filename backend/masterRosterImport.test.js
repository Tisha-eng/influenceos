'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const express=require('express');
const jwt=require('jsonwebtoken');
const XLSX=require('xlsx');

test('master roster preview and commit enforce authoritative rates and resolved source mapping', async t => {
  const originalSecret=process.env.JWT_SECRET;
  process.env.JWT_SECRET='synthetic-roster-test-secret';
  const token=jwt.sign({id:'synthetic',role:'member'},process.env.JWT_SECRET);
  const writes=[];
  let existing=true;
  const mockDb={query:async (sql,params)=>{
    if(sql.startsWith('SELECT id FROM influencers'))return {rows:existing?[{id:'existing'}]:[]};
    writes.push({sql,params});return {rows:[]};
  }};
  const load=Module._load; Module._load=function(name,parent,isMain){
    if(name==='../db' && /\/routes\/import\.js$/.test(parent?.filename))return mockDb;
    return load.call(this,name,parent,isMain);
  };
  const app=express(); try {app.use('/api/import',require('./routes/import'));} finally {Module._load=load;}
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function call(path,rows,choices,format='csv'){
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Synthetic');
    const file=new FormData();
    file.append('file',new Blob([XLSX.write(wb,{type:'buffer',bookType:format})]),'synthetic.'+format);
    if(choices!==undefined)file.append('mapping',JSON.stringify(choices));
    const response=await fetch(origin+'/api/import/'+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:file});
    return {status:response.status,body:await response.json()};
  }
  const updates=()=>writes.filter(x=>x.sql.startsWith('UPDATE influencers'));
  try {
    await t.test('numeric notes and labelled price suggestions never become DB rate; all rows validated',async ()=>{
      const rows=[['Name','Platform','Notes'],['A','Instagram','489K followers; rate TBD'],['B','Instagram','2 Reels; profile checked in 2026'],['C','Instagram','₹12,000 for 1 Reel; 489K followers'],['D','Instagram',''],['E','Instagram',''],['F','Instagram','999K followers']];
      const p=await call('preview',rows,{},'xlsx');
      assert.equal(p.status,200);assert.equal(p.body.total_rows,6);assert.equal(p.body.preview.length,5);
      assert(p.body.preview.every(r=>r.rate===undefined));
      assert.equal(p.body.issue_counts.notes_rate_not_imported,4);
      assert(p.body.issues.some(i=>i.row===7));
      assert(p.body.issues.some(i=>i.message.includes('₹12000')&&i.message.includes('not imported')));
      const c=await call('influencers',rows,{},'xlsx');
      assert.equal(c.body.updated,6);
      assert.equal(c.body.issue_counts.notes_rate_not_imported,4);
      assert(updates().every(u=>u.params[8]===0&&/NULLIF\(\$9,0\),rate/.test(u.sql)));
      assert(!writes.some(w=>/payments|campaign_influencers/.test(w.sql)));
    });
    await t.test('explicit validated amount only, blank zero invalid preserve',async ()=>{
      writes.length=0;
      const rows=[['Name','Platform','Rate','Notes'],['A','YT','₹12,000',''],['B','YT','0','rate 15000'],['C','YT','','rate 10000'],['D','YT','12000 followers',''],['E','YT','1.5K',''],['F','YT','-10',''],['G','YT','1,20,000',''],['H','YT','999999999999999999',''],['I','YT','2.5.5K','']];
      const p=await call('preview',rows);assert.deepEqual(p.body.preview.map(r=>r.rate),[12000,undefined,undefined,undefined,1500]);
      assert.equal(p.body.issue_counts.rate_skipped,6);
      const c=await call('influencers',rows);assert.equal(c.body.updated,9);
      assert.deepEqual(updates().map(w=>w.params[8]),[12000,0,0,0,1500,0,120000,0,0]);
    });
    await t.test('zero or absent new-record rates stay unknown; explicit valid inserts',async ()=>{
      existing=false;writes.length=0;
      const rows=[['Name','Rate'],['A',0],['B',''],['C',10000]];
      const c=await call('influencers',rows);assert.equal(c.body.inserted,3);
      assert.deepEqual(writes.filter(w=>w.sql.startsWith('INSERT INTO influencers')).map(w=>w.params[8]),[null,null,10000]);
      existing=true;
    });
    await t.test('header conflicts block direct commit; exact selection independent of order',async ()=>{
      writes.length=0;
      const base=[['Name','Platform','Cost','Commercials (INR)'],['A','YT',10000,15000]];
      const reversed=[['Name','Platform','Commercials (INR)','Cost'],['A','YT',15000,10000]];
      const unresolved=await call('preview',base);
      assert.equal(unresolved.body.collisions[0].resolved,false);assert.equal(unresolved.body.preview[0].rate,undefined);
      const blocked=await call('influencers',base);assert.equal(blocked.status,400);assert.equal(writes.length,0);
      const invalid=await call('influencers',base,{rate:'other'});assert.equal(invalid.status,400);assert.equal(writes.length,0);
      for(const rows of [base,reversed]){
        const choice={rate:'Commercials (INR)'};
        const p=await call('preview',rows,choice);assert.equal(p.body.preview[0].rate,15000);assert.deepEqual(p.body.skipped_headers,['Cost']);
        const c=await call('influencers',rows,choice);assert.equal(c.body.updated,1);
      }
      assert.deepEqual(updates().map(w=>w.params[8]),[15000,15000]);
    });
    await t.test('blank duplicate cannot mask explicit rate; skips preserve saved rate and link',async ()=>{
      writes.length=0;
      const rows=[['Name','Platform','Rate','Cost','SM Link','Link'],['A','Instagram',15000,'','https://instagram.com/creator','https://example.com/proof']];
      assert.equal((await call('influencers',rows,{rate:'Rate'})).status,400);
      assert.equal(writes.length,0);
      const choice={rate:'Rate',platform_link:'SM Link'};
      const p=await call('preview',rows,choice);
      assert.equal(p.body.preview[0].rate,15000);assert.equal(p.body.preview[0].platform_link,'https://instagram.com/creator');
      const c=await call('influencers',rows,choice);assert.equal(c.body.updated,1);
      assert.equal(updates()[0].params[8],15000);assert.equal(updates()[0].params[4],'https://instagram.com/creator');
      const skip=await call('influencers',rows,{rate:null,platform_link:null});assert.equal(skip.body.updated,1);
      assert.equal(updates()[1].params[8],0);assert.equal(updates()[1].params[4],'');
      assert.match(updates()[1].sql,/COALESCE\(NULLIF\(\$5,''\),platform_link\)/);
    });
    await t.test('selected blank and malformed profile links preserve the saved value', async ()=>{
      writes.length=0;
      const rows=[['Name','Platform','SM Link','Link'],['A','Instagram','   ','https://example.com/proof'],['B','Instagram','not a URL','https://example.com/proof'],['C','Instagram',' https://instagram.com/creator ','https://example.com/proof']];
      const choice={platform_link:'SM Link'};
      const p=await call('preview',rows,choice);
      assert.equal(p.body.issue_counts.profile_link_skipped,2);
      assert.deepEqual(p.body.preview.map(r=>r.platform_link),[undefined,undefined,'https://instagram.com/creator']);
      const c=await call('influencers',rows,choice);
      assert.equal(c.body.updated,3);
      assert.deepEqual(updates().map(w=>w.params[4]),['','','https://instagram.com/creator']);
    });
    await t.test('fuzzy metric headers cannot become rates; duplicated aliases are detected',async ()=>{
      const p=await call('preview',[['Name','Engagement Rate','Rate','Rate'],['A',50000,10000,15000]]);
      assert(p.body.unmapped_headers.includes('Engagement Rate'));
      assert.equal(p.body.collisions[0].resolved,false);
      assert.deepEqual(p.body.collisions[0].headers,['Rate','Rate_1']);
    });
  } finally {
    await new Promise(resolve=>server.close(resolve));
    if(originalSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=originalSecret;
  }
});
