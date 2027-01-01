// Two or three devices work with and without a connection, and the home device gives the files their names. No written
// word goes, each device has the same files at the end, and each file has its title as the name.
// SEED=7 repeats one run and shows its steps. SECONDS=40 looks for more.
import { test } from "node:test";
import assert from "node:assert/strict";
import diff from "fast-diff";
import YAML from "yaml";
import { readableName } from "../../server/names.js";
import * as one from "../dist/test-host.mjs";
import * as two from "../dist/test-host.mjs?two";
import * as three from "../dist/test-host.mjs?three"; // each copy of the code knows one vault

const KINDS = [one, two, three], P = "Pencils/Projects/Garden", stamp = "created: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\n";
const note = (id, title, number) => `---\nid: ${id}\nkind: task\nproject: p-garden01\ntitle: ${title}\ntype: task\nstatus: todo\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags: []\n${stamp}aliases:\n  - GARD-${number}\n  - ${title}\nnumber: ${number}\nkey: GARD-${number}\nsaved_as: ${title}\n---\nFirst line.\n\nLast line.\n`;
const garden = () => one.memoryVault({
  "Pencils/Organisations/Ours.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\nsaved_as: Ours\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\nsaved_as: Garden\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 3\ntasks:\n  t-one00001: 1\n  t-two00001: 2\n---\nTask number registry. Keep this file with the project when moving or backing up the vault.\n",
  [`${P}/tasks/Dig.md`]: note("t-one00001", "Dig", 1), [`${P}/tasks/Plant.md`]: note("t-two00001", "Plant", 2),
  [`${P}/documents/Brief.md`]: `---\nid: d-brief0001\nkind: document\nproject: p-garden01\ntitle: Brief\n${stamp}saved_as: Brief\n---\nFirst line.\n\nLast line.\n`,
  [`${P}/boards/Plan.canvas`]: JSON.stringify({ nodes: [{ id: "n-card", type: "file", file: `${P}/tasks/Dig.md`, x: 0, y: 0, width: 200, height: 80 }], edges: [], pencils: { id: "b-plan0001", kind: "board", project: "p-garden01", title: "Plan", saved_as: "Plan", created: "2026-12-01T10:00:00.000Z", updated: "2026-12-01T10:00:00.000Z" } }, null, 2),
});
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const visible = (memory) => [...memory.files.keys()].filter((path) => !/(^|\/)\./.test(path)).sort();
// As the text merge of Sync (merge.test.js).
function merged(old, mine, theirs) {
  const edits = [mine, theirs].flatMap((text) => {
    let place = 0;
    const found = [];
    for (const [kind, part] of diff(old, text)) {
      if (kind === diff.INSERT) found.push({ place, add: part, drop: 0 });
      else { if (kind === diff.DELETE) found.push({ place, add: "", drop: part.length }); place += part.length; }
    }
    return found;
  }).sort((a, b) => a.place - b.place);
  let text = "", done = 0;
  for (const { place, add, drop } of edits) { if (place > done) { text += old.slice(done, place); done = place; } text += add; done = Math.max(done, place + drop); }
  return text + old.slice(done);
}

