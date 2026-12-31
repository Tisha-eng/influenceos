'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const express=require('express'),jwt=require('jsonwebtoken');
const {youtubeProfile,lookupUrl,readChannel,changesYoutubeIdentity}=require('./youtubeRefresh');
const A='UC'+'A'.repeat(22), B='UC'+'B'.repeat(22);
const link=id=>'https://www.youtube.com/channel/'+id;
const data=(id,stats)=>({items:[{id,snippet:{title:'Synthetic'},statistics:stats}]});
const complete={subscriberCount:'12000',viewCount:'62000',videoCount:'20',hiddenSubscriberCount:false};
test('YouTube profile parser accepts exact channel, handle and legacy user only',()=>{
  assert.equal(youtubeProfile(link(A)+'/videos?x=1').identity,A);
  assert.equal(youtubeProfile('@अ').identity,'अ');
  const p=youtubeProfile('https://www.youtube.com/@%E0%A4%85');
  assert.equal(p.key,youtubeProfile('@अ').key);
  assert.equal(lookupUrl(p,'synthetic').searchParams.get('forHandle'),'@अ');
  assert.equal(youtubeProfile('https://youtube.com/user/Legacy').kind,'username');
  for(const u of ['https://youtube.com/watch?v=abc','https://youtu.be/abc','https://www.youtube.com/shorts/one','https://youtube.com.evil.example/@a','https://youtube.com/@%FF','https://youtube.com/c/name','https://youtube.com/channel/UCabc','https://instagram.com/a']) assert.equal(youtubeProfile(u),null,u);
});
test('validate exact response ID and complete public statistics; genuine zero is distinct',()=>{
  const profile=youtubeProfile(link(A));
  assert.equal(readChannel(data(B,complete),profile),null);
  assert.equal(readChannel({items:[...data(A,complete).items,...data(A,complete).items]},profile),null);
  assert.equal(readChannel(data(A,{...complete,hiddenSubscriberCount:true}),profile).followers,null);
  assert.equal(readChannel(data(A,{...complete,subscriberCount:undefined}),profile).followers,null);
  assert.equal(readChannel(data(A,{...complete,subscriberCount:'12junk'}),profile).followers,null);
  assert.equal(readChannel(data(A,{...complete,subscriberCount:'0'}),profile).followers,0);
  assert.equal(readChannel(data(A,{...complete,videoCount:'0'}),profile).avg_views,null);
  assert.equal(readChannel(data(A,{...complete,videoCount:undefined}),profile).avg_views,null);
  assert.equal(readChannel(data(A,{...complete,viewCount:'0'}),profile).avg_views,0);
  assert.equal(readChannel(data(A,complete),profile).avg_views,3100);
  assert.equal(changesYoutubeIdentity({platform:'YT',platform_link:link(A)},{platform:'YT',platform_link:link(A)+'?x=1'}),false);
  assert.equal(changesYoutubeIdentity({platform:'YT',platform_link:link(A)},{platform:'YT',platform_link:link(B)}),true);
});
test('authenticated refresh and editor reject stale or unsafe writes',async t=>{
  process.env.JWT_SECRET='isolated-synthetic-test-secret';
  process.env.YOUTUBE_API_KEY='synthetic-key-not-a-real-key';
  const token=jwt.sign({id:'synthetic',role:'member'},process.env.JWT_SECRET);
  let row={id:'r',name:'Fixture',platform:'YT',platform_link:link(A),followers:12000,avg_views:3100,youtube_channel_id:null,notes:'original',edit_version:'1'};
  let version=1,providerCalls=0,providerData=data(A,complete),lastRequest=null,paused=null,providerStarted=null;
  let writes=0;
  const change=(values)=>{row={...row,...values,edit_version:String(++version)};};
  const db={query:async(sql,params)=>{
    if(sql.startsWith('SELECT *, xmin')) return {rows:[{...row}]};
    if(sql.startsWith('SELECT xmin'))return {rows:[{edit_version:row.edit_version}]};
    if(sql.startsWith('UPDATE influencers SET followers=$1, avg_views=$2, youtube_channel_id=$3 WHERE')&&sql.includes('AND platform=$6')){
      assert.match(sql,/xmin::text=\$5/);
      assert.match(sql,/platform_link IS NOT DISTINCT FROM \$7/);
      assert.match(sql,/youtube_channel_id IS NOT DISTINCT FROM \$10/);
      if(params[4]!==row.edit_version||params[5]!==row.platform||params[6]!==row.platform_link||params[7]!==row.followers||params[8]!==row.avg_views||params[9]!==row.youtube_channel_id)return {rows:[]};
      writes++;change({followers:params[0],avg_views:params[1],youtube_channel_id:params[2]});return {rows:[{followers:row.followers,avg_views:row.avg_views,youtube_channel_id:row.youtube_channel_id}]};
    }
    if(sql.startsWith('UPDATE influencers SET ')){
      assert.match(sql,/xmin::text=\$/);
      if(params.at(-1)!==row.edit_version)return {rows:[]};
      const fields=sql.split(' SET ')[1].split(' WHERE ')[0].split(', ').map(s=>s.split('=')[0]);
      writes++;change(Object.fromEntries(fields.map((k,i)=>[k,params[i]])));return {rows:[{...row}]};
    }
    if(sql.startsWith('INSERT INTO activity_log')||sql.includes('FROM campaign_influencers')||sql.includes('FROM payments p'))return {rows:[]};
    throw Error('Unexpected synthetic SQL');
  }};
  const oldLoad=Module._load;Module._load=function(name,parent,isMain){if(name==='../db'&&/\/routes\/influencers\.js$/.test(parent?.filename))return db;return oldLoad.call(this,name,parent,isMain);};
  const app=express();app.use(express.json());try{app.use('/api/influencers',require('./routes/influencers'));}finally{Module._load=oldLoad;}
  const originalFetch=global.fetch;global.fetch=async function(input,opts){
    if(String(input).startsWith('https://www.googleapis.com/youtube/')){providerCalls++;lastRequest=new URL(input);if(paused){providerStarted?.();await paused;}return {ok:true,json:async()=>providerData};}
    return originalFetch(input,opts);
  };
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port+'/api/influencers/r',headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const req=async(path='',opts={})=>{const r=await fetch(base+path,{headers,...opts});return {status:r.status,body:await r.json()};};
  const refresh=()=>req('/refresh-stats',{method:'POST'});
  const edit=(changes,expected_version=row.edit_version,confirm_channel_change=false)=>req('',{method:'PUT',body:JSON.stringify({changes,expected_version,confirm_channel_change})});
  try{
    await t.test('invalid evidence never calls provider; schema prerequisite fails closed',async()=>{
      change({platform_link:'https://youtube.com/watch?v=abc'});assert.equal((await refresh()).status,400);assert.equal(providerCalls,0);
      change({platform_link:'https://youtube.com/@fixture'});delete row.youtube_channel_id;
      assert.equal((await refresh()).status,503);assert.equal(providerCalls,0);assert.equal(writes,0);
      change({youtube_channel_id:null});
      providerData={items:[]};assert.equal((await refresh()).status,404);assert.equal(writes,0);
      providerData={items:[...data(A,complete).items,...data(B,complete).items]};assert.equal((await refresh()).status,404);assert.equal(writes,0);
      providerData=data(A,{...complete,subscriberCount:undefined});assert.equal((await refresh()).body.reason,'incomplete_statistics');assert.equal(row.youtube_channel_id,null);assert.equal(writes,0);
    });
    await t.test('official handle lookup binds automatically without changing the supplied link',async()=>{
      const handle=row.platform_link;providerData=data(A,complete);
      const x=await refresh();assert.equal(x.body.updated,true);assert.equal(x.body.youtube_channel_id,A);assert.equal(row.youtube_channel_id,A);assert.equal(row.platform_link,handle);assert.equal(lastRequest.searchParams.get('forHandle'),'@fixture');
      const before=writes;providerData=data(B,{...complete,subscriberCount:'777'});
      assert.equal((await refresh()).body.reason,'youtube_identity_mismatch');assert.equal(writes,before);assert.equal(row.followers,12000);assert.equal(row.youtube_channel_id,A);assert.equal(row.platform_link,handle);
      providerData=data(A,{...complete,subscriberCount:'4321'});
      assert.equal((await refresh()).body.updated,true);assert.equal(row.followers,4321);assert.equal(row.youtube_channel_id,A);
      assert.equal((await edit({platform_link:'https://youtube.com/@Fixture/videos'})).status,200);assert.equal(row.youtube_channel_id,A);
      assert.equal((await edit({youtube_channel_id:B})).status,400);assert.equal(row.youtube_channel_id,A);
    });
    await t.test('confirmed link change clears binding; legacy username then auto-binds',async()=>{
      const legacy='https://www.youtube.com/user/FixtureLegacy';
      assert.equal((await edit({platform_link:legacy})).status,409);assert.equal(row.youtube_channel_id,A);
      assert.equal((await edit({platform_link:legacy},row.edit_version,true)).status,200);assert.equal(row.followers,null);assert.equal(row.avg_views,null);assert.equal(row.youtube_channel_id,null);
      providerData=data(B,complete);
      assert.equal((await refresh()).body.updated,true);assert.equal(lastRequest.searchParams.get('forUsername'),'fixturelegacy');assert.equal(row.youtube_channel_id,B);assert.equal(row.platform_link,legacy);
      // Continue the direct channel-ID regression tests with a deliberate profile edit.
      assert.equal((await edit({platform_link:link(A)},row.edit_version,true)).status,200);assert.equal(row.youtube_channel_id,null);
      providerData=data(B,complete);assert.equal((await refresh()).status,404);assert.equal(row.youtube_channel_id,null);
      providerData=data(A,complete);assert.equal((await refresh()).body.updated,true);assert.equal(lastRequest.searchParams.get('id'),A);
    });
    await t.test('provider partial response leaves saved values; explicit zero is valid',async()=>{
      const before=writes;
      providerData=data(A,{...complete,subscriberCount:undefined});assert.equal((await refresh()).body.reason,'incomplete_statistics');assert.equal(row.followers,12000);
      providerData=data(A,{...complete,hiddenSubscriberCount:true});assert.equal((await refresh()).body.reason,'incomplete_statistics');assert.equal(writes,before);assert.equal(row.youtube_channel_id,A);
      providerData=data(A,{...complete,subscriberCount:'0',viewCount:'0'});const r=await refresh();assert.equal(r.body.updated,true);assert.equal(row.followers,0);assert.equal(row.avg_views,0);
    });
    await t.test('delayed A response cannot overwrite edited B and B manual count',async()=>{
      providerData=data(A,complete);
      let release;paused=new Promise(r=>release=r);let started=new Promise(r=>providerStarted=r);
      const refreshing=refresh();await started;
      assert.equal((await edit({platform_link:link(B)},row.edit_version,true)).status,200);assert.equal(row.followers,null);
      assert.equal((await edit({followers:777},row.edit_version)).status,200);
      release();const result=await refreshing;paused=null;assert.equal(result.status,409);assert.equal(row.followers,777);assert.equal(row.platform_link,link(B));assert.equal(row.youtube_channel_id,null);
    });
    await t.test('replaced channel does not inherit A metrics; incomplete B writes nothing',async()=>{
      assert.equal((await edit({platform_link:link(A)},row.edit_version,true)).status,200);
      assert.equal((await edit({followers:12000,avg_views:3100})).status,200);
      assert.equal((await edit({platform_link:link(B)})).status,409);
      assert.equal(row.followers,12000);
      assert.equal((await edit({platform_link:link(B)},row.edit_version,true)).status,200);
      assert.equal(row.followers,null);assert.equal(row.avg_views,null);
      providerData=data(B,{...complete,hiddenSubscriberCount:true});
      assert.equal((await refresh()).body.reason,'incomplete_statistics');assert.equal(row.followers,null);
      providerData=data(B,{...complete,subscriberCount:'500'});assert.equal((await refresh()).body.updated,true);assert.equal(row.followers,500);assert.equal(row.youtube_channel_id,B);
    });
    await t.test('same-channel manual edit wins, stale notes cannot replay metrics, old client blocked',async()=>{
      const prior=row.edit_version;providerData=data(B,complete);
      let release;paused=new Promise(r=>release=r);let started=new Promise(r=>providerStarted=r);
      const pending=refresh();await started;
      assert.equal((await edit({followers:4321})).status,200);
      release();assert.equal((await pending).status,409);paused=null;
      assert.equal((await edit({notes:'new'},prior)).status,409);assert.equal(row.followers,4321);
      const legacy=await req('',{method:'PUT',body:JSON.stringify({...row,followers:1})});assert.equal(legacy.status,409);
      assert.equal((await edit({notes:'new'})).status,200);assert.equal(row.followers,4321);assert.equal(row.youtube_channel_id,B);
      assert.equal((await edit({platform:'Instagram',platform_link:'https://instagram.com/fixture'},row.edit_version,true)).status,200);assert.equal(row.youtube_channel_id,null);assert.equal(row.followers,null);
    });
  }finally{global.fetch=originalFetch;await new Promise(r=>server.close(r));delete process.env.YOUTUBE_API_KEY;}
});
