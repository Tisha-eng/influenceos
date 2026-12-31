'use strict';
const { classifyProfile } = require('./creatorProfile');
const { nonnegativeInteger } = require('./youtubeRefresh');

const SAMPLE_SIZE=12, PAGE_SIZE=25, MAX_PAGES=3;
const idString=v=>typeof v==='string'&&/^\d{1,32}$/.test(v)?v:null;
const count=v=>{const n=nonnegativeInteger(v);return n!==null&&n<=2147483647?n:null;};
function instagramProfile(link,platform='Instagram'){
  let raw=String(link??'').trim();
  if(/^(?:www\.)?instagram\.com\//i.test(raw))raw='https://'+raw;
  const p=classifyProfile(raw,platform);
  return p?.platform==='Instagram'?p:null;
}
function changesInstagramIdentity(before,after){
  if(before.platform!=='Instagram'&&after.platform!=='Instagram')return false;
  if(before.platform===after.platform&&before.platform_link===after.platform_link)return false;
  const a=instagramProfile(before.platform_link,before.platform),b=instagramProfile(after.platform_link,after.platform);
  return !a||!b||a.key!==b.key;
}
function getConfig(env=process.env){
  if(env.INSTAGRAM_REFRESH_ENABLED!=='true')return null;
  const caller=idString(env.META_IG_USER_ID),version=String(env.META_GRAPH_API_VERSION||'');
  const token=env.META_ACCESS_TOKEN;
  if(!caller||!/^v\d{2}\.0$/.test(version)||typeof token!=='string'||!token.trim()||/\s/.test(token))return null;
  return {caller,version,token};
}
class InstagramError extends Error {
  constructor(reason,message){super(message);this.reason=reason;}
}
function metaUrl(profile,config,cursor){
  // Only a validated single IG username and opaque, restricted cursor enter
  // the Graph field-expansion syntax. Never follow remote pagination URLs.
  const after=cursor?'.after('+cursor+')':'';
  const fields='id,business_discovery.username('+profile.identity+'){id,username,followers_count,media.limit('+PAGE_SIZE+')'+after+'{id,timestamp,media_product_type,view_count}}';
  const url=new URL('https://graph.facebook.com/'+config.version+'/'+config.caller);
  url.searchParams.set('fields',fields);
  return url;
}
function sampleReels(media,coverageComplete,scanStatus=coverageComplete?'exhausted':'bounded'){
  // Returned media may include non-Reels and duplicates. Retain exact valid
  // timestamps and counts; never replace missing metrics with zero.
  const observed=new Map();
  let invalid=false;
  for(const item of media){
    if(typeof item?.media_product_type!=='string'){invalid=true;continue;}
    if(item.media_product_type!=='REELS')continue;
    const id=idString(item.id),time=typeof item.timestamp==='string'?Date.parse(item.timestamp):NaN;
    if(!id||!Number.isFinite(time)||time>Date.now()+60000){invalid=true;continue;}
    const entry={id,time,views:count(item.view_count)};
    const old=observed.get(id);
    if(old&&(old.time!==entry.time||old.views!==entry.views)){invalid=true;continue;}
    observed.set(id,entry);
  }
  const reels=[...observed.values()].sort((a,b)=>b.time-a.time||a.id.localeCompare(b.id));
  const selected=reels.slice(0,SAMPLE_SIZE);
  // If a full sample cannot be formed and the scan is incomplete, or any
  // selected Reel is missing counts, retain previous saved average instead.
  if(invalid||!selected.length||(!coverageComplete&&selected.length<SAMPLE_SIZE)||selected.some(x=>x.views===null))return null;
  const avg=Math.round(selected.reduce((sum,item)=>sum+item.views,0)/selected.length);
  return {value:avg,sample_count:selected.length,window_start:new Date(selected.at(-1).time).toISOString(),
    window_end:new Date(selected[0].time).toISOString(),scanned_media:media.length,eligible_reels:reels.length,scan_complete:coverageComplete,scan_status:scanStatus};
}
async function lookupInstagram(profile,config,fetcher=fetch){
  const signal=AbortSignal.timeout(12000);
  let target=null,followers=null,cursor=null,complete=false,mediaUsable=true,scanStatus='page_limit';
  const media=[],seenCursors=new Set();
  for(let page=0;page<MAX_PAGES;page++){
    let response,data;
    try{
      response=await fetcher(metaUrl(profile,config,cursor),{headers:{Authorization:'Bearer '+config.token},redirect:'error',signal});
      data=await response.json();
    }catch{throw new InstagramError('instagram_provider_unavailable','Instagram statistics could not be retrieved. Saved counts were not changed.');}
    if(!response.ok||data?.error){
      const code=data?.error?.code;
      if([190,102,10,200].includes(code)||response.status===401||response.status===403)
        throw new InstagramError('instagram_authorization','Meta authorization is expired, missing required access, or the account is not eligible. Saved counts were not changed.');
      if([4,17,32,613].includes(code)||response.status===429)
        throw new InstagramError('instagram_rate_limit','Meta rate limit reached. Try later; saved counts were not changed.');
      if(code===100||response.status===404)
        throw new InstagramError('instagram_ineligible','Meta could not return this Business Discovery profile. Verify the eligible public professional account and approved API version/fields.');
      throw new InstagramError('instagram_provider_unavailable','Instagram statistics could not be retrieved. Saved counts were not changed.');
    }
    const discovery=data?.business_discovery;
    if(idString(data?.id)===config.caller&&discovery==null)throw new InstagramError('instagram_ineligible','Instagram did not expose this profile through Business Discovery. It may be private, non-professional or restricted.');
    const targetId=idString(discovery?.id),username=typeof discovery?.username==='string'?discovery.username.toLowerCase():null;
    if(idString(data?.id)!==config.caller||!targetId||username!==profile.identity||(target&&target.id!==targetId))
      throw new InstagramError('instagram_identity_mismatch','Meta did not verify the expected professional account and exact username. No counts changed.');
    if(!target){target={id:targetId,username};followers=count(discovery.followers_count);}
    const bucket=discovery.media;
    if(!Array.isArray(bucket?.data)){mediaUsable=false;break;}
    // Enforce the advertised maximum rather than processing unbounded output.
    if(bucket.data.length>PAGE_SIZE){mediaUsable=false;break;}
    media.push(...bucket.data);
    // Business Discovery's nested media expansion deliberately omits "next"
    // and "previous" links. Continue with an explicit after cursor, even
    // without next. The official Graph field-expansion syntax is
    // media.limit(N).after(CURSOR){...}; never follow arbitrary URLs.
    const next=bucket.paging?.cursors?.after;
    if(next===undefined){
      // A full page without a cursor is ambiguous, not proof of exhaustion.
      // A shorter page with no continuation cursor or contradictory next
      // link is the conservative terminal condition for this nested edge.
      complete=bucket.data.length<PAGE_SIZE&&!bucket.paging?.next;
      scanStatus=complete?'exhausted':'missing_cursor';
      break;
    }
    if(typeof next!=='string'||!/^[A-Za-z0-9_+/=-]{1,512}$/.test(next)||seenCursors.has(next)){mediaUsable=false;scanStatus='invalid_cursor';break;}
    seenCursors.add(next);cursor=next;
  }
  const stats={account:target,followers,average:mediaUsable?sampleReels(media,complete,scanStatus):null};
  return stats;
}
function provenance(stats,config,now=new Date().toISOString()){
  const base={source:'meta_business_discovery',account_id:stats.account.id,username:stats.account.username,api_version:config.version,fetched_at:now};
  return {followers:stats.followers===null?null:{...base,definition:'public_followers_count'},
    avg_views:stats.average===null?null:{...base,definition:'mean_public_reel_view_count',...stats.average}};
}
module.exports={instagramProfile,changesInstagramIdentity,getConfig,lookupInstagram,provenance,sampleReels,InstagramError};
