// A new file gets its title as its name, and the name follows a new title (F0.24-94). names.test.js has the files that a person names.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../server/store.js";
import { readableName } from "../server/names.js";
import { read, vault } from "./vault.js";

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
  assert.deepEqual(await Promise.all(["tasks", "documents", "boards"].map((kind) => names("Projects/Garden", kind))), [["GARDEN-1 Buy seeds.md", "GARDEN-2 Peas.md", "GARDEN-3 Beans.md"], ["Brief.md"], ["Beds.canvas", "Project canvas.canvas"]]);
  assert.match(await read(at("Projects/Garden/tasks/GARDEN-1 Buy seeds.md")), new RegExp(`^id: ${card.id}$`, "m"));
  assert.deepEqual([card.file, card.on_disk], [`Projects/${project.id}/tasks/${card.id}.md`, "Projects/Garden/tasks/GARDEN-1 Buy seeds.md"]);
  assert.deepEqual([project.on_disk, document.on_disk, board.on_disk], ["Projects/Garden", "Projects/Garden/documents/Brief.md", "Projects/Garden/boards/Beds.canvas"]);
  for (const one of [store, new Store(at())]) assert.deepEqual((await one.snapshot(project.id)).warnings, []);
});

test("the file of a card has the ID of the card before its title, and it follows a new title and a new key of the project", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), project = await make("Garden"), files = () => names("Projects/Garden/tasks"), { key } = await store.read(store.file(project.id, "project")).then(({ data }) => data);
  const dig = await card(project, "Dig"), brief = await store.mutate(() => store.createDocument(project.id, { title: "Dig", body: `For [[${key}-1 Dig#Plan|the work]] and [[${key}-1]].` }));
  const two = await card(project, "Dig");
  assert.deepEqual([dig.key, two.key, await files()], [`${key}-1`, `${key}-2`, [`${key}-1 Dig.md`, `${key}-2 Dig.md`]], "two cards with one title need no number");
  assert.equal(brief.on_disk, "Projects/Garden/documents/Dig.md", "a document has only its title");
  assert.match(await read(at(`Projects/Garden/tasks/${key}-1 Dig.md`)), new RegExp(`^saved_as: ${key}-1 Dig$`, "m"));
  await change(dig, { title: "Plant: trees?" });
  assert.deepEqual(await files(), [`${key}-1 Plant trees.md`, `${key}-2 Dig.md`]);
  await change(project, { key: "BEDS" });
  assert.deepEqual(await files(), ["BEDS-1 Plant trees.md", "BEDS-2 Dig.md"]);
  const { documents: [document], warnings } = await new Store(at()).snapshot(project.id);
  assert.deepEqual([document.body.trim(), warnings], [`For [[BEDS-1 Plant trees#Plan|the work]] and [[${key}-1]].`, []]);
  const long = await card(project, "ü".repeat(200));
  assert.ok(bytes(path.posix.basename(long.on_disk, ".md")) <= 120);
  assert.match(long.on_disk, /tasks\/BEDS-3 ü+\.md$/);
});

test("the file of a card from before F0.25-23 has only the title, until the title changes or the person changes the names", async (t) => {
  const { store, make, card, change, before, names } = await vault(t), project = await make("Garden"), files = () => names("Projects/Garden/tasks"), made = {};
  for (const name of ["Dig", "Mow", "Dig 2"]) made[name] = await before(await card(project, name.replace(" 2", "")), name);
  const brief = await store.mutate(() => store.createDocument(project.id, { title: "Brief", body: "[[Mow]] and [[Dig 2]]" })), { key } = made.Mow, number = (n) => `${key.split("-")[0]}-${n}`;
  await change(made.Mow, { priority: "high" });
  assert.deepEqual([await store.giveNames(), await files()], [[], ["Dig 2.md", "Dig.md", "Mow.md"]], "nothing changes by itself");
  await change(made.Mow, { title: "Mow the grass" });
  assert.deepEqual(await files(), ["Dig 2.md", "Dig.md", `${number(2)} Mow the grass.md`]);
  assert.deepEqual((await store.namePlan({ old: true })).map(({ from, to }) => `${from} -> ${to}`).sort(), [`Dig -> ${number(1)} Dig`, `Dig 2 -> ${number(3)} Dig`].sort());
  await store.giveNames({ old: true });
  assert.deepEqual([await files(), await store.namePlan({ old: true })], [[`${number(1)} Dig.md`, `${number(2)} Mow the grass.md`, `${number(3)} Dig.md`], []]);
  assert.equal((await store.snapshot(project.id)).documents.find(({ id }) => id === brief.id).body.trim(), `[[${number(2)} Mow the grass]] and [[${number(3)} Dig]]`);
});

