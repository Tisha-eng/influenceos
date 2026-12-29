'use strict';
const { classifyProfile } = require('./creatorProfile');
const clean=v=>String(v??'').trim();
const channelPattern=/^UC[A-Za-z0-9_-]{22}$/;
function youtubeProfile(value,platform='YT'){
  let raw=clean(value);
  if(/^(?:(?:www|m)\.)?youtube\.com\//i.test(raw))raw='https://'+raw;
  const profile=classifyProfile(raw,platform);
  return profile?.platform==='YT'?profile:null;
}
function lookupUrl(profile,key){
  const parameter={handle:'forHandle',channel:'id',username:'forUsername'}[profile.kind];
  const u=new URL('https://www.googleapis.com/youtube/v3/channels');
  u.searchParams.set('part','statistics,snippet');
  u.searchParams.set(parameter,profile.kind==='handle'?'@'+profile.identity:profile.identity);
  u.searchParams.set('key',key);
  return u;
}
function nonnegativeInteger(value){
  if(typeof value==='string' && !/^\d+$/.test(value))return null;
  if(typeof value!=='string' && typeof value!=='number')return null;
  const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;
}
function readChannel(data,profile){
  if(!Array.isArray(data?.items)||data.items.length!==1)return null;
  const item=data.items[0];
  if(!item||typeof item.id!=='string'||!channelPattern.test(item.id))return null;
  if(profile.kind==='channel'&&item.id!==profile.identity)return null;
  const stats=item.statistics||{};
  const followers=(stats.hiddenSubscriberCount!==undefined&&stats.hiddenSubscriberCount!==false)?null:nonnegativeInteger(stats.subscriberCount);
  const views=nonnegativeInteger(stats.viewCount),videos=nonnegativeInteger(stats.videoCount);
  // Keep the existing channel-lifetime average, not a claim about recent,
  // unique or organic viewers. No denominator is invented for a missing count.
  const avgViews=views!==null&&videos!==null&&videos>0?Math.round(views/videos):null;
  return {id:item.id,title:typeof item.snippet?.title==='string'?item.snippet.title.slice(0,200):'',followers:followers!==null&&followers<=2147483647?followers:null,avg_views:avgViews!==null&&avgViews<=2147483647?avgViews:null,video_count:videos};
}
// A changed mutable claim is not verified to represent the same channel.
function changesYoutubeIdentity(before,after){
  if(before.platform!=='YT'&&after.platform!=='YT')return false;
  if(before.platform===after.platform&&before.platform_link===after.platform_link)return false;
  const a=youtubeProfile(before.platform_link,before.platform),b=youtubeProfile(after.platform_link,after.platform);
  return !a||!b||a.key!==b.key;
}
module.exports={youtubeProfile,lookupUrl,readChannel,changesYoutubeIdentity,nonnegativeInteger};
