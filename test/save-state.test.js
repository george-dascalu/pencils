import test from 'node:test';
import assert from 'node:assert/strict';
import { copyLabel, saveIssue, saveState } from '../public/save-state.js';

test('save warnings distinguish storage, conflict, offline, validation and retryable failures', () => {
  assert.equal(saveIssue([]), null);
  assert.equal(saveIssue([{ running: true }]), null);
  assert.match(saveIssue([], { online: false }).action, /network/);
  assert.match(saveIssue([{ error: 'offline' }], { online: false }).cause, /kept in this browser/);
  const storage = saveIssue([{ conflict: {} }], { storageError: true, online: false });
  assert.match(storage.cause, /may only be in this tab/);
  assert.doesNotMatch(storage.cause, /kept in this browser/);
  assert.match(saveIssue([{ conflict: {} }]).action, /compare/);
  assert.match(saveIssue([{ error: 'Invalid data', blocked: true }]).action, /Correct the issue/);
  assert.match(saveIssue([{ error: 'Invalid data', blocked: true }]).action, /Retry save/);
  assert.match(saveIssue([{ error: 'Temporary error' }]).action, /automatically/);
  assert.match(saveIssue([{ error: 'A board supports up to 500 frames.', packedBoard: true }]).cause, /more than 500 frames/);
});

test('save labels explain where edits remain and what conflict action is needed', () => {
  assert.equal(saveState([], { storageError: true }), 'Browser draft storage unavailable — keep this tab open');
  assert.equal(saveState([{ conflict: {} }]), 'Edits need review — open Recovery & backups');
});

test('idle saves stay quiet while pending work and failures remain visible', () => {
  assert.equal(saveState([]), '');
  assert.equal(saveState([{ running: true }]), 'Saving…');
  assert.match(saveState([{ error: 'Disk full' }]), /Disk full/);
});

test('a page shown from its offline copy says when the copy was made', () => {
  const now = new Date(2026, 9, 14, 18, 0);
  assert.match(copyLabel(new Date(2026, 9, 14, 14, 5).toISOString(), now), /^Offline copy from (14:05|02:05 PM)$/);
  assert.match(copyLabel(new Date(2026, 9, 13, 14, 5).toISOString(), now), /^Offline copy from .*13.*(14:05|02:05 PM)$/);
  assert.match(saveIssue([], { online: false, copy: new Date().toISOString() }).title, /^Offline copy from /);
  assert.equal(saveIssue([], { online: false }).title, 'Server unavailable');
});

test('on an offline copy whose server answers again, a refused edit names its reason before the copy', () => {
  const copy = new Date().toISOString();
  assert.equal(saveIssue([{ error: 'Card not found.', blocked: true }], { online: true, copy }).title, 'Changes could not be saved');
  assert.match(saveIssue([{ error: 'Cannot reach the local server.' }], { online: false, copy }).title, /^Offline copy from /);
  assert.match(saveIssue([], { online: true, copy }).title, /^Offline copy from /);
});
