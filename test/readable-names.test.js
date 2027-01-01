// A new file gets its title as its name, and the name follows a new title (F0.24-77). names.test.js has the files that a person names.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { readableName } from "../server/names.js";

async function vault(t, { watch = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-readable-")), store = new Store(root);
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  const make = (title, organisation) => store.mutate(() => store.createProject({ title, ...(organisation && { organisation }) }));
  const card = (project, title, more) => store.mutate(() => store.createTask(project.id, { title, ...more }));
  const change = (one, input) => store.mutate(async () => {
    const { kind, id, project } = one, read = async (file) => (await store.read(file)).revision;
    if (kind === "project") return store.updateProject(id, { ...input, revision: await read(store.file(id, "project")) });
    if (kind === "organisation") return store.updateOrganisation(id, { ...input, revision: await read(store.organisationFile(id)) });
    const [folder, work] = { task: ["tasks", "updateTask"], document: ["documents", "updateDocument"], board: ["boards", "updateBoard"] }[kind];
    return store[work](project, id, { ...input, revision: await read(store.file(project, folder, id)) });
  });
  const at = (...parts) => path.join(root, ...parts), names = async (...parts) => (await fs.readdir(at(...parts))).sort();
  await store.init();
  if (watch) store.watch();
  return { root, store, make, card, change, at, names };
}
const read = (file) => fs.readFile(file, "utf8");
const filesOf = async (file) => JSON.parse(await read(file)).nodes.map(({ file }) => file).filter(Boolean);
const bytes = (text) => new TextEncoder().encode(text).length;

test("the name of a title has only what Obsidian, Windows and an iPhone permit", () => {
  for (const [title, name] of Object.entries({
    "Garden": "Garden",
    "  Garden   beds\tand\nshed ": "Garden beds and shed",
    "A/B test: what? \"Yes\" <no> | 50* \\ end": "A B test what Yes no 50 end",
    "Cards #1 [old] ^top": "Cards 1 old top",
    "Version 2.0.": "Version 2.0",
    "...hidden": "hidden",
    "Ends with dots . . .": "Ends with dots",
    "CON": "CON_", "nul.backup": "nul_.backup", "Com1": "Com1_", "Console": "Console",
    "t-shirt": "t shirt", "b-side plans": "b-side plans", "p-1a2b3c4d": "p 1a2b3c4d", "T-shirt": "T-shirt",
    "Cafe\u0301": "Caf\u00e9",
    "Family 👨‍👩‍👧 day 🌱": "Family 👨‍👩‍👧 day 🌱",
    "\u202eabc\u200b\ufeff": "abc",
    "???": "Untitled", "": "Untitled", ".": "Untitled",
  })) assert.equal(readableName(title), name, JSON.stringify(title));
});

test("a very long name ends at a whole letter, with place for a number", () => {
  for (const one of ["a", "é", "漢", "👨‍👩‍👧", "word "]) {
    const name = readableName(one.repeat(300));
    assert.ok(bytes(name) <= 120 && bytes(name) > 85, `${one}: ${bytes(name)}`);
    assert.equal(name.replaceAll(one, "").trim(), one === "word " ? "word" : "", one);
  }
});

test("each new file has its title as its name, and its ID in the file", async (t) => {
  const { store, make, at, names } = await vault(t);
  const organisation = await store.mutate(() => store.createOrganisation({ title: "Home" })), project = await make("Garden", organisation.id);
  const card = await store.mutate(() => store.createTask(project.id, { title: "Buy seeds", subtasks: [{ title: "Peas" }, { title: "Beans" }] }));
  const document = await store.mutate(() => store.createDocument(project.id, { title: "Brief" })), board = await store.mutate(() => store.createBoard(project.id, { title: "Beds" }));
  assert.deepEqual([await names("Projects"), await names("Organisations")], [["Garden"], ["Home.md", "Our organisation.md"]]);
  assert.deepEqual(await Promise.all(["tasks", "documents", "boards"].map((kind) => names("Projects/Garden", kind))), [["Beans.md", "Buy seeds.md", "Peas.md"], ["Brief.md"], ["Beds.canvas", "Project canvas.canvas"]]);
  assert.match(await read(at("Projects/Garden/tasks/Buy seeds.md")), new RegExp(`^id: ${card.id}$`, "m"));
  assert.deepEqual([card.file, card.place], [`Projects/${project.id}/tasks/${card.id}.md`, "Projects/Garden/tasks/Buy seeds.md"]);
  assert.deepEqual([project.place, document.place, board.place], ["Projects/Garden", "Projects/Garden/documents/Brief.md", "Projects/Garden/boards/Beds.canvas"]);
  for (const one of [store, new Store(at())]) assert.deepEqual((await one.snapshot(project.id)).warnings, []);
});

test("a second file with the same name gets a number, also with another case, another accent form or in another organisation", async (t) => {
  const { store, make, card, names } = await vault(t), other = await store.mutate(() => store.createOrganisation({ title: "Café" }));
  const one = await make("Garden"); await make("Garden", other.id); await make("garden"); await make("Garden?");
  assert.deepEqual(await names("Projects"), ["Garden", "Garden 2", "Garden 4", "garden 3"]);
  await store.mutate(() => store.createOrganisation({ title: "Cafe\u0301" }));
  assert.deepEqual(await names("Organisations"), ["Café 2.md", "Café.md", "Our organisation.md"]);
  await Promise.all([card(one, "Dig"), card(one, "dig"), card(one, "Dig")]);
  assert.deepEqual((await names("Projects/Garden/tasks")).map((name) => name.toLowerCase()).sort(), ["dig 2.md", "dig 3.md", "dig.md"]);
  assert.equal((await store.snapshot(one.id)).tasks.length, 3);
});

test("a file that is in the folder already is not written over", async (t) => {
  const { store, make, card, at, names } = await vault(t), project = await make("Garden");
  await fs.mkdir(at("Projects/Garden/tasks"), { recursive: true });
  await fs.writeFile(at("Projects/Garden/tasks/Dig.md"), "My own note.\n");
  await card(project, "Dig");
  assert.deepEqual(await names("Projects/Garden/tasks"), ["Dig 2.md", "Dig.md"]);
  assert.equal(await read(at("Projects/Garden/tasks/Dig.md")), "My own note.\n");
  assert.ok(store);
});

test("the name follows a new title: a project, an organisation, a card, a document and a board", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), organisation = await store.mutate(() => store.createOrganisation({ title: "Home" })), project = await make("Garden", organisation.id);
  const seeds = await card(project, "Buy seeds", { body: "See [[Brief]], [[brief#Plan|the plan]] and [[Briefing]]." }), brief = await store.mutate(() => store.createDocument(project.id, { title: "Brief", body: "For [[Buy seeds]].\n![[Projects/Garden/documents/Brief#Top]]" }));
  const { boards: [board] } = await store.snapshot(project.id);
  await change(board, { nodes: [{ id: "n-card", type: "task", task: seeds.id, x: 0, y: 0, w: 200, h: 100 }, { id: "n-doc", type: "file", file: brief.file, x: 300, y: 0, w: 200, h: 100 }, { id: "n-image", type: "image", src: "attachments/a-1.png", x: 0, y: 300, w: 200, h: 100 }] });
  const { revision } = (await store.snapshot(project.id)).boards[0];

  const renamed = await change(seeds, { title: "Order seeds" });
  assert.deepEqual([renamed.place, renamed.file], ["Projects/Garden/tasks/Order seeds.md", seeds.file]);
  await change(brief, { title: "The plan" });
  await change(organisation, { title: "House" });
  assert.equal((await change(project, { title: "Beds & paths" })).place, "Projects/Beds & paths");
  assert.deepEqual([await names("Projects"), await names("Organisations")], [["Beds & paths"], ["House.md", "Our organisation.md"]]);
  const P = "Projects/Beds & paths";
  assert.deepEqual([await names(P, "tasks"), await names(P, "documents")], [["Order seeds.md"], ["The plan.md"]]);
  assert.deepEqual(await filesOf(at(P, "boards/Project canvas.canvas")), [`${P}/tasks/Order seeds.md`, `${P}/documents/The plan.md`, `${P}/attachments/a-1.png`], "Obsidian's own Canvas opens them");
  for (const one of [store, new Store(at())]) {
    const { tasks: [task], documents: [document], boards: [now], warnings, project: { title } } = await one.snapshot(project.id);
    assert.deepEqual([warnings, title, task.title, now.revision], [[], "Beds & paths", "Order seeds", revision], "a page with the board open has no conflict");
    assert.deepEqual(now.nodes.map(({ task, file, src }) => task || file || src), [seeds.id, brief.file, "attachments/a-1.png"]);
    assert.equal(task.body.trim(), "See [[The plan]], [[The plan#Plan|the plan]] and [[Briefing]].");
    assert.equal(document.body.trim(), "For [[Order seeds]].\n![[Projects/Beds & paths/documents/The plan#Top]]");
  }
  // The history of a card goes back to its first title, and a version from then gives that name again.
  const { versions } = await store.historyPage(seeds.file), first = versions.at(-1);
  assert.equal(first.title, "Buy seeds");
  await store.mutate(async () => store.restoreVersion(seeds.file, first.revision, (await store.read(store.resolveFile(seeds.file))).revision));
  assert.deepEqual(await names(P, "tasks"), ["Buy seeds.md"]);
  assert.match(await read(at(P, "tasks/Buy seeds.md")), /^saved_as: Buy seeds$/m);
});

