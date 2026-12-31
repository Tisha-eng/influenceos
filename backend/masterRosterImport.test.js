'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const express=require('express');
const jwt=require('jsonwebtoken');
const XLSX=require('xlsx');
const {classifyProfile,planRosterRows}=require('./creatorProfile');

test('profile classifier separates claimed creator address from evidence',()=>{
  for(const url of ['https://youtube.com/watch?v=first','https://youtube.com/watch?v=second','https://youtu.be/first','https://youtube.com/shorts/abc','https://instagram.com/reel/abc','https://instagram.com/p/abc','https://linkedin.com/posts/abc','https://youtube.com.evil.invalid/@abc','https://evil.invalid/youtube.com/@abc','https://youtube.com/@%2Fabc','https://youtube.com/@%ZZ','https://youtube.com/@a/../@b','https://instagram.com/explore','https://username:password@youtube.com/@abc','https://youtube.com/@abc#x']){
    if(url.endsWith('#x'))assert(classifyProfile(url,'YT'));else assert.equal(classifyProfile(url),null,url);
  }
  const id='UC'+'A'.repeat(22);
  assert.equal(classifyProfile('https://youtube.com/channel/'+id).key,'YT:channel:'+id);
  assert.equal(classifyProfile('https://www.youtube.com/@%E0%A4%85/videos?ref=1').key,classifyProfile('https://m.youtube.com/@अ').key);
  assert.equal(classifyProfile('https://www.instagram.com/Creator/?ref=1').key,classifyProfile('@creator','Instagram').key);
  assert.equal(classifyProfile('https://instagram.com/creator','YT'),null);
  assert.notEqual(classifyProfile('https://instagram.com/creator').key,classifyProfile('https://youtube.com/@creator').key);
});

test('identity planning is conservative, independent of names alone',()=>{
  const saved=[
    {id:'one',name:'Same',platform:'Instagram',platform_link:'@one'},
    {id:'two',name:'Legacy',platform:'YT',platform_link:null},
    {id:'three',name:'Dup',platform:'Instagram',platform_link:'https://instagram.com/dup'},
    {id:'four',name:'Dup',platform:'Instagram',platform_link:'@dup'},
    {id:'wrong',name:'Wrong',platform:'YT',platform_link:'https://instagram.com/conflict'}
  ];
  const rows=[
    {name:'Same',platform:'Instagram',platform_link:'https://instagram.com/ONE/?ref=1'},
    {name:'Same',platform:'Instagram',platform_link:'https://instagram.com/two'},
    {name:'Same',platform:'YT',platform_link:'https://youtube.com/@two'},
    {name:'Same',platform:'Instagram'},
    {name:'Legacy',platform:'YT',platform_link:'https://youtube.com/@legacy'},
    {name:'Dup',platform:'Instagram',platform_link:'https://instagram.com/dup'},
    {name:'Different',platform:'Instagram',platform_link:'https://instagram.com/dup2'},
    {name:'Wrong',platform:'Instagram',platform_link:'https://instagram.com/conflict'},
    {name:'Different name',platform:'Instagram',platform_link:'https://instagram.com/one'}
  ];
  // The duplicate incoming claim to one is blocked on both rather than first wins.
  assert.deepEqual(planRosterRows(rows,saved).map(x=>x.status),['review','new','new','review','review','review','new','review','review']);
  const one=planRosterRows(rows.slice(0,1),saved)[0];
  assert.equal(one.status,'update');assert.equal(one.person.id,'one');
  assert.equal(planRosterRows([rows.at(-1)],saved)[0].status,'review');
});

