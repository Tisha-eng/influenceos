import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardGreeting } from './dashboardGreeting.mjs';

test('greeting follows India midnight, including the UTC date crossover', () => {
  assert.equal(dashboardGreeting(new Date('2026-12-23T18:29:59Z')), 'Hi night owl');
  assert.equal(dashboardGreeting(new Date('2026-12-23T18:30:00Z')), 'Hi night owl');
  assert.equal(dashboardGreeting(new Date('2026-12-24T00:00:00Z')), 'Good morning');
});
test('greeting changes exactly at the IST morning, afternoon, evening and night boundaries', () => {
  for (const [utc, expected] of [
    ['2026-12-23T23:29:59Z', 'Hi night owl'],
    ['2026-12-23T23:30:00Z', 'Good morning'],
    ['2026-12-24T06:29:59Z', 'Good morning'],
    ['2026-12-24T06:30:00Z', 'Good afternoon'],
    ['2026-12-24T11:29:59Z', 'Good afternoon'],
    ['2026-12-24T11:30:00Z', 'Good evening'],
    ['2026-12-24T16:29:59Z', 'Good evening'],
    ['2026-12-24T16:30:00Z', 'Hi night owl'],
  ]) assert.equal(dashboardGreeting(new Date(utc)), expected, utc);
});
test('equivalent instants produce the same greeting regardless of input offset', () => {
  assert.equal(dashboardGreeting(new Date('2026-12-24T00:00:00+05:30')), dashboardGreeting(new Date('2026-12-23T18:30:00Z')));
});