test("a second file with the same name gets a number, also with another case, another accent form or in another organisation", async (t) => {
  const { store, make, document, names } = await vault(t), other = await store.mutate(() => store.createOrganisation({ title: "Café" }));
  const one = await make("Garden"); await make("Garden", other.id); await make("garden"); await make("Garden?");
  assert.deepEqual(await names("Projects"), ["Garden", "Garden 2", "Garden 4", "garden 3"]);
  await store.mutate(() => store.createOrganisation({ title: "Cafe\u0301" }));
  assert.deepEqual(await names("Organisations"), ["Café 2.md", "Café.md", "Our organisation.md"]);
  await Promise.all([document(one, "Dig"), document(one, "dig"), document(one, "Dig")]);
  assert.deepEqual((await names("Projects/Garden/documents")).map((name) => name.toLowerCase()).sort(), ["dig 2.md", "dig 3.md", "dig.md"]);
  assert.equal((await store.snapshot(one.id)).documents.length, 3);
});

test("a file that is in the folder already is not written over", async (t) => {
  const { store, make, card, at, names } = await vault(t), project = await make("Garden");
  await fs.mkdir(at("Projects/Garden/tasks"), { recursive: true });
  await fs.writeFile(at("Projects/Garden/tasks/GARDEN-1 Dig.md"), "My own note.\n");
  await card(project, "Dig");
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Dig 2.md", "GARDEN-1 Dig.md"]);
  assert.equal(await read(at("Projects/Garden/tasks/GARDEN-1 Dig.md")), "My own note.\n");
  assert.ok(store);
});

test("the name follows a new title: a project, an organisation, a card, a document and a board", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), organisation = await store.mutate(() => store.createOrganisation({ title: "Home" })), project = await make("Garden", organisation.id);
  const seeds = await card(project, "Buy seeds", { body: "See [[Brief]], [[brief#Plan|the plan]] and [[Briefing]]." }), brief = await store.mutate(() => store.createDocument(project.id, { title: "Brief", body: "For [[GARDEN-1 Buy seeds]].\n![[Projects/Garden/documents/Brief#Top]]" }));
  const { boards: [board] } = await store.snapshot(project.id);
  await change(board, { nodes: [{ id: "n-card", type: "task", task: seeds.id, x: 0, y: 0, w: 200, h: 100 }, { id: "n-doc", type: "file", file: brief.file, x: 300, y: 0, w: 200, h: 100 }, { id: "n-image", type: "image", src: "attachments/a-1.png", x: 0, y: 300, w: 200, h: 100 }] });
  const { revision } = (await store.snapshot(project.id)).boards[0];

  const renamed = await change(seeds, { title: "Order seeds" });
  assert.deepEqual([renamed.on_disk, renamed.file], ["Projects/Garden/tasks/GARDEN-1 Order seeds.md", seeds.file]);
  await change(brief, { title: "The plan" });
  await change(organisation, { title: "House" });
  assert.equal((await change(project, { title: "Beds & paths" })).on_disk, "Projects/Beds & paths");
  assert.deepEqual([await names("Projects"), await names("Organisations")], [["Beds & paths"], ["House.md", "Our organisation.md"]]);
  const P = "Projects/Beds & paths";
  assert.deepEqual([await names(P, "tasks"), await names(P, "documents")], [["GARDEN-1 Order seeds.md"], ["The plan.md"]]);
  assert.deepEqual(await filesOf(at(P, "boards/Project canvas.canvas")), [`${P}/tasks/GARDEN-1 Order seeds.md`, `${P}/documents/The plan.md`, `${P}/attachments/a-1.png`], "Obsidian's own Canvas opens them");
  for (const one of [store, new Store(at())]) {
    const { tasks: [task], documents: [document], boards: [now], warnings, project: { title } } = await one.snapshot(project.id);
    assert.deepEqual([warnings, title, task.title, now.revision], [[], "Beds & paths", "Order seeds", revision], "a page with the board open has no conflict");
    assert.deepEqual(now.nodes.map(({ task, file, src }) => task || file || src), [seeds.id, brief.file, "attachments/a-1.png"]);
    assert.equal(task.body.trim(), "See [[The plan]], [[The plan#Plan|the plan]] and [[Briefing]].");
    assert.equal(document.body.trim(), "For [[GARDEN-1 Order seeds]].\n![[Projects/Beds & paths/documents/The plan#Top]]");
  }
  // The history of a card goes back to its first title, and a version from then gives that name again.
  const { versions } = await store.historyPage(seeds.file), first = versions.at(-1);
  assert.equal(first.title, "Buy seeds");
  await store.mutate(async () => store.restoreVersion(seeds.file, first.revision, (await store.read(store.resolveFile(seeds.file))).revision));
  assert.deepEqual(await names(P, "tasks"), ["GARDEN-1 Buy seeds.md"]);
  assert.match(await read(at(P, "tasks/GARDEN-1 Buy seeds.md")), /^saved_as: GARDEN-1 Buy seeds$/m);
});