test('master roster HTTP preview/commit guards identity, source mapping and rates', async t => {
  const originalSecret=process.env.JWT_SECRET;
  process.env.JWT_SECRET='synthetic-roster-test-secret';
  const token=jwt.sign({id:'synthetic',role:'member'},process.env.JWT_SECRET);
  const writes=[];let people=[];
  const query=async(sql,params)=>{
    if(sql.startsWith('SELECT id,name,'))return {rows:people};
    if(sql.startsWith('UPDATE influencers')||sql.startsWith('INSERT INTO influencers')||sql.startsWith('INSERT INTO activity_log'))writes.push({sql,params});
    return {rows:[]};
  };
  const mockDb={query,getClient:async()=>({query,release(){}})};
  const load=Module._load;Module._load=function(name,parent,isMain){
    if(name==='../db' && /\/routes\/import\.js$/.test(parent?.filename))return mockDb;
    return load.call(this,name,parent,isMain);
  };
  const app=express();try{app.use('/api/import',require('./routes/import'));}finally{Module._load=load;}
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  function buffer(rows,format='csv'){
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Synthetic');
    return XLSX.write(wb,{type:'buffer',bookType:format});
  }
  async function call(path,bytes,choices={},preview_token,zero_decisions){
    const form=new FormData();form.append('file',new Blob([bytes]),'synthetic.xlsx');
    form.append('mapping',JSON.stringify(choices));
    if(preview_token)form.append('preview_token',preview_token);
    if(zero_decisions!==undefined)form.append('zero_decisions',JSON.stringify(zero_decisions));
    const response=await fetch(origin+'/api/import/'+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:form});
    return {status:response.status,body:await response.json()};
  }
  async function run(rows,choices={},format='csv',zero_decisions){
    const bytes=buffer(rows,format);const p=await call('preview',bytes,choices);
    assert.equal(p.status,200);
    const c=await call('influencers',bytes,choices,p.body.preview_token,zero_decisions);
    return {p:p.body,c:c.body,status:c.status,bytes};
  }
  const updates=()=>writes.filter(x=>x.sql.startsWith('UPDATE influencers'));
  const inserts=()=>writes.filter(x=>x.sql.startsWith('INSERT INTO influencers'));
  const seed=(platform,names)=>people=names.map(name=>({id:platform+name,name,platform,platform_link:platform==='YT'?'https://youtube.com/@'+name:'https://instagram.com/'+name}));
  try {
    await t.test('numbers in Notes never become rates; all file rows validated',async()=>{
      writes.length=0;seed('Instagram',['A','B','C','D','E','F']);
      const notes=['489K followers; rate TBD','2 Reels; profile checked in 2026','₹12,000 for 1 Reel; 489K followers','','','999K followers'];
      const {p,c,status}=await run([['Name','Platform','SM Link','Notes'],...people.map((x,i)=>[x.name,x.platform,x.platform_link,notes[i]])],{},'xlsx');
      assert.equal(status,200);assert.equal(p.total_rows,6);assert.equal(p.preview.length,5);
      assert(p.preview.every(r=>r.rate===undefined));assert.equal(p.issue_counts.notes_rate_not_imported,4);
      assert(p.issues.some(i=>i.row===7));assert(p.issues.some(i=>i.message.includes('₹12000')));
      assert.equal(c.updated,6);assert(updates().every(u=>u.params[5]===0&&/NULLIF\(\$6,0\),rate/.test(u.sql)));
      assert(!writes.some(w=>/payments|campaign_influencers/.test(w.sql)));
    });
    await t.test('valid explicit rates update; zero invalid and missing preserve',async()=>{
      writes.length=0;seed('YT',['A','B','C','D','E','F','G','H','I']);
      const rates=['₹12,000','0','','12000 followers','1.5K','-10','1,20,000','999999999999999999','2.5.5K'];
      const {p,c}=await run([['Name','Platform','SM Link','Rate'],...people.map((x,i)=>[x.name,x.platform,x.platform_link,rates[i]])]);
      assert.deepEqual(p.preview.map(r=>r.rate),[12000,undefined,undefined,undefined,1500]);assert.equal(p.issue_counts.rate_skipped,6);
      assert.equal(c.updated,9);assert.deepEqual(updates().map(w=>w.params[5]),[12000,0,0,0,1500,0,120000,0,0]);
    });
    await t.test('new record rates remain unknown unless valid',async()=>{
      writes.length=0;people=[];
      const {c}=await run([['Name','SM Link','Rate'],['A','https://youtube.com/@A',0],['B','https://youtube.com/@B',''],['C','https://youtube.com/@C',10000]]);
      assert.equal(c.inserted,3);assert.deepEqual(inserts().map(w=>w.params[8]),[null,null,10000]);
    });
    await t.test('missing metrics stay unknown, explicit zero is retained and invalid cells are skipped',async()=>{
      writes.length=0;people=[];
      const header=['Name','Platform','SM Link','Followers','Average Views'];
      const make=(n,f,v)=>[n,'Instagram','https://instagram.com/'+n,f,v];
      const rows=[header,make('Unknown','',''),make('Zero',0,'0'),make('Bad','N/A','12 junk'),make('Count','1.001K','1,20,000'),make('Fraction','0.1','-1'),make('Overflow','3B','₹1,000')];
      let {c}=await run(rows,{},'xlsx');
      assert.equal(c.inserted,6);
      assert.deepEqual(inserts().map(w=>[w.params[5],w.params[7]]),[[null,null],[0,0],[null,null],[1001,120000],[null,null],[null,null]]);
      writes.length=0;people=rows.slice(1).map(r=>({id:r[0],name:r[0],platform:r[1],platform_link:r[2],followers:15,avg_views:20}));
      ({c}=await run(rows,{},'xlsx',{'1:followers':'replace','1:avg_views':'replace'}));
      assert.equal(c.updated,6);
      assert.deepEqual(updates().map(w=>[w.params[2],w.params[4]]),[[null,null],[0,0],[null,null],[1001,120000],[null,null],[null,null]]);
      assert(updates().every(w=>w.sql.includes('followers=COALESCE($3,followers)')&&w.sql.includes('avg_views=COALESCE($5,avg_views)')));
    });
    await t.test('zero overwrite review covers rows beyond the sample and rejects missing, forged or stale decisions',async()=>{
      writes.length=0;people=[{id:'target',name:'Target',platform:'Instagram',platform_link:'https://instagram.com/target',followers:500,avg_views:100}];
      let rows=[['Name','SM Link','Followers','Average Views'],...Array.from({length:5},(_,i)=>['New'+i,'https://instagram.com/new'+i,'','']),['Target','https://instagram.com/target',0,0]];
      const bytes=buffer(rows,'xlsx');let p=await call('preview',bytes);
      assert.equal(p.status,200);assert.equal(p.body.preview.length,5);
      assert.deepEqual(p.body.zero_overwrites.map(item=>[item.row,item.key,item.previous]),[[7,'5:followers',500],[7,'5:avg_views',100]]);
      for(const decisions of [undefined,{}, {'5:followers':'replace'}, {'5:followers':'replace','5:avg_views':'nonsense'}, {'5:followers':'replace','forged':'preserve'}]){
        assert.equal((await call('influencers',bytes,{},p.body.preview_token,decisions)).status,409);
        assert.equal(writes.length,0);
      }
      const choices={'5:followers':'preserve','5:avg_views':'replace'};
      people[0].avg_views=101;
      assert.equal((await call('influencers',bytes,{},p.body.preview_token,choices)).status,409);
      assert.equal(writes.length,0);
      p=await call('preview',bytes);
      const c=await call('influencers',bytes,{},p.body.preview_token,choices);
      assert.equal(c.status,200);assert.equal(c.body.zero_replaced,1);assert.equal(c.body.zero_preserved,1);
      assert.equal(c.body.inserted,5);assert.equal(c.body.updated,1);
      assert.deepEqual([updates()[0].params[2],updates()[0].params[4]],[null,0]);
    });
    await t.test('conflicting metric source columns require explicit selection; preview retains zero',async()=>{
      writes.length=0;people=[];
      const rows=[['Name','SM Link','Followers','Subscribers'],['A','https://instagram.com/a',0,500]];
      const bytes=buffer(rows);let p=await call('preview',bytes);
      assert.equal(p.body.collisions[0].field,'followers');
      assert.equal(p.body.collisions[0].resolved,false);
      assert.equal((await call('influencers',bytes)).status,400);
      assert.equal(writes.length,0);
      let result=await run(rows,{followers:'Followers'});
      assert.equal(result.p.preview[0].followers,0);assert.equal(inserts()[0].params[5],0);
      writes.length=0;result=await run(rows,{followers:null});
      assert.equal(inserts()[0].params[5],null);
    });
    await t.test('header conflicts block direct commit; exact selection independent of order',async()=>{
      writes.length=0;seed('YT',['A']);
      const base=[['Name','Platform','SM Link','Cost','Commercials (INR)'],['A','YT','https://youtube.com/@a',10000,15000]];
      const reverse=[['Name','Platform','SM Link','Commercials (INR)','Cost'],['A','YT','https://youtube.com/@a',15000,10000]];
      const bytes=buffer(base);
      const unresolved=await call('preview',bytes);
      assert.equal(unresolved.body.collisions[0].resolved,false);
      assert.equal((await call('influencers',bytes)).status,400);
      assert.equal(writes.length,0);
      assert.equal((await call('influencers',bytes,{rate:'other'})).status,400);
      for(const rows of [base,reverse]){
        const {p,c}=await run(rows,{rate:'Commercials (INR)'});
        assert.equal(p.preview[0].rate,15000);assert.deepEqual(p.skipped_headers,['Cost']);assert.equal(c.updated,1);
      }
      assert.deepEqual(updates().map(w=>w.params[5]),[15000,15000]);
    });
    await t.test('profile column choice prevents invalid evidence and skips name-only writes',async()=>{
      writes.length=0;people=[{id:'A',name:'A',platform:'Instagram',platform_link:'@creator'}];
      const rows=[['Name','Platform','Rate','Cost','SM Link','Link'],['A','Instagram',15000,'','https://instagram.com/creator','https://youtube.com/watch?v=proof']];
      const bytes=buffer(rows);assert.equal((await call('influencers',bytes,{rate:'Rate'})).status,400);
      let {p,c}=await run(rows,{rate:'Rate',platform_link:'SM Link'});
      assert.equal(p.preview[0].identity_status,'update');assert.equal(c.updated,1);assert.equal(updates()[0].params[5],15000);
      assert.doesNotMatch(updates()[0].sql,/platform_link|platform=|name=/);
      ({p,c}=await run(rows,{rate:'Rate',platform_link:'Link'}));assert.equal(p.identity_summary.review,1);assert.equal(c.updated,0);
      ({p,c}=await run(rows,{rate:null,platform_link:null}));assert.equal(p.identity_summary.review,1);assert.equal(c.updated,0);
      assert.equal(updates().length,1);
    });
    await t.test('same names and multi-platform accounts do not merge; invalid and duplicate profiles skip',async()=>{
      writes.length=0;people=[{id:'one',name:'Same',platform:'Instagram',platform_link:'https://instagram.com/one',rate:1000}];
      const rows=[['Name','Platform','SM Link','Rate'],['Same','Instagram','https://instagram.com/ONE/?ref=1',2000],['Same','Instagram','https://instagram.com/two',3000],['Same','YT','https://youtube.com/@same',4000],['Same','Instagram','',9999],['Bad','YT','https://youtube.com/watch?v=x',9999],['Bad','YT','https://youtube.com/watch?v=y',9999],['D1','Instagram','https://instagram.com/dup',9999],['D2','Instagram','https://instagram.com/DUP',9999]];
      const {p,c}=await run(rows);
      assert.deepEqual(p.identity_summary,{new:2,update:1,review:5});assert.equal(c.errors.length,5);
      assert.equal(c.inserted,2);assert.equal(c.updated,1);assert.equal(updates()[0].params[11],'one');
      assert.deepEqual(inserts().map(x=>x.params.slice(3,5)),[['Instagram','https://instagram.com/two'],['YT','https://youtube.com/@same']]);
    });
    await t.test('stale preview rejects corrected identity and manual metrics; direct commit locked',async()=>{
      writes.length=0;people=[{id:'one',name:'A',platform:'YT',platform_link:'https://youtube.com/@old',followers:10}];
      const bytes=buffer([['Name','Platform','SM Link','Followers'],['A','YT','https://youtube.com/@old',50]]);
      assert.equal((await call('influencers',bytes)).status,409);
      let p=await call('preview',bytes);people[0].followers=20;
      assert.equal((await call('influencers',bytes,{},p.body.preview_token)).status,409);
      p=await call('preview',bytes);people[0].platform_link='https://youtube.com/@new';
      assert.equal((await call('influencers',bytes,{},p.body.preview_token)).status,409);
      assert.equal(writes.length,0);
    });
    await t.test('fuzzy metric headers cannot become rates; duplicated aliases detected',async()=>{
      const p=await call('preview',buffer([['Name','Engagement Rate','Rate','Rate'],['A',50000,10000,15000]]));
      assert(p.body.unmapped_headers.includes('Engagement Rate'));assert.equal(p.body.collisions[0].resolved,false);
      assert.deepEqual(p.body.collisions[0].headers,['Rate','Rate_1']);
    });
  }finally{
    await new Promise(resolve=>server.close(resolve));
    if(originalSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=originalSecret;
  }
});

test('archived roster identity cannot be recreated or silently restored by import',()=>{const people=[{id:'archive',name:'Creator',platform:'Instagram',platform_link:'https://instagram.com/creator',archived_at:'2026-12-31'}];const result=planRosterRows([{name:'Creator',platform:'Instagram',platform_link:'@creator'}],people);assert.equal(result[0].status,'review');assert.match(result[0].message,/archived/);});
