import test from 'node:test';
import assert from 'node:assert/strict';
import { profileUrl } from './profileUrl.mjs';

test('maps Instagram handles to absolute profile URLs', () => {
  assert.equal(profileUrl('@devxrohit', 'Instagram'), 'https://www.instagram.com/devxrohit');
  assert.equal(profileUrl(' @yuvraj.bytes ', 'ig'), 'https://www.instagram.com/yuvraj.bytes');
  assert.equal(profileUrl('creator_name', 'insta'), 'https://www.instagram.com/creator_name');
});

test('maps YouTube and LinkedIn handles by platform', () => {
  assert.equal(profileUrl('@creator', 'YT'), 'https://www.youtube.com/@creator');
  assert.equal(profileUrl('creator', 'YouTube'), 'https://www.youtube.com/@creator');
  assert.equal(profileUrl('@person-name', 'LinkedIn'), 'https://www.linkedin.com/in/person-name');
});

test('preserves absolute web URLs and adds a scheme to known social URLs', () => {
  const url = 'https://www.instagram.com/abhinavpinch?source=profile';
  assert.equal(profileUrl(url, 'Instagram'), url);
  assert.equal(profileUrl('http://example.com/a?x=1', 'unknown'), 'http://example.com/a?x=1');
  assert.equal(profileUrl('www.youtube.com/@creator', 'YT'), 'https://www.youtube.com/@creator');
  assert.equal(profileUrl('linkedin.com/in/person', 'LinkedIn'), 'https://linkedin.com/in/person');
});

test('does not turn malformed, unsafe or unknown handles into links', () => {
  for (const value of ['', ' ', null, '@', 'javascript:alert(1)', '//example.com', 'bad/name', 'https://', 'http://user:pass@example.com']) {
    assert.equal(profileUrl(value, 'Instagram'), null);
  }
  assert.equal(profileUrl('@creator', 'unknown'), null);
  assert.equal(profileUrl('@creator', null), null);
});