async function run(seed, log = null) {
  let state = (seed * 2654435761) >>> 0, count = 0;
  const pick = (n) => { state = (state * 1664525 + 1013904223) >>> 0; return Math.floor((state / 4294967296) * n); };
  const base = garden(), cloud = new Map(visible(base).map((path) => [path, read(base, path)])), words = new Set(), history = [];
  const open = (device) => { const { memory, kind, at } = device; device.store = kind.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: at === 0, device: `dev${at}`, person: `Device ${at}` }); device.index = kind.indexFile(device.store, memory.adapter, ".obsidian/plugins/pencils/index.json"); return device.index.load(); };
  const devices = KINDS.slice(0, 2 + pick(2)).map((kind, at) => ({ kind, at, memory: base.copy(), seen: new Map(cloud) }));
  const ask = async ({ kind, store }, method, url, body) => { const { status, body: text } = await kind.dispatch(store, { method, url: `/api/projects${url}`, body: body && JSON.stringify(body) }); return { status, data: JSON.parse(text) }; };
  for (const device of devices) { await open(device); await ask(device, "GET", "/p-garden01"); } // the first start reads all notes
  const sync = async (device) => { // sends what changed here and takes what changed there: a changed file wins over a deleted one
    const { at, memory, store, seen } = device, news = [];
    for (const path of new Set([...visible(memory), ...cloud.keys(), ...seen.keys()])) {
      const mine = read(memory, path), theirs = cloud.get(path), before = seen.get(path);
      const now = mine === theirs || theirs === before ? mine : mine === before ? theirs : mine === undefined || theirs === undefined ? mine ?? theirs : path.endsWith(".canvas") || before === undefined ? theirs : merged(before, theirs, mine);
      if (before === undefined && mine !== undefined && mine !== now) history.push(mine); // two new files at one path: the history of Sync has the other one
      if (now === undefined) { cloud.delete(path); seen.delete(path); memory.files.delete(path); } else { cloud.set(path, now); seen.set(path, now); if (mine !== now) memory.put(path, now); }
      if (mine !== now) news.push(path);
    }
    show(`${at} sync: ${news.join(", ") || "no news"}`);
    for (const path of news) { store.changed(`/${path}`); if (path.endsWith(".canvas") && read(memory, path)) await store.returned(`/${path}`).catch((error) => show(`${at} ${path}: ${error.message}`)); } // as native.js: the next start does it
    await ask(device, "GET", "/p-garden01"); // the tabs ask again
  };
  // WORD=w3 also shows which files have this word.
  const show = (line) => { log?.(line); if (log && process.env.WORD) log(`   ${[...devices.map(({ memory }) => [...memory.files.keys()].filter((path) => read(memory, path).includes(process.env.WORD)).map((path) => path.replace("Pencils/", ""))), [...cloud].filter(([, text]) => text.includes(process.env.WORD)).map(([path]) => path)].map((list) => list.join(", ")).join(" | ")}`); };
  const TITLES = ["Dig", "Dig", "Plant", "Sow", "Water the beds", "A/B: test", "dig", "Brief"];
  const act = async (device) => {
    const word = `w${++count}`, done = (answer, what) => { show(`${device.at} ${what} ${word}: ${answer.status} ${answer.status === 200 ? "" : JSON.stringify(answer.data.error)}`); if (answer.status < 300) return true; assert.ok(answer.status < 500, JSON.stringify(answer.data)); };
    const { status, data } = await ask(device, "GET", "/p-garden01");
    if (status !== 200) return show(`${device.at} no project: ${data.error}`);
    const cards = data.tasks, card = cards[pick(cards.length)], patch = (url, input) => ask(device, "PATCH", `/p-garden01${url}`, input), what = pick(9);
    if (what === 0) { if (done(await ask(device, "POST", "/p-garden01/tasks", { title: TITLES[pick(8)], body: `${word}\n` }), "new card")) words.add(word); }
    else if (what === 1) { const { revision } = (await ask(device, "GET", "")).data.projects[0]; done(await patch("", { title: ["Garden", "Beds", "Yard"][pick(3)], revision }), "project"); }
    else if (what === 2 && data.boards[0]) { const [{ id, revision }] = data.boards; if (done(await patch(`/boards/${id}`, { revision, operationId: word, changes: [{ kind: "nodes", id: `n-${word}`, before: null, after: { id: `n-${word}`, type: "sticky", text: word, x: 0, y: 0, w: 50, h: 50 } }] }), "draw")) words.add(word); }
    else if (what === 3 && data.boards[0]) { const [{ id, revision }] = data.boards; done(await patch(`/boards/${id}`, { revision, title: ["Plan", "Sketch"][pick(2)] }), "board title"); }
    else if (what === 4 && data.documents[0]) { const [{ id, revision, body }] = data.documents, title = pick(2) ? { title: ["Brief", "The brief"][pick(2)] } : {}; if (done(await patch(`/documents/${id}`, { revision, ...title, body: body.replace("\n\n", `\n\n${word}\n\n`) }), `document ${title.title ?? ""}`)) words.add(word); }
    else if (card && what < 7) done(await patch(`/tasks/${card.id}`, { title: TITLES[pick(8)], revision: card.revision }), `card title ${card.id}`);
    else if (card) { if (done(await patch(`/tasks/${card.id}`, pick(2) ? { body: card.body.replace("\n\n", `\n\n${word}\n\n`) + (card.body.includes("\n\n") ? "" : `${word}\n`), revision: card.revision } : { comments: [...(card.comments || []), { id: `c-${word}`, author: "Ada", text: word, created: "2026-12-30T10:00:00.000Z" }], revision: card.revision }), `card ${card.id}`)) words.add(word); }
  };
  const again = async (device) => { await open(device); await device.store.settleAll(); if (device.at === 0) await device.store.tidy(true); };
  for (let step = 10 + pick(25); step; step--) {
    const device = devices[pick(devices.length)], what = pick(12);
    if (what < 7) await act(device);
    else if (what < 10) { await sync(device); if (device.at === 0 && pick(3)) await device.store.tidy(); }
    else if (what === 10) { show(`${device.at} restart`); await again(device); }
    else { // the app stops in the middle of its work
      const memory = device.memory.copy({ stop: 1 + pick(60) });
      device.memory = memory;
      await open(device).catch(() => {});
      const before = new Set(words);
      await act(device).catch(() => {});
      if (device.at === 0) await device.store.tidy().catch(() => {});
      for (const word of words) if (!before.has(word)) show(`${word} had an answer`);
      show(`${device.at} stopped after ${memory.writes()} writes`);
      await device.store.queue;
      await new Promise((done) => setTimeout(done, 3)); // the stopped app still asks for files, and the next one has the same module
      device.memory = memory.copy();
      await again(device);
    }
    await device.index.save(); // as native.js: it has the last correct version of a note that Sync damaged
  }
  const same = () => devices.every(({ memory }) => JSON.stringify(visible(memory).map((path) => [path, read(memory, path)])) === JSON.stringify([...cloud].sort(([a], [b]) => (a < b ? -1 : 1))));
  let turns = 0;
  do { show(`turn ${turns}`); for (const device of devices) { await sync(device); await device.store.settleAll(); } await devices[0].store.tidy(true); } while ((turns++ < 2 || !same()) && turns < 15);
  if (log) for (const [path, text] of cloud) log(`${path}\n${text.slice(0, 1500)}`);
  assert.ok(same(), "the devices do not have the same files");
  // A merge of Sync can make a property that nobody can read. Pencils takes it out, and the text stays in .pencils/old.
  const home = devices[0].memory, damaged = [...home.files.keys()].filter((path) => path.includes("/.pencils/old/")).map((path) => read(home, path)).filter((text) => { try { YAML.parse(text.split("\n---\n")[0].slice(4)); } catch { return true; } });
  const all = [...cloud.values(), ...history, ...damaged].join("\n"), lost = [...words].filter((word) => !new RegExp(`\\b${word}\\b`).test(all));
  assert.deepEqual(lost, [], "lost words");
  for (const device of devices) {
    const { status, data } = await ask(device, "GET", "/p-garden01");
    assert.deepEqual([status, data.error, data.warnings], [200, undefined, []], `device ${device.at}`);
    for (const one of [...data.tasks, ...data.documents, ...data.boards, data.project]) {
      const name = (one.place ?? one.file).split("/").pop().replace(/\.(md|canvas)$/, ""), want = readableName(one.title);
      assert.ok(name.toLowerCase().startsWith(want.toLowerCase()) && /^( \d+)?$/.test(name.slice(want.length)), `"${name}" has the title "${one.title}"`);
    }
  }
}
test("devices with and without a connection, and names that change: no word goes", async (t) => {
  if (process.env.SEED) return run(Number(process.env.SEED), (line) => console.log(line));
  const end = Date.now() + (Number(process.env.SECONDS) || 0) * 1000;
  let seed = Number(process.env.FROM) || 1, first = seed;
  for (; seed < first + 40 || Date.now() < end; seed++) await run(seed).catch((error) => { throw new Error(`SEED=${seed}: ${error.message}`, { cause: error }); });
  t.diagnostic(`${seed - first} runs`);
});