test("a number goes when the title changes, and a change of only the case or the number keeps the file", async (t) => {
  const { make, card, change, names } = await vault(t), project = await make("Garden"), files = () => names("Projects/Garden/tasks");
  await card(project, "Dig");
  const second = await card(project, "Dig");
  await change(second, { title: "dig" });
  await change(second, { title: "Dig?", body: "More" });
  assert.deepEqual(await files(), ["Dig 2.md", "Dig.md"]);
  await change(second, { title: "Plant" });
  await change(second, { title: "Water" });
  assert.deepEqual(await files(), ["Dig.md", "Water.md"]);
  await change(second, { title: "Dig" });
  assert.deepEqual(await files(), ["Dig 2.md", "Dig.md"]);
});

test("a name that a person gave stays, and an old file with its ID as the name stays", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), project = await make("Garden"), own = await card(project, "Dig"), old = await card(project, "Plant");
  await fs.rename(at("Projects/Garden/tasks/Dig.md"), at("Projects/Garden/tasks/My own name.md"));
  const file = at("Projects/Garden/tasks", `${old.id}.md`);
  await fs.writeFile(file, (await read(at("Projects/Garden/tasks/Plant.md"))).replace(/^saved_as: .*\n/m, "")); // as an older version made it
  await fs.rm(at("Projects/Garden/tasks/Plant.md"));
  await fs.rename(at("Projects/Garden"), at("Projects/My garden"));
  store.changed();
  await change(own, { title: "Dig deep" });
  await change(old, { title: "Plant trees" });
  await change(project, { title: "Beds" });
  assert.deepEqual([await names("Projects"), await names("Projects/My garden/tasks")], [["My garden"], ["My own name.md", `${old.id}.md`].sort()]);
  assert.deepEqual((await store.snapshot(project.id)).tasks.map(({ title }) => title).sort(), ["Dig deep", "Plant trees"]);
});