test("a number goes when the title changes, and a change of only the case or the number keeps the file", async (t) => {
  const { make, document, change, names } = await vault(t), project = await make("Garden"), files = () => names("Projects/Garden/documents");
  await document(project, "Dig");
  const second = await document(project, "Dig");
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
  await fs.rename(at("Projects/Garden/tasks/GARDEN-1 Dig.md"), at("Projects/Garden/tasks/My own name.md"));
  const file = at("Projects/Garden/tasks", `${old.id}.md`);
  await fs.writeFile(file, (await read(at("Projects/Garden/tasks/GARDEN-2 Plant.md"))).replace(/^saved_as: .*\n/m, "")); // as an older version made it
  await fs.rm(at("Projects/Garden/tasks/GARDEN-2 Plant.md"));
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
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Water.md", "GARDEN-2 Plant.md"]);
  await store.mutate(async () => { await title(one.id, "Dig"); await title(one.id, "Water"); });
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Water.md", "GARDEN-2 Plant.md"]);
});

test("Trash gives a file its name back, with a number if another file has it now", async (t) => {
  const { store, make, card, rename, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig");
  const remove = (kind, id) => store.mutate(async () => store.removeRecord(project.id, kind, id, (await store.read(store.file(project.id, kind, id))).revision));
  await remove("tasks", one.id);
  await card(project, "Dig");
  await rename("Projects/Garden/tasks/GARDEN-2 Dig.md", "Projects/Garden/tasks/GARDEN-1 Dig.md"); // the person uses the old name
  await store.mutate(() => store.restoreTask(project.id, one.id));
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Dig 2.md", "GARDEN-1 Dig.md"]);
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
  assert.deepEqual([await names("Projects"), await names("Projects/Garden/tasks")], [["Garden"], ["GARDEN-1 Plant.md"]]);
  assert.ok(at);
});

// A vault from before F0.24-94: each file has its ID as the name, and nothing says that Pencils gave it.
async function oldVault(t) {
  const made = await vault(t), { store, root, make, card, at } = made;
  store.givesNames = false;
  const beds = await make("Garden"), twin = await make("Garden"), first = await card(beds, "Dig the beds"), second = await card(beds, "Dig the beds");
  const note = await store.mutate(() => store.createDocument(beds.id, { title: "The plan", body: `See [[${first.id}]] and [[${first.id}|this card]].` }));
  await store.mutate(() => store.createDocument(beds.id, { title: "More", body: `![[${note.id}#Top]] and [[Projects/${beds.id}/documents/${note.id}|the plan]]` }));
  const board = await store.mutate(() => store.createBoard(beds.id, { title: "Sketch", canvas: { nodes: [{ id: "n-1", type: "file", file: `Projects/${beds.id}/tasks/${first.id}.md`, x: 0, y: 0, width: 200, height: 80 }], edges: [] } }));
  store.givesNames = true;
  for (const file of (await fs.readdir(root, { recursive: true })).filter((name) => /^(Projects|Organisations).*\.(md|canvas)$/.test(name))) {
    const text = await read(at(file));
    await fs.writeFile(at(file), text.replace(/^saved_as: .*\n/m, "").replace(/,\s*"saved_as": "[^"]*"/, ""));
  }
  await fs.rename(at("Organisations/Our organisation.md"), at("Organisations/o-default.md"));
  store.changed();
  for (const { id } of [beds, twin]) await store.snapshot(id); // makes the register of the card numbers
  return { ...made, beds, twin, first, second, note, board };
}

test("the plan for old files changes nothing, the change gives all of them names, and the way back gives the old files", async (t) => {
  const { root, store, names, at, beds, first, second, note, board } = await oldVault(t), before = await tree(root);
  assert.deepEqual(await store.namePlan(), [], "without a wish of the person, an old file keeps its name");
  const plan = await store.namePlan({ old: true });
  assert.deepEqual(await tree(root), before);
  assert.deepEqual(plan.map(({ to }) => to).sort(), ["GARDEN-1 Dig the beds", "GARDEN-2 Dig the beds", "Garden", "Garden 2", "More", "Our organisation", "Project canvas", "Project canvas", "Sketch", "The plan"]);
  assert.ok(plan.every(({ key, from }) => key.includes(from)));

  assert.deepEqual(await store.giveNames({ old: true }), plan);
  const folder = plan.find(({ key }) => key === `Projects/${beds.id}`).to;
  assert.deepEqual([await names("Projects"), await names("Organisations"), await names("Projects", folder, "tasks"), await names("Projects", folder, "documents"), await names("Projects", folder, "boards")],
    [["Garden", "Garden 2"], ["Our organisation.md"], ["GARDEN-1 Dig the beds.md", "GARDEN-2 Dig the beds.md"], ["More.md", "The plan.md"], ["Project canvas.canvas", "Sketch.canvas"]]);
  const card = plan.find(({ key }) => key.endsWith(`${first.id}.md`)).to;
  assert.match(await read(at("Projects", folder, "documents", "The plan.md")), new RegExp(`See \\[\\[${card}\\]\\] and \\[\\[${card}\\|this card\\]\\]\\.`));
  assert.match(await read(at("Projects", folder, "documents", "More.md")), new RegExp(`!\\[\\[The plan#Top\\]\\] and \\[\\[Projects/${folder}/documents/The plan\\|the plan\\]\\]`));
  assert.deepEqual(await filesOf(at("Projects", folder, "boards", "Sketch.canvas")), [`Projects/${folder}/tasks/${card}.md`]);
  const fresh = new Store(root), { tasks, documents, boards, warnings } = await fresh.snapshot(beds.id);
  t.after(() => fresh.close());
  assert.deepEqual([tasks.map(({ id }) => id).sort(), documents.length, boards.find(({ id }) => id === board.id).nodes[0].task, warnings], [[first.id, second.id].sort(), 2, first.id, []]);
  assert.equal((await fresh.read(fresh.file(beds.id, "documents", note.id))).data.title, "The plan");
  assert.deepEqual(await store.giveNames({ old: true }), [], "a second change has nothing to do");

  await store.giveNames({ back: true });
  assert.deepEqual(await tree(root), before);

  // After the change, each name follows its title.
  await store.giveNames({ old: true });
  for (const [kind, id, work] of [["tasks", first.id, "updateTask"], ["documents", note.id, "updateDocument"], ["boards", board.id, "updateBoard"]]) {
    await store.mutate(async () => store[work](beds.id, id, { title: "Later", revision: (await store.read(store.file(beds.id, kind, id))).revision }));
    assert.ok((await names("Projects", folder, kind)).some((name) => (kind === "tasks" ? /^GARDEN-1 Later\./ : /^Later( 2)?\./).test(name)), kind);
  }
});

test("the script shows the names, and changes them only with a copy that it checked", async (t) => {
  const { root, store, beds, first } = await oldVault(t), before = await tree(root), copy = `${root}-copy`, script = new URL("../scripts/readable-names.mjs", import.meta.url).pathname;
  store.close();
  t.after(() => fs.rm(copy, { recursive: true, force: true }));
  const run = (...more) => new Promise((done) => execFile(process.execPath, [script, root, ...more], (error, out, problem) => done({ code: error?.code ?? 0, out, problem })));
  const shown = await run();
  assert.equal(shown.code, 0, shown.problem);
  assert.match(shown.out, new RegExp(`Projects/${beds.id} +-> +Garden`));
  assert.match(shown.out, /10 files and folders get a new name\. Nothing is changed\./);
  assert.match((await run("--apply")).problem, /--copy/);
  assert.deepEqual(await tree(root), before);
  await fs.mkdir(copy);
  await fs.writeFile(path.join(copy, "mine.txt"), "Another folder");
  assert.match((await run("--apply", "--copy", copy)).problem, /not a copy/);
  assert.match((await run("--apply", "--copy", path.join(root, "Projects/copy"))).problem, /outside/);
  assert.deepEqual([await tree(root), await fs.readdir(copy)], [before, ["mine.txt"]]);
  await fs.writeFile(path.join(root, "Home device.md"), "---\ndevice: one\n---\n");
  assert.match((await run("--apply", "--copy", `${copy}-2`)).problem, /settings of Pencils in Obsidian/);
  await fs.rm(path.join(root, "Home device.md"));
  assert.deepEqual([await tree(root), await fs.stat(`${copy}-2`).catch(() => null)], [before, null]);
  await fs.rm(path.join(copy, "mine.txt"));
  await fs.rmdir(copy);
  const done = await run("--apply", "--copy", copy);
  assert.equal(done.code, 0, done.problem);
  assert.match(done.out, /Each card, document and board is there/);
  assert.deepEqual(await tree(copy), before);
  const after = new Store(root), { tasks, warnings } = await after.snapshot(beds.id);
  after.close();
  assert.deepEqual([tasks.find(({ id }) => id === first.id).on_disk.replace("Garden 2", "Garden"), warnings], ["Projects/Garden/tasks/GARDEN-1 Dig the beds.md", []]);
  assert.match((await run()).out, /Each file has its name already/);
  await fs.rm(copy, { recursive: true });
  assert.equal((await run("--back", "--apply", "--copy", copy)).code, 0);
  assert.deepEqual(await tree(root), before);
});

test("a file with a very long name from a person saves", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig"), long = "é".repeat(120);
  await fs.rename(at("Projects/Garden/tasks/GARDEN-1 Dig.md"), at(`Projects/Garden/tasks/${long}.md`));
  store.changed();
  await change(one, { body: "New text" });
  assert.deepEqual(await names("Projects/Garden/tasks"), [`${long}.md`]);
  assert.match(await read(at(`Projects/Garden/tasks/${long}.md`)), /New text/);
});

test("the change of old files that stops at any write leaves each project with all its old names or all its new ones", async (t) => {
  const { root, store, beds, first, board } = await oldVault(t), plan = await store.namePlan({ old: true }), all = plan.filter(({ key }) => key.startsWith(`Projects/${beds.id}`)).length;
  store.close();
  const seen = new Set();
  for (let step = 1; ; step += 3) {
    const copy = `${root}-${step}`;
    await fs.cp(root, copy, { recursive: true });
    t.after(() => fs.rm(copy, { recursive: true, force: true }));
    const broken = new Store(copy), { rename } = fs;
    await broken.init();
    let left = step;
    fs.rename = (...values) => (--left > 0 ? rename(...values) : Promise.reject(new Error("The server is gone.")));
    const failed = await broken.giveNames({ old: true }).then(() => false, () => true).finally(() => { fs.rename = rename; });
    broken.close();
    await fs.rm(path.join(copy, ".pencils/writer.lock"), { recursive: true, force: true });
    const after = new Store(copy);
    await after.init();
    const { tasks, documents, boards, warnings } = await after.snapshot(beds.id);
    assert.deepEqual([tasks.length, documents.length, boards.find(({ id }) => id === board.id).nodes[0].task, warnings], [2, 2, first.id, []]);
    const open = (await after.namePlan({ old: true })).filter(({ key }) => key.startsWith(`Projects/${beds.id}`)).length;
    assert.ok([0, all].includes(open), `${open} of ${all} names are missing after step ${step}`);
    seen.add(open);
    await after.giveNames({ old: true });
    assert.deepEqual(await after.namePlan({ old: true }), []);
    after.close();
    if (!failed) break;
  }
  assert.deepEqual([...seen].sort(), [0, all].sort());
});

test("a look at the names while the file of a new record is not there yet does not lose the record", async (t) => {
  const { store, make } = await vault(t), project = await make("Garden"), stage = store.journal.stage.bind(store.journal);
  store.journal.stage = async (...args) => { store.stale = true; await store.relocate(); return stage(...args); };
  const garden = await store.mutate(() => store.createProject({ title: "Second garden" }));
  const card = await store.mutate(() => store.createTask(project.id, { title: "Water the plants" }));
  assert.equal(path.basename(store.file(project.id, "tasks", card.id)), "GARDEN-1 Water the plants.md");
  assert.equal(path.basename(store.projectDir(garden.id)), "Second garden");
});

test("a look at the names while a card, a board or a project comes back from Trash does not lose it", async (t) => {
  const { store, make, card, board } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plan = await board(project, "Plan"), yard = await make("Yard"), move = store.journal.move.bind(store.journal);
  for (const [kind, { id }] of [["tasks", dig], ["boards", plan]]) await store.mutate(async () => store.removeRecord(project.id, kind, id, (await store.read(store.file(project.id, kind, id))).revision));
  await store.mutate(async () => store.removeRecord(yard.id, "project", "", (await store.read(store.file(yard.id, "project"))).revision));
  store.journal.move = async (...args) => { store.stale = store.doubt = true; await store.relocate(); return move(...args); };
  for (const { key } of await store.trash()) await store.mutate(() => store.restoreTrash(key));
  assert.deepEqual([store.file(project.id, "tasks", dig.id), store.file(project.id, "boards", plan.id), store.projectDir(yard.id)].map((file) => path.basename(file)), ["GARDEN-1 Dig.md", "Plan.canvas", "Yard"]);
});
