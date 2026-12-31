// A platform label is not proof of the source of a stored metric.
const dateText=value=>{
  if(typeof value!=='string')return null;
  const date=new Date(value);
  return Number.isNaN(date.getTime())?null:date.toISOString().slice(0,10);
};
const present=value=>value!==null&&value!==undefined&&value!=='';
function isMeta(row,meta,definition){
  return row?.platform==='Instagram'&&typeof row.instagram_account_id==='string'&&!!row.instagram_account_id&&
    meta?.source==='meta_business_discovery'&&meta.definition===definition&&meta.account_id===row.instagram_account_id&&
    !!dateText(meta.fetched_at)&&typeof meta.username==='string'&&!!meta.username;
}
export function rosterMetricSource(row,field){
  if(!present(row?.[field]))return {label:'',title:'No saved value; unavailable is not zero.'};
  const meta=field==='followers'?row.instagram_followers_meta:row.instagram_views_meta;
  if(field==='followers'&&isMeta(row,meta,'public_followers_count')){
    return {label:'Meta followers',title:'Meta Business Discovery public follower count · @'+meta.username+' · fetched '+dateText(meta.fetched_at)};
  }
  if(field==='avg_views'&&isMeta(row,meta,'mean_public_reel_view_count')){
    const start=dateText(meta.window_start),end=dateText(meta.window_end);
    if(Number.isInteger(meta.sample_count)&&meta.sample_count>=1&&meta.sample_count<=12&&start&&end&&start<=end&&Number.isInteger(meta.value)&&meta.value>=0&&meta.value===Number(row.avg_views)){
      const coverage=meta.scan_complete===true?'Returned media scan complete':meta.scan_status==='missing_cursor'?'Continuation cursor unavailable; not latest overall':'Bounded scan; not latest overall';
      return {label:'Meta Reel mean · '+meta.sample_count+' Reels',
        title:'Meta Business Discovery · @'+meta.username+' · '+meta.sample_count+' public Reels · sample dates '+start+' to '+end+' · fetched '+dateText(meta.fetched_at)+'. '+coverage+'. Includes paid and organic views; may include Facebook crossposts. Not directly comparable to YouTube lifetime views.'};
    }
  }
  if(row.platform==='YT'){
    return {label:'YT saved · unverified',title:field==='avg_views'?'Saved YouTube roster value; its source is unverified. YouTube Refresh Stats calculates channel-lifetime views per public video, but this stored value may be a manual or imported observation, not a verified lifetime mean.':'Saved YouTube roster value; its source is unverified. May be manually entered or imported.'};
  }
  return {label:'Saved · unverified',title:'Previously saved roster observation. Source is unverified; may be manually entered or imported. Not a confirmed provider statistic.'};
}
