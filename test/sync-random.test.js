// Two writers on one record, in random order, through the real save queue and an editor that keeps
// its own copy of the values (as the card and document editors do). Whatever the order of edits,
// answers, failed requests and review choices:
// - the file never loses a value of the other writer that this page did not show (LOSS);
// - the page is never asked about a value that only it changed, or that it did not type (FALSE), or about nothing (EMPTY);
// - when all is saved, the file has what the editor shows, where the other writer changed nothing (OWN),
//   and the page holds the file's record (PAGE).
// `SEQUENCES=200000 node --test test/sync-random.test.js` runs more; a fault names its seed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveQueue, editorShown } from '../public/sync.js';

const url = '/api/projects/p/tasks/c', leaves = ['title', 'body', 'fields.a', 'fields.b'], copy = structuredClone;
const get = (record, leaf) => leaf.split('.').reduce((value, key) => value?.[key], record);
const put = (record, leaf, value) => { const [key, part] = leaf.split('.'); record[key] = part ? { ...record[key], [part]: value } : value; };
const turn = () => new Promise((resolve) => setImmediate(resolve));
const storage = () => Object.defineProperties({}, { getItem: { value(key) { return this[key] ?? null; } }, setItem: { value(key, value) { this[key] = String(value); } }, removeItem: { value(key) { delete this[key]; } } });

