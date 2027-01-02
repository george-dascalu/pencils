// Some devices on vaults in memory, with a model of Obsidian Sync: it merges two versions of a note as text, the last
// writer of another file wins, and a changed file wins over a deleted one. A new name is a deleted file and a new one.
import assert from "node:assert/strict";
import diff from "fast-diff";
import * as one from "../dist/test-host.mjs";
import * as two from "../dist/test-host.mjs?two";
import * as three from "../dist/test-host.mjs?three"; // each copy of the code knows one vault

const KINDS = [one, two, three], stamp = "created: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\n";
export const P = "Pencils/Projects/Garden", CARD = "/p-garden01/tasks/t-one00001";
export const note = (id, title, number) => `---\nid: ${id}\nkind: task\nproject: p-garden01\ntitle: ${title}\ntype: task\nstatus: todo\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags: []\n${stamp}aliases:\n  - GARD-${number}\n  - ${title}\nnumber: ${number}\nkey: GARD-${number}\nsaved_as: GARD-${number} ${title}\n---\nFirst line.\n\nLast line.\n`;
export const project = (more = "") => `---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: "#587563"\nsaved_as: Garden\n${more}---\n`;
export const garden = (more = {}) => one.memoryVault({
  "Pencils/Organisations/Ours.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\nsaved_as: Ours\n---\n",
  [`${P}/project.md`]: project(),
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 3\ntasks:\n  t-one00001: 1\n  t-two00001: 2\n---\nTask number registry. Keep this file with the project when moving or backing up the vault.\n",
  [`${P}/tasks/GARD-1 Dig.md`]: note("t-one00001", "Dig", 1), [`${P}/tasks/GARD-2 Plant.md`]: note("t-two00001", "Plant", 2),
  [`${P}/documents/Brief.md`]: `---\nid: d-brief0001\nkind: document\nproject: p-garden01\ntitle: Brief\n${stamp}saved_as: Brief\n---\nFirst line.\n\nLast line.\n`,
  [`${P}/boards/Plan.canvas`]: JSON.stringify({ nodes: [{ id: "n-card", type: "file", file: `${P}/tasks/GARD-1 Dig.md`, x: 0, y: 0, width: 200, height: 80 }], edges: [], pencils: { id: "b-plan0001", kind: "board", project: "p-garden01", title: "Plan", saved_as: "Plan", created: "2026-12-01T10:00:00.000Z", updated: "2026-12-01T10:00:00.000Z" } }, null, 2),
  ...more,
});
export const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
export const visible = (memory) => [...memory.files.keys()].filter((path) => !/(^|\/)\./.test(path)).sort();
export function merged(old, mine, theirs) {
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

// The first device is the home device. `sync` takes one device to the cloud and back; `settle` lets all of them end their work.
export async function world(base = garden(), count = 2) {
  const cloud = new Map(visible(base).map((path) => [path, read(base, path)]));
  const devices = KINDS.slice(0, count).map((kind, at) => {
    const device = { kind, at, memory: base.copy(), seen: new Map(cloud), said: [] };
    device.open = async (home = at === 0, patience = 0) => {
      device.store = kind.makeStore({ adapter: device.memory.adapter, vault: device.memory.vault }, "Pencils", { home, device: `dev${at}`, person: `Device ${at}` });
      device.store.patience = patience;
      for (const name of ["joined", "board-copy"]) device.store.events.on(name, (one) => device.said.push(one));
      device.index = kind.indexFile(device.store, device.memory.adapter, ".obsidian/plugins/pencils/index.json");
      await device.index.load();
      await device.store.tidy(true);
      await device.index.save();
    };
    device.ask = async (method, url, body) => {
      const answer = await kind.dispatch(device.store, { method, url: `/api/projects${url}`, body: body && JSON.stringify(body) }), data = JSON.parse(answer.body);
      assert.ok(answer.status < 300, `device ${at}: ${method} ${url}: ${answer.body}`);
      return data;
    };
    device.change = async (url, input) => device.ask("PATCH", url, { ...input, revision: (/^\/[\w-]+$/.test(url) ? (await device.ask("GET", "")).projects.find(({ id }) => url === `/${id}`) : await device.ask("GET", url)).revision });
    device.remove = async (url) => device.ask("DELETE", url, { revision: (await device.ask("GET", url)).revision });
    device.draw = async (id, board = "b-plan0001") => device.ask("PATCH", `/p-garden01/boards/${board}`, { revision: (await device.ask("GET", `/p-garden01/boards/${board}`)).revision, operationId: `op-${id}`, changes: [{ kind: "nodes", id, before: null, after: { id, type: "sticky", text: id, x: 0, y: 0, w: 50, h: 50 } }] });
    device.names = (kind = "tasks") => visible(device.memory).filter((path) => path.includes(`/${kind}/`)).map((path) => path.split(`/${kind}/`)[1]);
    // A person or Sync changes a file of this device: put({ path: text, or undefined for a deleted file }).
    device.put = async (files) => {
      for (const [path, text] of Object.entries(files)) if (text === undefined) device.memory.files.delete(path); else device.memory.put(path, text);
      for (const path of Object.keys(files)) { device.store.changed(`/${path}`); if (!path.endsWith(".canvas") || files[path]) void device.store.outside(`/${path}`); } // as native.js, which looks at it beside a save that runs
    };
    device.sync = async ({ last = false } = {}) => { // last: this device is the last writer
      const { memory, seen } = device, news = {};
      for (const path of new Set([...visible(memory), ...cloud.keys(), ...seen.keys()])) {
        const mine = read(memory, path), theirs = cloud.get(path), before = seen.get(path);
        const now = mine === theirs || theirs === before ? mine : mine === before ? theirs : mine === undefined || theirs === undefined ? mine ?? theirs : path.endsWith(".canvas") || before === undefined ? (last ? mine : theirs) : merged(before, theirs, mine);
        if (now === undefined) { cloud.delete(path); seen.delete(path); } else { cloud.set(path, now); seen.set(path, now); }
        if (mine !== now) news[path] = now;
      }
      await device.put(news);
      await device.ask("GET", "");
    };
    return device;
  });
  for (const device of devices) { await device.open(); await device.ask("GET", ""); await device.index.save(); }
  return { devices, cloud, async settle(turns = 4) {
    for (let n = 0; n < turns; n++) { for (const device of devices) { await device.sync(); await device.store.settleAll(); await device.store.tidy(true); } }
    const all = await devices[0].ask("GET", "/p-garden01");
    for (const device of devices) { assert.deepEqual(visible(device.memory), visible(devices[0].memory)); assert.deepEqual((await device.ask("GET", "/p-garden01")).warnings, [], `device ${device.at}`); }
    return all;
  } };
}
