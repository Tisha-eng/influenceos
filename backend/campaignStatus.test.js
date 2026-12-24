'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CAMPAIGN_STATUSES, normalizeAssignmentStatus, assignmentStatusSql } = require('./campaignStatus');

test('canonical campaign vocabulary includes the lifecycle statuses and no legacy aliases', () => {
  assert.deepEqual([...CAMPAIGN_STATUSES], ['planning','active','completed','paused','cancelled','archived']);
  assert.equal(CAMPAIGN_STATUSES.has('pending'), false);
});
test('known assignment aliases normalize to the migration 002 vocabulary', () => {
  for (const [source, expected] of [
    ['confirmed','script_pending'],['content_pending','script_pending'],['content_submitted','script_approved'],
    ['approved','script_approved'],['published','content_live'],['live','content_live'],
    [' Script Approved ','script_approved'],['PAYD',undefined],['paid','paid'],['unknown',undefined],[null,undefined],
  ]) assert.equal(normalizeAssignmentStatus(source),expected,String(source));
  const sql=assignmentStatusSql('ci.status');
  assert.match(sql,/WHEN 'published' THEN 'content_live'/);
  assert.match(sql,/WHEN 'confirmed' THEN 'script_pending'/);
  assert.match(sql,/ELSE ci.status END/);
});
