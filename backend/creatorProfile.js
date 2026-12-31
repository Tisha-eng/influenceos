'use strict';

// These keys represent claimed profile addresses, not provider-verified identity.
// They may be used for exact matching only; never infer cross-platform ownership.
const platformAliases = new Map(Object.entries({
  yt:'YT', youtube:'YT', 'you tube':'YT', instagram:'Instagram', insta:'Instagram', ig:'Instagram', linkedin:'LinkedIn', li:'LinkedIn'
}));
const clean = v => String(v ?? '').trim();
const platformName = v => platformAliases.get(clean(v).toLowerCase()) || null;
const nameKey = v => clean(v).normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
const hosts = new Map([
  ['youtube.com','YT'],['www.youtube.com','YT'],['m.youtube.com','YT'],
  ['instagram.com','Instagram'],['www.instagram.com','Instagram'],['m.instagram.com','Instagram'],
  ['linkedin.com','LinkedIn'],['www.linkedin.com','LinkedIn']
]);
const handlePattern = /^[\p{L}\p{N}\p{M}_.-]+$/u;
const instagramReserved = new Set(['p','reel','reels','stories','tv','explore','accounts','direct','about','developer','legal','web','share','challenge','graphql','api','oauth','privacy','terms']);
function classifyProfile(value, declaredValue) {
  const raw=clean(value), declared=platformName(declaredValue);
  if (!raw || (clean(declaredValue) && !declared)) return null;
  let url=raw;
  // Only explicit @ handles with a known platform can stand in for a URL.
  if (raw.startsWith('@') && handlePattern.test(raw.slice(1)) && declared) {
    const path={YT:'youtube.com/@',Instagram:'instagram.com/',LinkedIn:'linkedin.com/in/'}[declared];
    url='https://'+path+encodeURIComponent(raw.slice(1));
  }
  if (!/^https?:\/\//i.test(url) || /[\s\\]/u.test(url) || url.length>500) return null;
  let u;
  try { u=new URL(url); } catch { return null; }
  const platform=hosts.get(u.hostname);
  if (!platform || (declared && declared!==platform) || u.username || u.password || u.port) return null;
  // Reject URL path normalization tricks, ambiguous escapes and decoded separators.
  const rawPath=url.match(/^https?:\/\/[^/?#]+([^?#]*)/i)?.[1] || '';
  if (rawPath.includes('//')) return null;
  let segments;
  try { segments=rawPath.replace(/^\//,'').replace(/\/$/,'').split('/').map(decodeURIComponent); } catch { return null; }
  if (segments.some(s=>!s || s==='.' || s==='..' || /[/%?#\\\s]/u.test(s))) return null;
  const [first,second,third]=segments;
  let kind, identity;
  if(platform==='YT'){
    const tabs=new Set(['featured','videos','shorts','streams','playlists','community','about']);
    if(first.startsWith('@') && handlePattern.test(first.slice(1)) && (segments.length===1 || (segments.length===2 && tabs.has(second)))) {
      kind='handle'; identity=first.slice(1).toLowerCase();
    } else if(first==='channel' && /^UC[A-Za-z0-9_-]{22}$/.test(second||'') && (segments.length===2 || (segments.length===3 && tabs.has(third)))) {
      kind='channel'; identity=second;
    } else if(first==='user' && /^[A-Za-z0-9_-]+$/.test(second||'') && (segments.length===2 || (segments.length===3 && tabs.has(third)))) {
      kind='username'; identity=second.toLowerCase();
    } else return null;
  } else if (platform==='Instagram') {
    if(segments.length!==1 || !/^[A-Za-z0-9._]{1,30}$/.test(first) || instagramReserved.has(first.toLowerCase())) return null;
    kind='handle'; identity=first.toLowerCase();
  } else {
    if(segments.length!==2 || first!=='in' || !handlePattern.test(second)) return null;
    kind='profile'; identity=second.toLowerCase();
  }
  return {platform,key:platform+':'+kind+':'+identity,url,kind,identity};
}

// Duplicate claimed keys and unresolved legacy names require human review,
// never a name-only update. Distinct valid profile addresses remain separate.
function planRosterRows(rows,people) {
  const savedKeys=new Map(), savedNames=new Map(), incomingKeys=new Map();
  function add(map,key,item){if(key)(map.get(key)||map.set(key,[]).get(key)).push(item);}
  for(const person of people){
    const profile=classifyProfile(person.platform_link,person.platform);
    // A URL with a conflicting stored platform is still a claim, not an
    // opportunity to silently create a second row for the same address.
    const claimed=profile || classifyProfile(person.platform_link);
    add(savedKeys,claimed?.key,{person,valid:!!profile});
    add(savedNames,nameKey(person.name),{person,profile});
  }
  const candidates=rows.map(row=>({row,profile:classifyProfile(row.platform_link,row.platform)}));
  for(const c of candidates)add(incomingKeys,c.profile?.key,c);
  const review=message=>({status:'review',message});
  return candidates.map(({row,profile})=>{
    if(!nameKey(row.name))return review('Missing name; row skipped.');
    if(!profile)return review('Supply a valid creator profile matching the platform; this row will not be imported by name alone.');
    if(incomingKeys.get(profile.key).length>1)return review('Duplicate profile in this file; keep one verified row.');
    const matches=savedKeys.get(profile.key)||[];
    if(matches.length>1)return review('Multiple saved records claim this profile; review the roster manually.');
    const named=savedNames.get(nameKey(row.name))||[];
    if(matches.length===1){
      const {person,valid}=matches[0];
      if(!valid)return review('Saved profile and platform conflict; confirm identity manually.');
      if(person.archived_at)return review('This influencer is archived. Restore the existing profile before importing.');
      if(nameKey(person.name)!==nameKey(row.name))return review('Profile matches a different saved name; confirm identity manually.');
      return {status:'update',profile,person};
    }
    if(named.some(({person,profile:old})=>!old && (!platformName(person.platform)||platformName(person.platform)===profile.platform)))
      return review('An existing record with this name has no valid profile; confirm the match manually.');
    return {status:'new',profile};
  });
}
module.exports={classifyProfile,planRosterRows,platformName,nameKey};
