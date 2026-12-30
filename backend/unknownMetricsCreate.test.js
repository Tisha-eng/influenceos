const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const express=require('express'),jwt=require('jsonwebtoken');
test('manual creator entry preserves unknown and explicit zero metrics; Instagram refresh remains disabled',async()=>{
  process.env.JWT_SECRET='isolated-stats-create-test';
  const token=jwt.sign({id:'synthetic',role:'member'},process.env.JWT_SECRET);
  let inserts=[],row={id:'record',platform:'Instagram',platform_link:'https://instagram.com/example',followers:null,avg_views:null,edit_version:'1'};
  const db={query:async(sql,params)=>{
    if(sql.startsWith('INSERT INTO influencers')){inserts.push(params);row={...row,followers:params[5],avg_views:params[7]};return {rows:[row]};}
    if(sql.startsWith('INSERT INTO activity_log'))return {rows:[]};
    if(sql.startsWith('SELECT *, xmin'))return {rows:[row]};
    throw Error('unexpected SQL '+sql);
  }};
  const load=Module._load;Module._load=function(n,p,i){if(n==='../db'&&/\/routes\/influencers\.js$/.test(p?.filename))return db;return load.call(this,n,p,i);};
  const app=express();app.use(express.json());try{app.use('/api/influencers',require('./routes/influencers'));}finally{Module._load=load;}
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port+'/api/influencers',headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const create=async fields=>{let r=await fetch(base,{headers,method:'POST',body:JSON.stringify({name:'Example',platform:'Instagram',platform_link:'https://instagram.com/example',...fields})});return {status:r.status,body:await r.json()};};
  try {
    for(const fields of [{},{followers:'',avg_views:''},{followers:null,avg_views:null}]){
      const r=await create(fields);assert.equal(r.status,201);assert.equal(r.body.followers,null);assert.equal(r.body.avg_views,null);
    }
    for(const fields of [{followers:0,avg_views:0},{followers:'0',avg_views:'0'},{followers:25,avg_views:'100'}]){
      const r=await create(fields);assert.equal(r.status,201);assert.equal(r.body.followers,+fields.followers);assert.equal(r.body.avg_views,+fields.avg_views);
    }
    let before=inserts.length;
    for(const value of [-1,false,'N/A','0.9',2147483648]){
      assert.equal((await create({followers:value})).status,400);
      assert.equal((await create({avg_views:value})).status,400);
    }
    assert.equal(inserts.length,before);
    const response=await fetch(base+'/record/refresh-stats',{headers,method:'POST'});
    assert.equal(response.status,200);assert.equal((await response.json()).reason,'instagram_oauth_required');assert.equal(inserts.length,before);
  }finally{await new Promise(r=>server.close(r));}
});
