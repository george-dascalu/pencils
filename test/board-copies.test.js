// A copy of a board is a board of its own, and the first board keeps its ID and its content (F0.24-91).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createServer } from "../server/index.js";
import { Store } from "../server/store.js";
import { read, vault } from "./vault.js";

const B = "Projects/Garden/boards", sticky = (text) => ({ nodes: [{ id: `n-${text}`, type: "sticky", text, x: 0, y: 0, w: 50, h: 50 }] });
const setup = async (t) => {
  const one = await vault(t), project = await one.make("Garden"), plan = await one.board(project, "Plan"), { store, at } = one;
  const said = async (name) => JSON.parse(await read(at(`${B}/${name}.canvas`))).pencils?.id, placeOf = async (id, from = store) => (await from.snapshot(project.id)).boards.find((one) => one.id === id)?.on_disk;
  const copy = async (from, to) => { await fs.copyFile(at(`${B}/${from}.canvas`), at(`${B}/${to}.canvas`)); store.changed(at(`${B}/${to}.canvas`)); await store.snapshot(project.id); };
  return { ...one, project, plan, said, placeOf, copy, move: (from, to) => one.rename(`${B}/${from}.canvas`, `${B}/${to}.canvas`), draw: (id, text) => one.change({ kind: "board", project: project.id, id }, sticky(text)) };
};

test("another program gives a board a new name while a save writes the boards: the board keeps its ID", async (t) => {
  const { store, card, change, project, plan, said, placeOf, at } = await setup(t), dig = await card(project, "Dig");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  const { repathAll } = store;
  store.repathAll = async function (...values) { store.repathAll = repathAll; await fs.rename(at(`${B}/Plan.canvas`), at(`${B}/Roadmap.canvas`)); return repathAll.apply(this, values); };
  await change(dig, { title: "Plant" });
  store.changed();
  assert.deepEqual([await said("Roadmap"), await placeOf(plan.id)], [plan.id, `${B}/Roadmap.canvas`]);
});

test("a copy of a board and a copy of its project: the other projects still save", async (t) => {
  const { store, make, card, at, copy } = await setup(t), yard = await make("Yard");
  await copy("Plan", "Archive");
  await fs.cp(at("Projects/Garden"), at("Projects/Garden copy"), { recursive: true });
  store.changed();
  assert.equal((await card(yard, "Sweep")).title, "Sweep");
});

test("a copy keeps its own ID when a person gives it another name and makes the same copy again", async (t) => {
  const { root, store, plan, said, placeOf, copy, move, draw } = await setup(t);
  store.copyRest = 0;
  await copy("Plan", "Plan 1");
  await draw(plan.id, "first");
  const winter = await said("Plan 1");
  assert.notEqual(winter, plan.id);
  await move("Plan 1", "Winter");
  await copy("Plan", "Plan 1");
  const check = async (from) => assert.deepEqual([await placeOf(plan.id, from), await placeOf(winter, from)], [`${B}/Plan.canvas`, `${B}/Winter.canvas`]);
  await check(store);
  await draw(winter, "snow");
  const fresh = new Store(root);
  t.after(() => fresh.close());
  await check(fresh);
  assert.equal(await said("Winter"), winter);
  assert.equal(new Set(await Promise.all(["Plan", "Plan 1", "Winter"].map(said))).size, 3);
});

test("a canvas that Obsidian makes with an earlier name of a board is a new board", async (t) => {
  const { root, store, at, project, said, placeOf, copy, move, draw } = await setup(t), empty = async () => { await fs.writeFile(at(`${B}/Untitled.canvas`), "{}"); store.changed(at(`${B}/Untitled.canvas`)); };
  await empty();
  await store.snapshot(project.id);
  await draw("Untitled", "road");
  await copy("Untitled", "Untitled 1");
  assert.equal(await placeOf("Untitled"), `${B}/Untitled.canvas`, "the first save wrote its ID");
  await fs.rm(at(`${B}/Untitled 1.canvas`));
  await move("Untitled", "Road map");
  await empty();
  const fresh = new Store(root);
  t.after(() => fresh.close());
  for (const one of [store, fresh]) {
    assert.equal(await placeOf("Untitled", one), `${B}/Road map.canvas`);
    const { boards, warnings } = await one.snapshot(project.id);
    assert.deepEqual([boards.filter(({ on_disk: file }) => /Untitled|Road/.test(file)).length, new Set(boards.map(({ id }) => id)).size, warnings], [2, boards.length, []]);
  }
  assert.equal(await said("Road map"), "Untitled");
});