export async function sequence(seed) {
  let state = (seed * 2654435761) >>> 0 || 1, serial = 0;
  const random = (n) => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state % n; };
  globalThis.localStorage = storage();
  const log = [], faults = [], waiting = [], author = Object.fromEntries(leaves.map((leaf) => [leaf, 'start']));
  let server = { id: 'c', title: 't0', body: 'b0', fields: { a: 'a0', b: 'b0' }, comments: [], revision: 'r0' };
  // `page` is the record that the page holds; `form` is what the open editor shows.
  let page = copy(server), form = copy(server), shown, known = null;
  const seen = Object.fromEntries(leaves.map((leaf) => [leaf, new Set([get(server, leaf)])])), mine = new Set(), theirs = new Set();
  const typed = Object.fromEntries(leaves.map((leaf) => [leaf, new Set()]));
  const has = (record, id) => record.comments.some((comment) => comment.id === id);
  const queue = new SaveQueue({
    changed() { shown?.watch(); },
    saved(_url, record) { page = record; },
    api: (_url, request) => new Promise((resolve, reject) => waiting.push({ request: request && copy(request), resolve, reject })),
  });
  shown = editorShown(queue, url);
  const others = random(4) !== 0, sameLeaf = random(4) !== 0;

  function accept(body) {
    for (const leaf of leaves) {
      const before = get(server, leaf), after = get(body, leaf);
      if (before === after) continue;
      if (author[leaf] === 'other' && !seen[leaf].has(before)) faults.push(`LOSS ${leaf}: ${before} -> ${after}`);
      author[leaf] = 'page';
    }
    for (const id of theirs) if (has(server, id) && !has(body, id)) faults.push(`LOSS comment ${id}`);
    server = { ...copy(body), revision: `r${++serial}` };
  }
  function answer(call, offline) {
    if (offline) { log.push('offline'); return call.reject(Error('Offline')); }
    if (!call.request) { log.push('GET'); return call.resolve(copy(server)); }
    if (call.request.body.revision !== server.revision) { log.push('409'); return call.reject(Object.assign(Error('Conflict'), { status: 409 })); }
    accept(call.request.body);
    log.push(`PATCH ${JSON.stringify(server)}`);
    call.resolve(copy(server));
  }
  function save(key) {
    const changes = { [key]: copy(form[key]) };
    void queue.enqueue(url, copy(page), changes, { shown: shown.old(changes) });
  }
  function check() {
    const conflict = queue.entries.get(url)?.conflict;
    // A review that waits gets a new list when the page edits again.
    if (!conflict || conflict.conflicts === known) return;
    known = conflict.conflicts;
    if (!conflict.conflicts.length) faults.push('EMPTY review');
    for (const { path, ...values } of conflict.conflicts)
      if (!leaves.includes(path) || author[path] !== 'other' || !typed[path].has(values.local)) faults.push(`FALSE ${path} ${JSON.stringify(values)}`);
  }
  function review(entry) {
    const choice = ['local', 'remote', 'discard'][random(3)];
    log.push(`${choice} ${JSON.stringify(entry.conflict.conflicts)}`);
    if (choice === 'discard') {
      // Recovery draws the editor again from the record that the page holds.
      queue.discard(url);
      form = copy(page);
      for (const leaf of leaves) seen[leaf].add(get(form, leaf));
      for (const id of mine) if (!has(page, id)) mine.delete(id);
      shown = editorShown(queue, url);
      return;
    }
    // The review shows the other writer's value: with "Use my edits" the page replaces it knowingly.
    if (choice === 'local') for (const { path } of entry.conflict.conflicts) for (const leaf of leaves) if (leaf === path || leaf.startsWith(`${path}.`)) seen[leaf].add(get(entry.conflict.remote, leaf));
    void queue.resolve(url, choice);
  }

  for (let step = 0; step < 14; step++) {
    const kind = random(13), leaf = leaves[random(leaves.length)];
    if (kind < 5) {
      const values = [...seen[leaf]], value = random(4) === 0 ? values[random(values.length)] : `p${++serial}`;
      if (get(form, leaf) !== value) { put(form, leaf, value); seen[leaf].add(value); typed[leaf].add(value); log.push(`page ${leaf}=${value}`); save(leaf.split('.')[0]); }
    } else if (kind === 5) {
      const id = `p${++serial}`; mine.add(id); form.comments = [...form.comments, { id, text: id }]; log.push(`page comment ${id}`); save('comments');
    } else if (kind < 8 && others) {
      server = copy(server);
      if (kind === 6) { const id = `o${++serial}`; theirs.add(id); server.comments.push({ id, text: id }); log.push(`other comment ${id}`); }
      else { const target = sameLeaf ? leaf : 'fields.b', value = `o${++serial}`; put(server, target, value); author[target] = 'other'; log.push(`other ${target}=${value}`); }
      server.revision = `r${++serial}`;
    } else if (kind < 11) { if (waiting.length) answer(waiting.shift(), random(6) === 0); }
    else if (kind === 11) { log.push('retry'); queue.retry(); }
    else { const entry = queue.entries.get(url); if (entry?.conflict) review(entry); }
    await turn();
    check();
  }
  for (let step = 0; step < 40 && queue.entries.size && !queue.entries.get(url).conflict; step++) {
    if (waiting.length) answer(waiting.shift(), false); else queue.retry();
    await turn();
    check();
  }
  const entry = queue.entries.get(url);
  if (entry && !entry.conflict) faults.push('NOT SETTLED');
  if (!entry) {
    for (const leaf of leaves) {
      if (author[leaf] === 'other') continue;
      if (get(page, leaf) !== get(server, leaf)) faults.push(`PAGE ${leaf}: ${get(page, leaf)}, file ${get(server, leaf)}`);
      if (get(form, leaf) !== get(server, leaf)) faults.push(`OWN ${leaf}: ${get(form, leaf)}, file ${get(server, leaf)}`);
    }
    for (const id of mine) if (!has(server, id)) faults.push(`OWN comment ${id}`);
    for (const id of theirs) if (!has(server, id)) faults.push(`LOSS comment ${id}`);
  }
  return { faults, log };
}

test('random sequences of two writers lose nothing without a review, and ask only about values that both changed', async (t) => {
  const previous = { window: globalThis.window, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage };
  globalThis.window = { addEventListener() {} };
  globalThis.sessionStorage = storage();
  t.mock.method(globalThis, 'setInterval', () => 0);
  t.after(() => { for (const [name, value] of Object.entries(previous)) if (value === undefined) delete globalThis[name]; else globalThis[name] = value; });
  const kinds = {};
  let shortest = null;
  for (let seed = 1; seed <= Number(process.env.SEQUENCES || 4000); seed++) {
    const { faults, log } = await sequence(seed);
    for (const kind of new Set(faults.map((fault) => fault.split(' ')[0]))) kinds[kind] = (kinds[kind] || 0) + 1;
    if (faults.length && (!shortest || log.length < shortest.log.length)) shortest = { seed, faults, log };
  }
  assert.deepEqual(kinds, {}, shortest && `seed ${shortest.seed}: ${shortest.faults.join('; ')}\n${shortest.log.join('\n')}`);
});
