// When an open tab may reload itself to get a new release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldReload } from '../public/app-version.js';

const ready = { loaded: '1.0.0', server: '1.0.1', hidden: true, unsent: false, reloaded: null };

test('a hidden tab with nothing unsent reloads for a new version, once', () => {
  assert.equal(shouldReload(ready), true);
  assert.equal(shouldReload({ ...ready, reloaded: '1.0.0' }), true, 'an earlier version does not count');
  assert.equal(shouldReload({ ...ready, reloaded: '1.0.1' }), false, 'never twice for one version');
});

test('a tab does not reload while visible, with unsent work, or without a new version', () => {
  assert.equal(shouldReload({ ...ready, hidden: false }), false);
  assert.equal(shouldReload({ ...ready, unsent: true }), false);
  assert.equal(shouldReload({ ...ready, server: '1.0.0' }), false);
  assert.equal(shouldReload({ ...ready, server: undefined }), false);
});
