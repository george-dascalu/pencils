import test from 'node:test';
import assert from 'node:assert/strict';
import { copyBanner, copyLabel, here, saveIssue, saveState } from '../public/save-state.js';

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

test('a warning names what is not saved, so a person finds the card whose time differs from its note', () => {
  const lunch = { local: { title: 'Lunch' } }, dinner = { local: { title: 'Dinner' } };
  assert.match(saveIssue([{ ...lunch, conflict: {} }]).cause, /^“Lunch”: This browser and another editor changed/);
  assert.match(saveIssue([{ error: 'The dates are wrong.', blocked: true, ...lunch }]).cause, /^“Lunch”: The dates are wrong\. Changes are kept/);
  // The names of the saves with this problem only.
  assert.match(saveIssue([{ ...dinner, running: true }, { ...lunch, conflict: {} }, { ...dinner, conflict: {} }]).cause, /^“Lunch” and 1 more: /);
  assert.match(saveIssue([{ conflict: {}, packedBoard: true }]).cause, /^This browser and another editor changed/);
  // A refusal has its own reason, so the text names only the card of this reason. A stored board has no title.
  assert.match(saveIssue([{ error: 'The dates are wrong.', ...lunch }, { error: 'The name is empty.', ...dinner }]).cause, /^“Lunch”: The dates are wrong\./);
  assert.match(saveIssue([{ error: 'The board is full.', packedBoard: true }, { error: 'The dates are wrong.', ...lunch }]).cause, /^The board is full\./);
});

test('save labels explain where edits remain and what conflict action is needed', () => {
  assert.equal(saveState([], { storageError: true }), 'Browser draft storage unavailable — keep this tab open');
  assert.equal(saveState([{ conflict: {} }]), 'Edits need review — open Recovery & backups');
});

test('in Obsidian the texts say device, because there is no browser (F0.25-23)', () => {
  const all = () => [{ storageError: true }, { online: false }, {}].flatMap(options => [[{ error: 'Disk full' }], [{ conflict: {} }]].flatMap(entries => [saveState(entries, options), ...Object.values(saveIssue(entries, options))])).filter(text => typeof text === 'string').map(here);
  assert.ok(all().some(text => /in this browser/.test(text)), 'the app keeps its words');
  globalThis.pencilsHost = {};
  try {
    for (const text of all()) assert.doesNotMatch(text, /browser/i);
    assert.equal(here(saveState([{ error: 'Disk full' }])), 'Pending — changes kept on this device: Disk full');
    assert.equal(here('Browser draft could not be stored'), 'Draft could not be stored');
    assert.equal(here('You can keep this edit as a browser draft.'), 'You can keep this edit as a draft.');
    assert.equal(here('"Browser support" has more than 500 frames.'), '"Browser support" has more than 500 frames.');
    assert.equal(here('This browser and another editor changed it.'), 'This device and another editor changed it.');
  } finally { delete globalThis.pencilsHost; }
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

test('on an offline copy whose server answers again, the page says so, and what to do when something holds the copy back', () => {
  const copy = new Date().toISOString(), held = saveIssue([], { online: true, copy, held: true }), loading = saveIssue([], { online: true, copy }), away = saveIssue([], { online: false, copy });
  assert.match(held.cause, /answers again/);
  assert.match(held.action, /^Finish or close what is open here/);
  assert.match(held.action, /sign in/);
  // Nothing is open: the page still loads, or the server fails for a part.
  assert.match(loading.cause, /answers again/);
  assert.doesNotMatch(loading.action, /Finish or close/);
  assert.match(loading.action, /reload the page/);
  assert.match(away.cause, /could not be reached/);
  assert.match(copyBanner(copy, true, true), /^Offline copy from .*\. The server answers again\. Finish or close what is open here/);
  assert.match(copyBanner(copy, true, false), /^Offline copy from .*\. The server answers again\. The page loads the current data\.$/);
  assert.match(copyBanner(copy, false, true), /^Offline copy from .*\. Reconnect to save changes\.$/);
});
test('a save that waits for a sign-in says that the session ended, and how the sign-in page comes', () => {
  const issue = saveIssue([{ error: 'Please sign in to continue.', blocked: true, signIn: true }], { online: true });
  assert.equal(issue.title, 'Changes could not be saved');
  assert.match(issue.cause, /session ended/);
  assert.match(issue.action, /sign-in page/);
  assert.match(issue.action, /reload/i);
  assert.doesNotMatch(issue.action, /Correct the issue/);
});
test('a page whose session ended and that waits for open text says so', () => {
  const issue = saveIssue([], { online: true, ended: true });
  assert.equal(issue.title, 'Your session ended');
  assert.match(issue.action, /^Finish or close what is open here/);
  assert.match(issue.action, /reload the page/);
  // An edit that waits for the sign-in has the same advice under its own title.
  assert.equal(saveIssue([{ error: 'Please sign in to continue.', blocked: true, signIn: true }], { online: true, ended: true }).title, 'Changes could not be saved');
  assert.equal(saveIssue([], { online: true }), null);
});
