// Two or three devices work with and without a connection, and the home device gives the files their names. No written
// word goes, each device has the same files at the end, and each file has the name that Pencils gives it. In each second run
// the cards have only their title as the name at the start, as before F0.25-23.
// SEED=7 repeats one run and shows its steps. SECONDS=40 looks for more.
import { test } from "node:test";
import assert from "node:assert/strict";
import YAML from "yaml";
import { readableName, wantedName } from "../../server/names.js";
import * as one from "../dist/test-host.mjs";
import * as two from "../dist/test-host.mjs?two";
import * as three from "../dist/test-host.mjs?three"; // each copy of the code knows one vault
import { garden, merged, read, visible } from "./world.js";

const KINDS = [one, two, three];

async function run(seed, log = null) {
  let state = (seed * 2654435761) >>> 0, count = 0;
  let home = 0, homes = 0;
  const pick = (n) => { state = (state * 1664525 + 1013904223) >>> 0; return Math.floor((state / 4294967296) * n); };
  const base = garden(), before = seed % 2 === 0;
  if (before) for (const path of visible(base)) { const text = read(base, path).replaceAll(/(?<=\/tasks\/|^saved_as: )GARD-\d+ /gm, ""); base.files.delete(path); base.put(path.replace(/GARD-\d+ /, ""), text); }
  const deleted = new Set(), cloud = new Map(visible(base).map((path) => [path, read(base, path)])), words = new Set(), history = [];
  const open = (device) => { const { memory, kind, at } = device; device.store = kind.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: at === home, device: `dev${at}`, person: `Device ${at}` }); device.index = kind.indexFile(device.store, memory.adapter, ".obsidian/plugins/pencils/index.json"); return device.index.load(); };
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
    for (const path of news) { store.changed(`/${path}`); if (!path.endsWith(".canvas") || read(memory, path)) await store.outside(`/${path}`); } // as native.js: the next start does it
    await ask(device, "GET", "/p-garden01"); // the tabs ask again
  };
  // WORD=i3 also shows which files have this word.
  const show = (line) => { log?.(line); if (log && process.env.WORD) log(`   ${[...devices.map(({ memory }) => [...memory.files.keys()].filter((path) => read(memory, path).includes(process.env.WORD)).map((path) => path.replace("Pencils/", ""))), [...cloud].filter(([, text]) => text.includes(process.env.WORD)).map(([path]) => path)].map((list) => list.join(", ")).join(" | ")}`); };
  const TITLES = ["Dig", "Dig", "Plant", "Sow", "Water the beds", "A/B: test", "dig", "Brief"];
  const act = async (device) => {
    // Its own first letter: Sync joins two texts by letters, and made "w613" of "w6" and "w13". No letter of an ID or a time.
    const word = `${"ghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSUVWXY"[count]}${++count}`, done = (answer, what) => { show(`${device.at} ${what} ${word}: ${answer.status} ${answer.status === 200 ? "" : JSON.stringify(answer.data.error)}`); if (answer.status < 300) return true; assert.ok(answer.status < 500, JSON.stringify(answer.data)); };
    const { status, data } = await ask(device, "GET", "/p-garden01");
    if (status !== 200) return show(`${device.at} no project: ${data.error}`);
    const cards = data.tasks, card = cards[pick(cards.length)], patch = (url, input) => ask(device, "PATCH", `/p-garden01${url}`, input), what = pick(10);
    if (what === 0) { if (done(await ask(device, "POST", "/p-garden01/tasks", { title: TITLES[pick(8)], body: `${word}\n` }), "new card")) words.add(word); }
    else if (what === 1) { const { revision } = (await ask(device, "GET", "")).data.projects[0]; done(await patch("", { title: ["Garden", "Beds", "Yard"][pick(3)], revision }), "project"); }
    else if (what === 2 && data.boards[0]) { const [{ id, revision }] = data.boards; if (done(await patch(`/boards/${id}`, { revision, operationId: word, changes: [{ kind: "nodes", id: `n-${word}`, before: null, after: { id: `n-${word}`, type: "sticky", text: word, x: 0, y: 0, w: 50, h: 50 } }] }), "draw")) words.add(word); }
    else if (what === 3 && data.boards[0]) { const [{ id, revision }] = data.boards; done(await patch(`/boards/${id}`, { revision, title: ["Plan", "Sketch"][pick(2)] }), "board title"); }
    else if (what === 4 && data.documents[0]) { const [{ id, revision, body }] = data.documents, title = pick(2) ? { title: ["Brief", "The brief"][pick(2)] } : {}; if (done(await patch(`/documents/${id}`, { revision, ...title, body: body.replace("\n\n", `\n\n${word}\n\n`) }), `document ${title.title ?? ""}`)) words.add(word); }
    else if (what === 9) { // the words of a deleted card stay in the trash of this device
      const one = [...cards.map((one) => ["tasks", one]), ...data.documents.map((one) => ["documents", one])][pick(cards.length + data.documents.length)];
      if (one) deleted.add(one[1].id);
      if (one) done(await ask(device, "DELETE", `/p-garden01/${one[0]}/${one[1].id}`, { revision: one[1].revision }), `delete ${one[1].id}`);
    }
    else if (card && what < 7) done(await patch(`/tasks/${card.id}`, { title: TITLES[pick(8)], revision: card.revision }), `card title ${card.id}`);
    else if (card) { if (done(await patch(`/tasks/${card.id}`, pick(2) ? { body: card.body.replace("\n\n", `\n\n${word}\n\n`) + (card.body.includes("\n\n") ? "" : `${word}\n`), revision: card.revision } : { comments: [...(card.comments || []), { id: `c-${word}`, author: "Ada", text: word, created: "2026-12-30T10:00:00.000Z" }], revision: card.revision }), `card ${card.id}`)) words.add(word); }
  };
  const again = async (device) => { await open(device); await device.store.settleAll(); if (device.at === home) await device.store.tidy(true); };
  for (let step = 10 + pick(25); step; step--) {
    const device = devices[pick(devices.length)], what = pick(13);
    if (what < 7) await act(device);
    else if (what < 10) { await sync(device); if (device.at === home && pick(3)) await device.store.tidy(); }
    else if (what === 10) { show(`${device.at} restart`); await again(device); }
    else if (what === 11 && device.at !== home) { // the person chooses another home device, after the first one ended its work. A third device can be away
      const old = devices[home];
      for (let n = 0; n < 2; n++) { for (const one of [device, old]) await sync(one); await old.store.tidy(true); }
      for (const one of [old, device]) await sync(one);
      home = device.at; homes++;
      show(`${home} is the home device`);
      for (const one of devices) one.store.home = one.at === home;
      await device.store.settleAll(); await device.store.tidy(true);
    }
    else { // the app stops in the middle of its work
      const memory = device.memory.copy({ stop: 1 + pick(60) });
      device.memory = memory;
      await open(device).catch(() => {});
      const before = new Set(words);
      await act(device).catch(() => {});
      if (device.at === home) await device.store.tidy().catch(() => {});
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
  do { show(`turn ${turns}`); for (const device of devices) { await sync(device); await device.store.settleAll(); } await devices[home].store.tidy(true); } while ((turns++ < 2 || !same()) && turns < 15);
  if (log) for (const [path, text] of cloud) log(`${path}\n${text.slice(0, 1500)}`);
  if (log) log(`${home} is the home device. Its log: ${read(devices[home].memory, "Pencils/.pencils/renames.jsonl")}`);
  assert.ok(same(), "the devices do not have the same files");
  // A merge of Sync can make a property that nobody can read. Pencils takes it out, and the text stays in .pencils/old.
  const damaged = devices.flatMap(({ memory }) => [...memory.files.keys()].filter((path) => path.includes("/.pencils/old/")).map((path) => read(memory, path))).filter((text) => { try { YAML.parse(text.split("\n---\n")[0].slice(4)); } catch { return true; } });
  const trash = devices.flatMap(({ memory }) => [...memory.files.keys()].filter((path) => path.includes("/.trash/")).map((path) => read(memory, path)));
  const all = [...cloud.values(), ...history, ...damaged, ...trash].join("\n"), lost = [...words].filter((word) => !all.includes(word));
  assert.deepEqual(lost, [], "lost words");
  for (const device of devices) {
    const { status, data } = await ask(device, "GET", "/p-garden01");
    if (homes && status === 409 && /are the same project/.test(data.error)) continue; // see `unknown`
    // A note that the home device deleted can come back after a wrong merge, or a new note was wrong before it came to this
    // device, or the app stopped directly after the new name of its project. Nobody knows its last correct version then, so the person decides.
    const unseen = (name) => !devices[home].store.cache.has(`/${[...cloud.keys()].find((path) => path.endsWith(`/${name}`))}`);
    const lost = (text) => { const name = /^(\w+\/.+?\.md): Invalid YAML/.exec(text)?.[1]; return name && (unseen(name) || deleted.has(/^id: (\S+)$/m.exec([...cloud].find(([path]) => path.endsWith(`/${name}`))?.[1])?.[1])); };
    // A new home device does not know a name that a file had only while two folders of the project were there. It changes neither file, and the message says so.
    const unknown = (text) => homes && /are the same (card|document|board)/.test(text);
    assert.deepEqual([status, data.error, data.warnings?.filter((text) => !lost(text) && !unknown(text))], [200, undefined, []], `device ${device.at}`);
    for (const one of [...data.tasks, ...data.documents, ...data.boards, data.project]) {
      const name = (one.on_disk ?? one.file).split("/").pop().replace(/\.(md|canvas)$/, ""), wants = [wantedName(one), ...(before && { "t-one00001": "dig", "t-two00001": "plant" }[one.id] === one.title.toLowerCase() ? [readableName(one.title)] : [])];
      assert.ok(wants.some((want) => name.toLowerCase().startsWith(want.toLowerCase()) && /^( \d+)?$/.test(name.slice(want.length))), `"${name}" has the title "${one.title}"`);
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

// A change of these files broke each of these runs one time.
for (const [seed, what] of [[300282, "a repair of a save in a folder with an old name"], [701422, "a card whose first version the home device never saw"], [500182, "a card that changed directly after it was made"]]) {
  test(`a run that lost a word before: ${what}`, () => run(seed));
}
