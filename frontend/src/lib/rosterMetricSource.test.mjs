import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rosterMetricSource } from './rosterMetricSource.mjs';
const source={source:'meta_business_discovery',account_id:'200',username:'creator',definition:'mean_public_reel_view_count',value:100,sample_count:3,window_start:'2025-01-01T00:00:00Z',window_end:'2025-02-01T00:00:00Z',fetched_at:'2025-02-02T00:00:00Z',scan_complete:false};
test('equal stored counts retain distinct verified and unverified source labels',()=>{
 const verified=rosterMetricSource({platform:'Instagram',instagram_account_id:'200',avg_views:100,instagram_views_meta:source},'avg_views');
 const yt=rosterMetricSource({platform:'YT',avg_views:100},'avg_views');
 const manual=rosterMetricSource({platform:'Instagram',avg_views:100},'avg_views');
 assert.equal(verified.label,'Meta Reel mean · 3 Reels');
 assert.match(verified.title,/2025-01-01 to 2025-02-01.*fetched 2025-02-02/);
 assert.match(verified.title,/paid and organic.*Facebook crossposts/);
 assert.equal(yt.label,'YT saved · unverified');assert.match(yt.title,/not a verified lifetime mean/);
 assert.equal(manual.label,'Saved · unverified');
});
test('missing metrics or mismatched metadata do not acquire false source claims',()=>{
 assert.equal(rosterMetricSource({platform:'Instagram',avg_views:null},'avg_views').label,'');
 assert.equal(rosterMetricSource({platform:'Instagram',avg_views:0},'avg_views').label,'Saved · unverified');
 assert.equal(rosterMetricSource({platform:'Instagram',instagram_account_id:'201',avg_views:100,instagram_views_meta:source},'avg_views').label,'Saved · unverified');
 assert.equal(rosterMetricSource({platform:'Instagram',instagram_account_id:'200',avg_views:0,instagram_views_meta:source},'avg_views').label,'Saved · unverified');
 assert.equal(rosterMetricSource({platform:'Instagram',instagram_account_id:'200',avg_views:0,instagram_views_meta:{...source,value:0}},'avg_views').label,'Meta Reel mean · 3 Reels');
 assert.equal(rosterMetricSource({platform:'Instagram',instagram_account_id:'200',avg_views:0,instagram_views_meta:{...source,value:null}},'avg_views').label,'Saved · unverified');
 assert.equal(rosterMetricSource({platform:'YT',instagram_account_id:'200',avg_views:100,instagram_views_meta:source},'avg_views').label,'YT saved · unverified');
});