test("a person draws on a board and on its copy: after a start each board has its own content, and the copy then gets its own ID", async (t) => {
  const { root, store, project, card, change, plan, at, said, placeOf, copy, move, draw } = await setup(t), dig = await card(project, "Dig");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  await move("Plan", "Roadmap");
  await copy("Roadmap", "Archive");
  await draw(plan.id, "first");
  await draw("Archive", "second");
  assert.equal(await said("Archive"), plan.id, "Archive can be the new name of the board on another device");
  const fresh = new Store(root), places = async (one) => [await placeOf(plan.id, one), await placeOf("Archive", one)];
  t.after(() => fresh.close());
  for (const one of [store, fresh]) assert.deepEqual(await places(one), [`${B}/Roadmap.canvas`, `${B}/Archive.canvas`]);
  store.copyRest = 0;
  await draw("Archive", "third");
  assert.deepEqual([await said("Roadmap"), await said("Archive")], [plan.id, "Archive"]);
  await fs.rm(at(`${B}/Roadmap.canvas`)); // a later deletion gives its ID to nobody
  store.changed(at(`${B}/Roadmap.canvas`));
  assert.deepEqual(await places(store), [undefined, `${B}/Archive.canvas`]);
  assert.ok(!(await read(at(`${B}/Archive.canvas`))).includes('"copy"'));
});

test("after a start, a copy with any name is the file that got the new name of a card last", async (t) => {
  const { root, project, card, change, plan, placeOf, move, copy } = await setup(t), dig = await card(project, "Dig");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  await move("Plan", "Roadmap");
  await copy("Roadmap", "Archive");
  await change(dig, { title: "Plant" });
  const fresh = new Store(root);
  t.after(() => fresh.close());
  assert.equal(await placeOf(plan.id, fresh), `${B}/Roadmap.canvas`);
});

test("a person deletes a fresh copy, and then also the first board: both come back from Trash", async (t) => {
  const { store, project, plan, placeOf, copy, draw } = await setup(t), remove = async (id) => store.mutate(async () => store.removeRecord(project.id, "boards", id, (await store.read(store.file(project.id, "boards", id))).revision));
  await copy("Plan", "Archive");
  await remove("Archive");
  await draw(plan.id, "first");
  await remove(plan.id);
  for (const { key } of await store.trash()) await store.mutate(() => store.restoreTrash(key));
  assert.deepEqual([await placeOf(plan.id), await placeOf("Archive")], [`${B}/Plan.canvas`, `${B}/Archive.canvas`]);
});

test("a damaged copy does not stop the saves", async (t) => {
  const { store, make, at, copy } = await setup(t), file = at(`${B}/Archive.canvas`);
  store.copyRest = 0;
  await copy("Plan", "Archive");
  await fs.writeFile(file, JSON.stringify({ ...JSON.parse(await read(file)), nodes: "none" }));
  store.changed(file);
  assert.equal((await make("Yard")).title, "Yard");
});

test("the way back to the IDs works with a canvas that has the name of another board's ID", async (t) => {
  const { store, at, project, move, draw, names } = await setup(t), empty = async () => { await fs.writeFile(at(`${B}/Untitled.canvas`), "{}"); store.changed(at(`${B}/Untitled.canvas`)); await store.snapshot(project.id); };
  await empty();
  await draw("Untitled", "road");
  await move("Untitled", "Road map");
  await empty();
  await store.giveNames({ back: true });
  const { boards } = await store.snapshot(project.id);
  assert.deepEqual(boards.find(({ id }) => id === "Untitled").nodes.map(({ id }) => id), ["n-road"]);
  assert.equal((await names("Projects", project.id, "boards")).length, 4);
});

test("a person deletes a board directly after its copy: it comes back from Trash", async (t) => {
  const { store, project, plan, said, placeOf, copy, draw } = await setup(t);
  await copy("Plan", "Archive");
  const { revision } = await draw(plan.id, "only-here");
  await store.mutate(() => store.removeRecord(project.id, "boards", plan.id, revision));
  assert.deepEqual([await placeOf(plan.id), await said("Archive")], [undefined, "Archive"]);
  await store.mutate(async () => store.restoreTrash((await store.trash()).find(({ id }) => id === plan.id).key));
  assert.deepEqual([await placeOf(plan.id), await placeOf("Archive")], [`${B}/Plan.canvas`, `${B}/Archive.canvas`]);
});

test("after a start, the copy of a board with a name from a person is the file with the longer name", async (t) => {
  const { root, at, plan, placeOf, move, copy } = await setup(t);
  await move("Plan", "Roadmap");
  await copy("Roadmap", "Roadmap 1");
  await fs.copyFile(at(`${B}/Roadmap.canvas`), at(`${B}/new`)); // a new path in a board makes a new file
  await fs.rename(at(`${B}/new`), at(`${B}/Roadmap.canvas`));
  const fresh = new Store(root);
  t.after(() => fresh.close());
  assert.equal(await placeOf(plan.id, fresh), `${B}/Roadmap.canvas`);
});

test("a request that comes while the server reads the names waits for them", async (t) => {
  const { store, project, document, rename } = await setup(t), brief = await document(project, "Brief"), server = createServer(store), { folders } = store;
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => server.close(done)));
  const ask = async () => (await fetch(`http://127.0.0.1:${server.address().port}/api/projects/${project.id}/documents/${brief.id}`)).status;
  assert.equal(await ask(), 200);
  store.folders = async function () { const found = await folders.call(this); await new Promise((done) => setTimeout(done, 200)); return found; };
  await rename("Projects/Garden/documents/Brief.md", "Projects/Garden/documents/The brief.md");
  const first = ask();
  await new Promise((done) => setTimeout(done, 80));
  assert.deepEqual([await ask(), await first], [200, 200]);
});
