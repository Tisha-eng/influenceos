'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),express=require('express'),jwt=require('jsonwebtoken');
const {instagramProfile,changesInstagramIdentity,getConfig,lookupInstagram,provenance,sampleReels}=require('./instagramRefresh');
const config={caller:'100',version:'v27.0',token:'synthetic-not-a-real-token'}, profile=instagramProfile('https://www.instagram.com/creator/');
const time=n=>new Date(Date.UTC(2025,0,n)).toISOString();
const reel=(id,n,view_count)=>({id:String(id),timestamp:time(n),media_product_type:'REELS',view_count});
const data=(media,extras={})=>({id:config.caller,business_discovery:{id:'200',username:'Creator',followers_count:321,media:{data:media},...extras}});
const response=(body,status=200)=>({ok:status===200,status,json:async()=>body});
test('claimed Instagram identity and fail-closed config',()=>{
 assert(profile);assert.equal(profile.identity,'creator');for(const url of ['https://instagram.com/reel/example','https://instagram.com/p/abc','https://instagram.com.evil.test/creator','https://instagram.com/@creator','https://evil.test/instagram.com/creator'])assert.equal(instagramProfile(url),null,url);
 assert.equal(changesInstagramIdentity({platform:'Instagram',platform_link:'@creator'},{platform:'Instagram',platform_link:'https://instagram.com/CREATOR/'}),false);
 assert.equal(changesInstagramIdentity({platform:'Instagram',platform_link:'@creator'},{platform:'Instagram',platform_link:'@other'}),true);
 assert.equal(getConfig({META_IG_USER_ID:'100',META_GRAPH_API_VERSION:'v27.0',META_ACCESS_TOKEN:'synthetic'}),null);
 assert.equal(getConfig({INSTAGRAM_REFRESH_ENABLED:'true',META_IG_USER_ID:'wrong',META_GRAPH_API_VERSION:'v27.0',META_ACCESS_TOKEN:'synthetic'}),null);
});
test('bounded official nested media, true zero, deduplication, sorting, provenance',async()=>{
 const calls=[];
 const media=[reel(5,5,0),reel(3,3,30),{id:'2',media_product_type:'FEED',view_count:99999},reel(4,4,60),reel(5,5,0)];
 const stats=await lookupInstagram(profile,config,async(url,opts)=>{calls.push({url,opts});return response(data(media))});
 assert.equal(stats.followers,321);assert.equal(stats.average.value,30);assert.equal(stats.average.sample_count,3);assert.equal(stats.average.window_end,time(5));
 assert.equal(calls[0].url.hostname,'graph.facebook.com');assert.equal(calls[0].url.searchParams.get('access_token'),null);assert.equal(calls[0].opts.headers.Authorization,'Bearer '+config.token);assert.equal(calls[0].opts.redirect,'error');
 assert.match(calls[0].url.searchParams.get('fields'),/business_discovery\.username\(creator\).*media\.limit\(25\).*view_count/);
 assert.equal(provenance(stats,config,time(10)).avg_views.source,'meta_business_discovery');
 const zero=await lookupInstagram(profile,config,async()=>response(data([reel(1,1,0)],{followers_count:0})));
 assert.equal(zero.followers,0);assert.equal(zero.average.value,0);
});
test('missing/invalid selected views, no denominator, unsafe cursor and bounded scan',async()=>{
 for(const media of [[],[reel(1,1,undefined)],[reel(1,1,2),reel(2,2,undefined)],[reel(1,1,2),reel(1,1,3)],[{id:'1',view_count:3}],[{id:'1',timestamp:'invalid',media_product_type:'REELS',view_count:3}]])assert.equal(sampleReels(media,true),null);
 let calls=0;const page1=data([reel(1,1,10)],{media:{data:[reel(1,1,10)],paging:{cursors:{before:'START',after:'SAFE_1'}}}});
 const stats=await lookupInstagram(profile,config,async(url)=>{calls++;if(calls===1)return response(page1);assert.match(url.searchParams.get('fields'),/after\(SAFE_1\)/);return response(data([reel(2,2,30)]))});
 assert.equal(calls,2);assert.equal(stats.average.value,20);assert.equal(stats.average.scan_complete,true);assert.equal(stats.average.scan_status,'exhausted');
 const unsafe=await lookupInstagram(profile,config,async()=>response(data([],{media:{data:[reel(1,1,10)],paging:{next:'https://evil.test/',cursors:{after:'bad){id'}}}})));
 assert.equal(unsafe.average,null);assert.equal(unsafe.followers,321);
 let pages=0;
 const bounded=await lookupInstagram(profile,config,async()=>{pages++;return response(data([],{media:{data:Array.from({length:5},(_,i)=>reel((pages-1)*5+i+1,(pages-1)*5+i+1,100)),paging:{next:'https://evil.test/',cursors:{after:'SAFE_'+pages}}}}))});
 assert.equal(pages,3);assert.equal(bounded.average.sample_count,12);assert.equal(bounded.average.scan_complete,false);
});
test('after-only nested paging handles exhaustion, repetition, malformed and missing continuation',async()=>{
 const photo=i=>({id:String(i),media_product_type:'FEED'});
 const full=Array.from({length:25},(_,i)=>i<3?reel(i+1,i+1,100):photo(i+1));
 let pages=0;
 const paged=await lookupInstagram(profile,config,async(url)=>{
   pages++;if(pages===1)return response(data([],{media:{data:full,paging:{cursors:{after:'NEXT'}}}}));
   assert.match(url.searchParams.get('fields'),/media\.limit\(25\)\.after\(NEXT\)/);
   return response(data(Array.from({length:9},(_,i)=>reel(i+100,i+4,200))));
 });
 assert.equal(pages,2);assert.equal(paged.average.sample_count,12);assert.equal(paged.average.value,175);assert.equal(paged.average.scan_complete,true);
 const ambiguous=await lookupInstagram(profile,config,async()=>response(data(full)));
 assert.equal(ambiguous.average,null); // only three Reels, full page without after
 const sufficient=await lookupInstagram(profile,config,async()=>response(data(Array.from({length:25},(_,i)=>reel(i+1,i+1,10)))));
 assert.equal(sufficient.average.sample_count,12);assert.equal(sufficient.average.scan_complete,false);assert.equal(sufficient.average.scan_status,'missing_cursor');
 let attempts=0;
 const duplicate=await lookupInstagram(profile,config,async()=>{attempts++;return response(data([],{media:{data:[reel(1,1,1)],paging:{cursors:{after:'REPEATED'}}}}))});
 assert.equal(attempts,2);assert.equal(duplicate.average,null);
 const invalid=await lookupInstagram(profile,config,async()=>response(data([],{media:{data:[reel(1,1,10)],paging:{cursors:{after:null}}}})));
 assert.equal(invalid.average,null);
 const inconsistent=await lookupInstagram(profile,config,async()=>response(data([],{media:{data:[reel(1,1,10)],paging:{next:'https://untrusted.test'}}})));
 assert.equal(inconsistent.average,null);
});
test('official provider failures and identity mismatches never expose provider details',async()=>{
 for(const [body,status,reason] of [[{error:{code:190,message:'secret value'}},400,'instagram_authorization'],[{error:{code:4}},429,'instagram_rate_limit'],[{error:{code:100}},400,'instagram_ineligible'],[{id:'100'},200,'instagram_ineligible'],[{id:'999',business_discovery:{id:'200',username:'creator'}},200,'instagram_identity_mismatch'],[data([],{username:'other'}),200,'instagram_identity_mismatch']]){
  await assert.rejects(lookupInstagram(profile,config,async()=>response(body,status)),e=>e.reason===reason&&!e.message.includes('secret value'));
 }
 await assert.rejects(lookupInstagram(profile,config,async()=>{throw Error('secret value')}),e=>e.reason==='instagram_provider_unavailable'&&!e.message.includes('secret'));
});
test('authenticated refresh: disabled gate, identity review, valid zero, partial result, stale and duplicate guards, manual provenance clear',async t=>{
 const env={INSTAGRAM_REFRESH_ENABLED:process.env.INSTAGRAM_REFRESH_ENABLED,META_IG_USER_ID:process.env.META_IG_USER_ID,META_GRAPH_API_VERSION:process.env.META_GRAPH_API_VERSION,META_ACCESS_TOKEN:process.env.META_ACCESS_TOKEN,META_REFRESH_OWNER_EMAIL:process.env.META_REFRESH_OWNER_EMAIL,JWT_SECRET:process.env.JWT_SECRET};
 process.env.JWT_SECRET='synthetic-instagram-route';delete process.env.INSTAGRAM_REFRESH_ENABLED;delete process.env.META_REFRESH_OWNER_EMAIL;
 let row={id:'r',name:'Creator',platform:'Instagram',platform_link:'https://instagram.com/creator',followers:500,avg_views:200,edit_version:'1',instagram_account_id:null,instagram_followers_meta:null,instagram_views_meta:null};
 let ownerRows=[{id:'synthetic',email:'Owner@Example.test'}];
 let version=1,writes=0,calls=0,provider=data([reel(1,1,0)],{followers_count:0}),pause=null,started=null;
 const change=values=>{row={...row,...values,edit_version:String(++version)}};
 const db={query:async(sql,p)=>{
  if(sql.startsWith('SELECT id,email FROM users')){assert.deepEqual(p,['owner@example.test']);return {rows:ownerRows};}
  if(sql.startsWith('SELECT *, xmin'))return {rows:[{...row}]};if(sql.startsWith('SELECT xmin'))return {rows:[{edit_version:row.edit_version}]};
  if(sql.startsWith('UPDATE influencers SET followers=$1, avg_views=$2, instagram_account_id')){
   if(p[6]!==row.edit_version||p[7]!==row.platform||p[8]!==row.platform_link)return {rows:[]};
   writes++;change({followers:p[0],avg_views:p[1],instagram_account_id:p[2],instagram_followers_meta:p[3],instagram_views_meta:p[4]});return {rows:[{...row}]};
  }
  if(sql.startsWith('UPDATE influencers SET ')){
   if(p.at(-1)!==row.edit_version)return {rows:[]};
   const fields=sql.split(' SET ')[1].split(' WHERE ')[0].split(', ').map(x=>x.split('=')[0]);
   writes++;change(Object.fromEntries(fields.map((k,i)=>[k,p[i]])));return {rows:[{...row}]};
  }
  if(sql.startsWith('INSERT INTO activity_log'))return {rows:[]};
  throw Error('unexpected SQL');
 }};
 const old=Module._load;Module._load=function(n,p,i){if(n==='../db'&&/\/routes\/influencers\.js$/.test(p?.filename))return db;return old.call(this,n,p,i)};
 const app=express();app.use(express.json());try{app.use('/api/influencers',require('./routes/influencers'));}finally{Module._load=old;}
 const original=global.fetch;global.fetch=async(u,o)=>{if(String(u).startsWith('https://graph.facebook.com/')){calls++;if(pause){started?.();await pause;}return response(provider);}return original(u,o)};
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port+'/api/influencers/r',headers={Authorization:'Bearer '+jwt.sign({id:'synthetic',email:'OWNER@example.test',role:'member'},process.env.JWT_SECRET),'Content-Type':'application/json'};
 async function call(path,method,body,alternate){const r=await fetch(base+path,{headers:alternate||headers,method,body:JSON.stringify(body||{})});return {status:r.status,body:await r.json()}}
 const refresh=confirmation=>call('/refresh-stats','POST',confirmation?{instagram_confirmation:confirmation}:{});
 const edit=(changes,confirm_channel_change=false)=>call('','PUT',{changes,expected_version:row.edit_version,confirm_channel_change});
 try{
  assert.equal((await refresh()).body.reason,'instagram_oauth_required');assert.equal(calls,0);
  Object.assign(process.env,{INSTAGRAM_REFRESH_ENABLED:'true',META_IG_USER_ID:config.caller,META_GRAPH_API_VERSION:config.version,META_ACCESS_TOKEN:config.token});
  assert.equal((await refresh()).body.reason,'instagram_owner_only');assert.equal(calls,0);
  process.env.META_REFRESH_OWNER_EMAIL=' Owner@example.test ';
  for(const user of [{id:'nonowner',email:'someone@example.test',role:'admin'},{id:'synthetic',role:'admin'},{id:'nonowner',email:'owner@example.test',role:'admin'}]){
    const alternate={...headers,Authorization:'Bearer '+jwt.sign(user,process.env.JWT_SECRET)};
    const denied=await call('/refresh-stats','POST',{},alternate);
    assert.equal(denied.body.reason,'instagram_owner_only');assert.equal(calls,0);assert.equal(writes,0);
  }
  ownerRows=[];assert.equal((await refresh()).body.reason,'instagram_owner_only');assert.equal(calls,0);
  ownerRows=[{id:'synthetic',email:'Owner@Example.test'},{id:'duplicate',email:'owner@example.test'}];
  assert.equal((await refresh()).body.reason,'instagram_owner_only');assert.equal(calls,0);
  ownerRows=[{id:'synthetic',email:'Owner@Example.test'}];
  change({platform_link:'https://instagram.com/reel/invalid'});assert.equal((await refresh()).status,400);assert.equal(calls,0);change({platform_link:'https://instagram.com/creator'});
  provider=data([],{username:'different'});assert.equal((await refresh()).body.reason,'instagram_identity_mismatch');assert.equal(writes,0);assert.equal(row.instagram_account_id,null);
  provider=data([],{followers_count:undefined});assert.equal((await refresh()).body.reason,'instagram_incomplete');assert.equal(writes,0);assert.equal(row.instagram_account_id,null);
  provider=data([reel(1,1,undefined)],{followers_count:0});
  assert.equal((await refresh({account_id:'201',username:'creator',edit_version:row.edit_version})).status,409);assert.equal(writes,0);
  const confirmed=await refresh();assert.equal(confirmed.body.updated,true);assert.equal(row.followers,0);assert.equal(row.avg_views,200);assert.equal(row.instagram_views_meta,null);assert.equal(row.instagram_account_id,'200');
  provider=data([reel(1,1,0)],{followers_count:0});assert.equal((await refresh()).body.updated,true);assert.equal(row.avg_views,0);
  const oldViews=row.instagram_views_meta;
  provider=data([reel(2,2,undefined)],{followers_count:123});assert.equal((await refresh()).body.updated,true);assert.equal(row.followers,123);assert.equal(row.avg_views,0);assert.equal(row.instagram_views_meta,oldViews);
  const begin=new Promise(r=>started=r);let release;pause=new Promise(r=>release=r);
  const pending=refresh();await begin;assert.equal((await refresh()).status,409);
  assert.equal((await edit({followers:777})).status,200);assert.equal(row.instagram_followers_meta,null);release();assert.equal((await pending).status,409);pause=null;assert.equal(row.followers,777);
  const beforeRevocationWrites=writes;const waitOwner=new Promise(r=>started=r);pause=new Promise(r=>release=r);
  const revocation=refresh();await waitOwner;ownerRows=[];release();
  assert.equal((await revocation).body.reason,'instagram_owner_only');assert.equal(writes,beforeRevocationWrites);pause=null;
  ownerRows=[{id:'synthetic',email:'Owner@Example.test'}];
  provider=data([reel(2,2,undefined)],{id:'300',followers_count:456});const rebind=await refresh();assert.equal(rebind.body.reason,'instagram_account_review');assert.equal(row.instagram_account_id,'200');
  assert.equal((await refresh({account_id:'300',username:'creator',edit_version:row.edit_version})).body.updated,true);assert.equal(row.instagram_account_id,'300');assert.equal(row.avg_views,null);assert.equal(row.instagram_views_meta,null);
  assert.equal((await edit({platform_link:'https://instagram.com/other'})).status,409);assert.equal((await edit({platform_link:'https://instagram.com/other'},true)).status,200);assert.equal(row.instagram_account_id,null);assert.equal(row.followers,null);
 }finally{global.fetch=original;for(const [k,v] of Object.entries(env)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await new Promise(r=>server.close(r));}
});