test("two titles in one save, and a card that is made, changed and deleted in one save", async (t) => {
  const { store, make, card, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig"), title = async (id, title) => store.updateTask(project.id, id, { title, revision: (await store.read(store.file(project.id, "tasks", id))).revision });
  await store.mutate(async () => {
    await title(one.id, "Plant"); await title(one.id, "Water");
    const two = await store.createTask(project.id, { title: "Mow" });
    await title(two.id, "Plant");
    const gone = await store.createTask(project.id, { title: "Gone" }), now = await title(gone.id, "Away");
    await store.removeRecord(project.id, "tasks", gone.id, now.revision);
  });
  assert.deepEqual(await names("Projects/Garden/tasks"), ["Plant.md", "Water.md"]);
  await store.mutate(async () => { await title(one.id, "Dig"); await title(one.id, "Water"); });
  assert.deepEqual(await names("Projects/Garden/tasks"), ["Plant.md", "Water.md"]);
});

test("Trash gives a file its name back, with a number if another file has it now", async (t) => {
  const { store, make, card, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig");
  const remove = (kind, id) => store.mutate(async () => store.removeRecord(project.id, kind, id, (await store.read(store.file(project.id, kind, id))).revision));
  await remove("tasks", one.id);
  await card(project, "Dig");
  await store.mutate(() => store.restoreTask(project.id, one.id));
  assert.deepEqual(await names("Projects/Garden/tasks"), ["Dig 2.md", "Dig.md"]);
  await remove("project", null);
  await make("Garden");
  const [{ key }] = (await store.trash()).filter(({ kind }) => kind === "project");
  await store.mutate(() => store.restoreTrash(key));
  assert.deepEqual(await names("Projects"), ["Garden", "Garden 2"]);
  assert.equal((await store.snapshot(project.id)).tasks.length, 2);
  // A number that Trash gave is no name of a person: the folder still follows the title.
  await store.mutate(async () => store.updateProject(project.id, { title: "Beds", revision: (await store.read(store.file(project.id, "project"))).revision }));
  assert.deepEqual(await names("Projects"), ["Beds", "Garden"]);
});

// What is on the disk, without the folders that Pencils keeps for itself.
async function tree(root) {
  const all = {};
  for (const base of ["Projects", "Organisations"]) for (const entry of await fs.readdir(path.join(root, base), { recursive: true, withFileTypes: true }))
    if (entry.isFile()) all[path.relative(root, path.join(entry.parentPath, entry.name))] = await read(path.join(entry.parentPath, entry.name));
  return all;
}
for (const way of ["fails", "stops"]) test(`a save that ${way} at any step of a new name leaves all of it or nothing`, async (t) => {
  const { rename } = fs;
  t.after(() => { fs.rename = rename; });
  let step = 1;
  for (let more = true; more; step++) {
    const { root, store, make, card } = await vault(t), project = await make("Garden"), one = await card(project, "Dig", { body: "Text" }), { boards: [board] } = await store.snapshot(project.id);
    await card(project, "See it", { body: "[[Dig]]" });
    await store.mutate(() => store.updateBoard(project.id, board.id, { nodes: [{ id: "n", type: "task", task: one.id, x: 0, y: 0, w: 200, h: 100 }], revision: board.revision }));
    const before = await tree(root);
    let count = 0, dead = false;
    fs.rename = async (...names) => {
      if (dead) throw new Error("The server is gone.");
      if (++count === step) { dead = way === "stops"; throw new Error("The disk is full."); }
      return rename(...names);
    };
    const save = store.mutate(async () => {
      await store.updateTask(project.id, one.id, { title: "Dig deep", revision: (await store.read(store.file(project.id, "tasks", one.id))).revision });
      await store.updateProject(project.id, { title: "Beds", revision: (await store.read(store.file(project.id, "project"))).revision });
    });
    const done = await save.then(() => true, () => false);
    fs.rename = rename;
    more = count >= step; // the last turn has no error
    let now = store;
    if (way === "stops") { store.journal.handle = null; await fs.rm(path.join(root, ".pencils/writer.lock"), { recursive: true, force: true }); now = new Store(root); await now.init(); }
    const { tasks, boards, warnings, project: { title } } = await now.snapshot(project.id), after = await tree(root); // the first read can repair
    if (!done && !after["Projects/Beds/project.md"]) assert.deepEqual(after, before, `step ${step}`);
    else assert.deepEqual(Object.keys(after).filter((name) => name.includes("Garden") || name.includes("Dig.md")), [], `step ${step}`);
    assert.deepEqual([tasks.length, boards[0].nodes[0].task, warnings, title], [2, one.id, [], after["Projects/Beds/project.md"] ? "Beds" : "Garden"], `step ${step}`);
    now.close();
  }
  assert.ok(step > 15, `${step} steps`);
});

test("a new title of a card is a small change for an open page, and the watcher does not report it again", async (t) => {
  const { store, make, card, change } = await vault(t, { watch: true }), project = await make("Garden"), one = await card(project, "Dig"), quiet = () => new Promise((done) => setTimeout(done, 300));
  await quiet();
  const { version } = await store.snapshot(project.id);
  await change(one, { title: "Plant" });
  const now = store.version;
  await quiet();
  assert.equal(store.version, now, "no echo");
  const { full, records } = await store.delta(project.id, version);
  assert.deepEqual([full, records?.map(({ value }) => value.title)], [false, ["Plant"]]);
  // An edit from another program in the renamed file, and in a renamed project.
  const edit = async (from, to) => { const file = store.file(project.id, "tasks", one.id); await fs.writeFile(file, (await read(file)).replace(from, to)); await quiet(); return (await store.snapshot(project.id)).tasks[0].title; };
  assert.equal(await edit("title: Plant", "title: Plant peas"), "Plant peas");
  await change(project, { title: "Beds" });
  await quiet();
  assert.equal(await edit("title: Plant peas", "title: Plant beans"), "Plant beans");
});

test("a store that gives no names leaves the ID as the name, and a store that gives them names the file later", async (t) => {
  const { store, make, card, change, at, names } = await vault(t);
  store.givesNames = false;
  const project = await make("Garden"), one = await card(project, "Dig");
  assert.deepEqual([await names("Projects"), await names("Projects", project.id, "tasks")], [[project.id], [`${one.id}.md`]]);
  await change(one, { title: "Plant" });
  assert.deepEqual(await names("Projects", project.id, "tasks"), [`${one.id}.md`]);
  store.givesNames = true;
  await change(one, { body: "Text" });
  await change(project, { color: "#123456" });
  assert.deepEqual([await names("Projects"), await names("Projects/Garden/tasks")], [["Garden"], ["Plant.md"]]);
  assert.ok(at);
});
