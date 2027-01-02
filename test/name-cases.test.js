// Names of files that are hard to follow: a restored backup, unusual IDs, two files of one record, accents and folders (F0.24-94).
import test from "node:test";
import assert from "node:assert/strict";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../server/store.js";
import { read, vault } from "./vault.js";

const note = (kind, id, project, title, text = "Text") => `---\nid: ${id}\nkind: ${kind}\nproject: ${project}\ntitle: ${title}\n${kind === "task" ? "type: task\nstatus: todo\npriority: none\n" : ""}---\n${text}\n`;
const nodes = (text) => [{ id: `n-${text}`, type: "text", text, x: 0, y: 0, w: 100, h: 50 }];

test("after a restored backup each file has its own ID again, also where another one had its name", async (t) => {
  const { store, make, card, board, change } = await vault(t), project = await make("Garden");
  const one = await card(project, "Dig", { body: "Text of one" }), plan = await board(project, "Plan"), backup = await store.createBackup();
  await change(one, { title: "Plant" });
  await change(plan, { title: "Old plan" });
  const two = await card(project, "Dig", { body: "Text of two" }), other = await board(project, "Plan"), { revision } = (await store.snapshot(project.id)).boards.find(({ id }) => id === other.id);
  await store.restoreBackup(backup.id);
  const { tasks, boards, warnings } = await store.snapshot(project.id);
  assert.deepEqual([tasks.map(({ id, title }) => [id, title]), warnings], [[[one.id, "Dig"]], []]);
  assert.deepEqual(boards.filter(({ id }) => id === plan.id || id === other.id).map(({ id, title }) => [id, title]), [[plan.id, "Plan"]]);
  assert.match((await change(one, { body: "New text" })).body, /New text/);
  await assert.rejects(change(two, { body: "Wrong card" }), { status: 404 });
  // A page that still has the other board open saves one more object.
  await assert.rejects(store.mutate(() => store.updateBoard(project.id, other.id, { changes: [], revision })), { status: 404 });
});

test("two names that changed places while nobody looked stay with their records", async (t) => {
  const { root, store, make, card, board } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plant = await card(project, "Plant"), plan = await board(project, "Plan"), sketch = await board(project, "Sketch");
  const swap = async (folder, one, two) => { for (const [from, to] of [[one, "x"], [two, one], ["x", two]]) await fs.rename(path.join(root, "Projects/Garden", folder, from), path.join(root, "Projects/Garden", folder, to)); };
  await store.snapshot(project.id);
  await swap("tasks", "GARDEN-1 Dig.md", "GARDEN-2 Plant.md");
  await swap("boards", "Plan.canvas", "Sketch.canvas");
  store.changed(); // the watcher that reports no file
  const { tasks, boards, warnings } = await store.snapshot(project.id), places = Object.fromEntries([...tasks, ...boards].map(({ id, on_disk: place }) => [id, path.basename(place)]));
  assert.deepEqual([places[dig.id], places[plant.id], places[plan.id], places[sketch.id], warnings], ["GARDEN-2 Plant.md", "GARDEN-1 Dig.md", "Sketch.canvas", "Plan.canvas", []]);
});

test("a file that has its own ID as the name opens and saves, also without a letter and a dash", async (t) => {
  const { root, make, at } = await vault(t), project = await make("Garden");
  for (const folder of ["tasks", "documents"]) await fs.mkdir(at("Projects/Garden", folder), { recursive: true });
  await fs.writeFile(at("Projects/Garden/boards/Untitled.canvas"), "{}");
  await fs.writeFile(at("Projects/Garden/tasks/plan.md"), note("task", "plan", project.id, "Plan"));
  await fs.writeFile(at("Projects/Garden/documents/notes.md"), note("document", "notes", project.id, "Notes"));
  const store = new Store(root), { tasks, documents, boards, warnings } = await store.snapshot(project.id), untitled = boards.find(({ id }) => id === "Untitled");
  assert.deepEqual([tasks.map(({ id }) => id), documents.map(({ id }) => id), warnings], [["plan"], ["notes"], []]);
  await store.mutate(() => store.updateBoard(project.id, "Untitled", { nodes: nodes("one"), revision: untitled.revision }));
  await store.mutate(() => store.updateTask(project.id, "plan", { body: "New text", revision: tasks[0].revision }));
  await store.mutate(() => store.updateDocument(project.id, "notes", { body: "New text", revision: documents[0].revision }));
  assert.match(await read(at("Projects/Garden/boards/Untitled.canvas")), /"text": "one"/);
  for (const file of ["tasks/plan.md", "documents/notes.md"]) assert.match(await read(at("Projects/Garden", file)), /New text/);
});

test("a name from a person that looks like an ID is a name", async (t) => {
  const { root, store, make, card, board, document, change, at, names } = await vault(t), project = await make("Garden");
  const shirt = await card(project, "Shirts"), roll = await board(project, "Film"), day = await document(project, "Days");
  await fs.rename(at("Projects/Garden/tasks/GARDEN-1 Shirts.md"), at("Projects/Garden/tasks/t-shirt.md"));
  await fs.rename(at("Projects/Garden/boards/Film.canvas"), at("Projects/Garden/boards/b-roll.canvas"));
  await fs.rename(at("Projects/Garden/documents/Days.md"), at("Projects/Garden/documents/d-day.md"));
  store.changed();
  for (const one of [store, new Store(root)]) {
    const { tasks, boards, documents, warnings } = await one.snapshot(project.id);
    assert.deepEqual([tasks.map(({ id }) => id), boards.filter(({ id }) => id === roll.id).length, documents.map(({ id }) => id), warnings], [[shirt.id], 1, [day.id], []]);
  }
  await change(roll, { title: "Film 2" });
  await change(shirt, { body: "New text" });
  assert.match(await read(at("Projects/Garden/tasks/t-shirt.md")), /New text/);
  assert.ok((await names("Projects/Garden/boards")).includes("b-roll.canvas"));
});

test("an old file that comes back gives an error for both files, and the newer one stays", async (t) => {
  const { store, make, card, document, change, rename, at } = await vault(t), project = await make("Garden"), one = await card(project, "Dig", { body: "Old text" }), two = await document(project, "Brief", "Old text");
  const old = [await read(at("Projects/Garden/tasks/GARDEN-1 Dig.md")), (await read(at("Projects/Garden/documents/Brief.md"))).replace(/^saved_as: .*\n/m, "")];
  await rename("Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Garden/tasks/Mine.md");
  await rename("Projects/Garden/documents/Brief.md", "Projects/Garden/documents/My brief.md");
  await change(one, { body: "New text" });
  await change(two, { body: "New text" });
  const files = ["tasks/GARDEN-1 Dig.md", `documents/${two.id}.md`].map((name) => at("Projects/Garden", name));
  for (const [i, file] of files.entries()) { await fs.writeFile(file, old[i]); store.changed(file); }
  const { tasks, documents, warnings } = await store.snapshot(project.id);
  assert.deepEqual([tasks, documents], [[], []]);
  assert.match(warnings.join("\n"), /tasks: "GARDEN-1 Dig" and "Mine" are the same card/);
  assert.match(warnings.join("\n"), /documents: ".+" and ".+" are the same document/);
  await assert.rejects(change(one, { body: "Which one?" }), { status: 409 });
  assert.deepEqual(await Promise.all(files.map(read)), old);
  assert.match(await read(at("Projects/Garden/tasks/Mine.md")), /New text/);
});

test("a copy of the note of an organisation stops no project, and nobody writes into one of the two", async (t) => {
  const { root, store, make, at, change } = await vault(t), project = await make("Garden"), note = at("Organisations/Our organisation.md"), copy = at("Organisations/Our organisation 1.md");
  await fs.copyFile(note, copy);
  store.changed(copy);
  const before = await Promise.all([note, copy].map(read));
  for (const one of [store, new Store(root)]) {
    const { projects, warnings } = await one.list(), { organisations } = await one.listOrganisations();
    assert.deepEqual([projects.map(({ id }) => id), organisations.map(({ id }) => id)], [[project.id], ["o-default"]]);
    assert.match(warnings.join("\n"), /"Our organisation" and "Our organisation 1" are the same organisation/);
    assert.equal((await one.snapshot(project.id)).project.id, project.id);
  }
  await assert.rejects(change({ kind: "organisation", id: "o-default" }, { title: "Home" }), { status: 409 });
  assert.deepEqual(await Promise.all([note, copy].map(read)), before);
});

test("a backup restores while two files of the vault have one ID", async (t) => {
  const { store, make, card, rename, at, names } = await vault(t), project = await make("Garden");
  await card(project, "Dig");
  await rename("Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Garden/tasks/Mine.md");
  await store.list();
  const { id } = await store.createBackup();
  await fs.cp(at("Projects/Garden/tasks/Mine.md"), at("Projects/Garden/tasks/Mine 1.md"));
  await fs.cp(at("Projects/Garden"), at("Projects/Garden copy"), { recursive: true });
  store.changed();
  assert.equal((await store.verifyBackup(id)).ok, true);
  const bytes = await store.backupBytes(id);
  assert.ok((await store.importBackupBytes(bytes)).id);
  await store.restoreBackup(id);
  assert.deepEqual([await names("Projects"), await names("Projects/Garden/tasks"), (await store.snapshot(project.id)).tasks.length], [["Garden"], ["Mine.md"], 1]);
});

test("a number that a person puts behind the old name makes it a name of this person", async (t) => {
  const { store, make, card, change, rename, names } = await vault(t), project = await make("Budget"), one = await card(project, "Report");
  await rename("Projects/Budget/tasks/BUDGET-1 Report.md", "Projects/Budget/tasks/BUDGET-1 Report 2026.md");
  await rename("Projects/Budget", "Projects/Budget 2027");
  await store.list();
  await change(one, { title: "Yearly report" });
  await change(project, { title: "Money" });
  assert.deepEqual([await names("Projects"), await names("Projects/Budget 2027/tasks")], [["Budget 2027"], ["BUDGET-1 Report 2026.md"]]);
});

test("two names that differ only in the form of an accent are two records", async (t) => {
  const { store, make, card, change, rename, at } = await vault(t), project = await make("Garden"), one = await card(project, "One", { body: "First" }), two = await card(project, "Two", { body: "Second" });
  const composed = "Caf\u00e9", parts = "Cafe\u0301";
  await rename("Projects/Garden/tasks/GARDEN-1 One.md", `Projects/Garden/tasks/${composed}.md`);
  await rename("Projects/Garden/tasks/GARDEN-2 Two.md", `Projects/Garden/tasks/${parts}.md`);
  if ((await fs.readdir(at("Projects/Garden/tasks"))).length < 2) return t.skip("this disk has one name for both");
  const { tasks } = await store.snapshot(project.id);
  assert.deepEqual(tasks.map(({ file }) => file).sort(), [one, two].map(({ id }) => `Projects/${project.id}/tasks/${id}.md`).sort());
  await change(two, { body: "Third" });
  assert.match(await read(at(`Projects/Garden/tasks/${composed}.md`)), /First/);
  assert.match(await read(at(`Projects/Garden/tasks/${parts}.md`)), /Third/);
  assert.deepEqual([(await store.historyPage(one.file)).versions.length, (await store.historyPage(two.file)).versions.length], [0, 1]);
});

test("files in a folder of their own give a warning with the name of this folder", async (t) => {
  const { store, make, card, at } = await vault(t), project = await make("Garden");
  await card(project, "Dig");
  await fs.mkdir(at("Projects/Garden/tasks/2026"));
  await fs.mkdir(at("Projects/Garden/tasks/Empty"));
  await fs.rename(at("Projects/Garden/tasks/GARDEN-1 Dig.md"), at("Projects/Garden/tasks/2026/GARDEN-1 Dig.md"));
  store.changed();
  assert.deepEqual((await store.snapshot(project.id)).warnings, ["tasks/2026: Pencils does not read a folder in this folder. Move its files up."]);
});

test("Trash keeps the name that a person gave", async (t) => {
  const { store, make, card, board, rename, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig"), two = await card(project, "Plant"), plan = await board(project, "Plan");
  await rename("Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Garden/tasks/My name.md");
  await rename("Projects/Garden/boards/Plan.canvas", "Projects/Garden/boards/My plan.canvas");
  await store.list();
  await store.mutate(async () => store.deleteTask(project.id, one.id, (await store.read(store.file(project.id, "tasks", one.id))).revision));
  for (const [kind, id] of [["tasks", two.id], ["boards", plan.id]]) await store.mutate(async () => store.removeRecord(project.id, kind, id, (await store.read(store.file(project.id, kind, id))).revision));
  const trash = await store.trash();
  assert.deepEqual(trash.map(({ id }) => id).sort(), [one.id, two.id, plan.id].sort());
  for (const { key } of trash) await store.mutate(() => store.restoreTrash(key));
  assert.deepEqual([await names("Projects/Garden/tasks"), (await names("Projects/Garden/boards")).includes("My plan.canvas")], [["GARDEN-2 Plant.md", "My name.md"], true]);
});

test("a link or a folder that looks like a board does not stop a new title", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig");
  await fs.symlink("/nonexistent/x.canvas", at("Projects/Garden/boards/Link.canvas"));
  await fs.mkdir(at("Projects/Garden/boards/Old.canvas"));
  store.changed();
  await change(one, { title: "Plant" });
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Plant.md"]);
});

test("a file that appears under the new name at the last moment stays, and the save goes back", async (t) => {
  const { store, make, card, change, at } = await vault(t), project = await make("Garden"), one = await card(project, "Dig", { body: "Text" });
  const persist = store.journal.persist.bind(store.journal);
  store.journal.persist = async (record) => {
    await persist(record);
    if (store.journal.active?.moves.length) await fs.writeFile(at("Projects/Garden/tasks/GARDEN-1 Plant.md"), "A note of the person");
  };
  await assert.rejects(change(one, { title: "Plant" }), { status: 409 });
  assert.equal(await read(at("Projects/Garden/tasks/GARDEN-1 Plant.md")), "A note of the person");
  assert.match(await read(at("Projects/Garden/tasks/GARDEN-1 Dig.md")), /^title: Dig$/m);
});

test("a property of a person with the name `place` stays as it is", async (t) => {
  const { store, make, document, at } = await vault(t), project = await make("Garden"), one = await document(project, "Trip"), file = at("Projects/Garden/documents/Trip.md");
  await fs.writeFile(file, (await read(file)).replace("title: Trip", "title: Trip\nplace: Berlin"));
  store.changed(file);
  assert.equal((await store.getDocument(project.id, one.id)).place, "Berlin");
});

test("another program writes a canvas while a card on it gets a new name: its text stays, and the save says so", async (t) => {
  const { root, store, make, card, board, change, names } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plan = await board(project, "Plan");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  const file = path.join(root, "Projects/Garden/boards/Plan.canvas"), temporary = store.temporary.bind(store);
  store.temporary = (target) => { // the last moment before Pencils writes the board
    if (target === file) { const now = JSON.parse(fsSync.readFileSync(file, "utf8")); now.nodes.push({ id: "n2", type: "text", text: "From Obsidian", x: 0, y: 200, width: 100, height: 50 }); fsSync.writeFileSync(file, JSON.stringify(now, null, "\t")); store.temporary = temporary; }
    return temporary(target);
  };
  await assert.rejects(change(dig, { title: "Plant" }), { status: 409, message: /changed before the save was complete/ });
  assert.match(await read(file), /From Obsidian/);
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Dig.md"]);
  assert.equal((await change(dig, { title: "Plant" })).title, "Plant");
  const text = await read(file);
  assert.match(text, /From Obsidian/);
  assert.match(text, /Projects\/Garden\/tasks\/GARDEN-1 Plant\.md/);
});

test("a path to another project in a board says nothing about that project", async (t) => {
  const { root, store, make, card, change } = await vault(t), secret = await make("Secret merger"), hidden = await card(secret, "Layoffs in May"), own = await make("Garden"), dig = await card(own, "Dig");
  const guess = "Projects/Secret merger/tasks/Layoffs in May.md", wrong = "Projects/Secret merger/tasks/No such card.md", id = `Projects/${secret.id}/tasks/${hidden.id}.md`;
  const nodes = [guess, wrong, id, `Projects/Garden/tasks/GARDEN-1 Dig.md`].map((file, n) => ({ id: `n${n}`, type: "file", file, x: 0, y: n * 100, width: 50, height: 50 })), files = ({ nodes }) => nodes.map(({ file, task }) => file ?? task);
  const made = await store.mutate(() => store.createBoard(own.id, { title: "Plan", canvas: { nodes, edges: [] } })), shown = [guess, wrong, id, files(made)[3]];
  assert.ok(files(made)[3].includes(dig.id));
  assert.deepEqual(files(made), shown);
  assert.deepEqual(files((await store.snapshot(own.id)).boards.find((one) => one.id === made.id)), shown);
  await change(hidden, { title: "Layoffs in June" });
  const disk = JSON.parse(await read(path.join(root, "Projects/Garden/boards/Plan.canvas"))).nodes.map(({ file }) => file);
  assert.deepEqual(disk, [guess, wrong, id, "Projects/Garden/tasks/GARDEN-1 Dig.md"]);
});

test("a board keeps its ID when a person gives it another name and copies it, also after a start", async (t) => {
  const { root, store, make, board, change, rename, at } = await vault(t), project = await make("Garden"), plan = await board(project, "Plan");
  const check = async (store, text) => {
    store.changed();
    const one = (await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id);
    assert.equal(one.on_disk, "Projects/Garden/boards/Roadmap.canvas", text);
  };
  await rename("Projects/Garden/boards/Plan.canvas", "Projects/Garden/boards/Roadmap.canvas");
  await check(store, "its new name");
  await fs.copyFile(at("Projects/Garden/boards/Roadmap.canvas"), at("Projects/Garden/boards/Archive.canvas"));
  await check(store, "the name that it had before the copy came");
  const fresh = async (text) => { const other = new Store(root); await other.init(); await check(other, text); other.close(); };
  await fresh("the older file");
  await change(plan, { nodes: [{ id: "n1", type: "sticky", text: "New", x: 0, y: 0, w: 50, h: 50 }] });
  await fresh("the file with the last save");
  assert.doesNotMatch(await read(at("Projects/Garden/boards/Archive.canvas")), /New/);
});

test("a board shows the right card after a person renames a card and uses its old name again", async (t) => {
  const { store, make, card, board, change, rename, at } = await vault(t), project = await make("Garden"), old = await card(project, "Dig"), plan = await board(project, "Plan"), file = at("Projects/Garden/boards/Plan.canvas");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: old.id, x: 0, y: 0, w: 200, h: 90 }] });
  await rename("Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Garden/tasks/Dig last year.md");
  const canvas = JSON.parse(await read(file)); // Obsidian corrects the path
  canvas.nodes[0].file = "Projects/Garden/tasks/Dig last year.md";
  await fs.writeFile(file, JSON.stringify(canvas, null, "\t"));
  store.changed(file);
  const fresh = await card(project, "Dig");
  await rename("Projects/Garden/tasks/GARDEN-2 Dig.md", "Projects/Garden/tasks/GARDEN-1 Dig.md"); // the person uses the old name
  const more = JSON.parse(await read(file));
  more.nodes.push({ id: "n2", type: "file", file: "Projects/Garden/tasks/GARDEN-1 Dig.md", x: 0, y: 200, width: 200, height: 90 });
  await fs.writeFile(file, JSON.stringify(more, null, "\t"));
  store.changed(file);
  const shown = (await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id).nodes;
  assert.deepEqual(shown.map(({ id, task, file }) => [id, task ?? path.basename(file, ".md")]), [["n1", old.id], ["n2", fresh.id]]);
});

test("what comes back from Trash with another name has the right paths in the boards on the disk", async (t) => {
  const { store, make, card, board, change, rename, at, names } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plan = await board(project, "Plan");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  const paths = async (folder) => JSON.parse(await read(at("Projects", folder, "boards/Plan.canvas"))).nodes.map(({ file }) => file), revision = async (file) => (await store.read(file)).revision;
  await store.mutate(async () => store.removeRecord(project.id, "project", project.id, await revision(store.file(project.id, "project"))));
  const other = await make("Garden");
  await card(other, "Dig");
  const restore = (id) => store.mutate(async () => store.restoreTrash((await store.trash()).find((one) => one.id === id).key));
  await restore(project.id);
  assert.deepEqual(await names("Projects"), ["Garden", "Garden 2"]);
  assert.deepEqual(await paths("Garden 2"), ["Projects/Garden 2/tasks/GARDEN-1 Dig.md"]);
  await store.mutate(async () => store.removeRecord(project.id, "tasks", dig.id, await revision(store.file(project.id, "tasks", dig.id))));
  await card(project, "Dig");
  await rename("Projects/Garden 2/tasks/GARDEN-2 Dig.md", "Projects/Garden 2/tasks/GARDEN-1 Dig.md"); // the person uses the old name
  await restore(dig.id);
  assert.deepEqual(await names("Projects/Garden 2/tasks"), ["GARDEN-1 Dig 2.md", "GARDEN-1 Dig.md"]);
  assert.deepEqual(await paths("Garden 2"), ["Projects/Garden 2/tasks/GARDEN-1 Dig 2.md"]);
  assert.equal((await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id).nodes[0].task, dig.id);
  // A card gets a new name while its board is in Trash.
  await store.mutate(async () => store.removeRecord(project.id, "boards", plan.id, await revision(store.file(project.id, "boards", plan.id))));
  await change(dig, { title: "Plant" });
  await restore(plan.id);
  assert.deepEqual(await paths("Garden 2"), ["Projects/Garden 2/tasks/GARDEN-1 Plant.md"]);
});

test("another program takes a file away directly before its new name: an error that a person understands", async (t) => {
  const { store, make, card, change, names } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), persist = store.journal.persist.bind(store.journal);
  const file = store.file(project.id, "tasks", dig.id);
  store.journal.persist = async (...all) => { await persist(...all); if (store.journal.active?.moves.length) { store.journal.persist = persist; await fs.rename(file, file.replace("Dig", "Mine")); } };
  await assert.rejects(change(dig, { title: "Plant" }), { status: 409 });
  store.changed();
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Mine.md"]);
  assert.equal((await change(dig, { title: "Plant" })).on_disk, "Projects/Garden/tasks/GARDEN-1 Mine.md");
});

test("a folder that is no project does not make Pencils read all files at each request", async (t) => {
  const { store, make, at } = await vault(t), project = await make("Garden");
  await fs.mkdir(at("Projects/Old things"));
  await fs.mkdir(at("Projects/Broken"));
  await fs.writeFile(at("Projects/Broken/project.md"), "---\nid: [\n---\n");
  const other = await store.list(), look = store.look.bind(store);
  assert.equal(other.warnings.length, 2);
  let looks = 0;
  store.look = () => { looks++; return look(); };
  await store.list();
  await store.snapshot(project.id);
  assert.equal(looks, 0);
  await fs.writeFile(at("Projects/Broken/project.md"), (await read(at("Projects/Garden/project.md"))).replace(project.id, "p-00000009")); // nobody says that it changed
  assert.ok((await store.list()).projects.some(({ id }) => id === "p-00000009"));
});

test("a project gets another folder, and in it another card has the name of a deleted one", async (t) => {
  const { store, make, card, at } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig");
  await card(project, "Plant");
  await store.snapshot(project.id);
  await fs.rm(at("Projects/Garden/tasks/GARDEN-2 Plant.md"));
  await fs.rename(at("Projects/Garden"), at("Projects/Beds"));
  await fs.rename(at("Projects/Beds/tasks/GARDEN-1 Dig.md"), at("Projects/Beds/tasks/GARDEN-2 Plant.md"));
  for (const file of ["Projects/Garden/project.md", "Projects/Garden/tasks/GARDEN-2 Plant.md", "Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Beds/project.md", "Projects/Beds/tasks/GARDEN-2 Plant.md"]) store.changed(at(file));
  const { tasks, warnings } = await store.snapshot(project.id);
  assert.deepEqual([tasks.map(({ id, on_disk }) => [id, on_disk]), warnings], [[[dig.id, "Projects/Beds/tasks/GARDEN-2 Plant.md"]], []]);
});

test("a canvas that only Obsidian wrote follows the new names, also after Trash", async (t) => {
  const { store, make, card, change, at } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), revision = async (file) => (await store.read(file)).revision;
  const paths = async (folder) => JSON.parse(await read(at("Projects", folder, "boards/Sketch.canvas"))).nodes.map(({ file }) => file);
  await fs.mkdir(at("Projects/Garden/boards"), { recursive: true });
  await fs.writeFile(at("Projects/Garden/boards/Sketch.canvas"), JSON.stringify({ nodes: [{ id: "n1", type: "file", file: "Projects/Garden/tasks/GARDEN-1 Dig.md", x: 0, y: 0, width: 50, height: 50 }], edges: [] }, null, "\t"));
  store.changed();
  await change(dig, { title: "Plant" });
  assert.deepEqual(await paths("Garden"), ["Projects/Garden/tasks/GARDEN-1 Plant.md"]);
  await change(project, { title: "Yard" });
  assert.deepEqual(await paths("Yard"), ["Projects/Yard/tasks/GARDEN-1 Plant.md"]);
  await store.mutate(async () => store.removeRecord(project.id, "project", project.id, await revision(store.file(project.id, "project"))));
  await card(await make("Yard"), "Plant");
  await store.mutate(async () => store.restoreTrash((await store.trash()).find((one) => one.id === project.id).key));
  assert.deepEqual(await paths("Yard 2"), ["Projects/Yard 2/tasks/GARDEN-1 Plant.md"]);
  assert.deepEqual(Object.keys(JSON.parse(await read(at("Projects/Yard 2/boards/Sketch.canvas")))), ["nodes", "edges"]);
});

test("a copy of a board stays a board of its own after new names, a start and the old name of the first board", async (t) => {
  const { root, store, make, card, board, change, rename, at, names } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plan = await board(project, "Plan");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  const file = "Projects/Garden/boards/Roadmap.canvas", check = async (store, text) => assert.equal((await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id).on_disk, file, text);
  await rename("Projects/Garden/boards/Plan.canvas", file);
  await store.snapshot(project.id);
  for (const copy of ["Archive", "Plan"]) await fs.copyFile(at(file), at(`Projects/Garden/boards/${copy}.canvas`));
  store.changed();
  await check(store, "also when a copy has the name that Pencils gave before");
  await change(dig, { title: "Plant" });
  const ids = async () => Promise.all(["Archive", "Plan", "Roadmap"].map(async (name) => JSON.parse(await read(at(`Projects/Garden/boards/${name}.canvas`))).pencils.id));
  assert.deepEqual(await ids(), [plan.id, plan.id, plan.id], "a program can bring a new name before it takes the old file away, so the IDs stay for some minutes");
  store.copyRest = 0;
  await change(dig, { title: "Plant the beds" });
  assert.deepEqual(await ids(), ["Archive", "Plan", plan.id]);
  const fresh = new Store(root);
  t.after(() => fresh.close());
  await fresh.init();
  await check(fresh, "after a start");
  await fresh.giveNames({ old: true });
  assert.deepEqual(await names("Projects/Garden/boards"), ["Archive.canvas", "Plan.canvas", "Project canvas.canvas", "Roadmap.canvas"]);
});

test("a file with the plain ID of a board beside the board with a name from a person: both open", async (t) => {
  const { store, make, board, rename, at } = await vault(t), project = await make("Garden"), plan = await board(project, "Plan"), file = "Projects/Garden/boards/Roadmap.canvas";
  await rename("Projects/Garden/boards/Plan.canvas", file);
  await store.snapshot(project.id);
  await fs.copyFile(at(file), at(`Projects/Garden/boards/${plan.id}.canvas`));
  store.changed();
  const { boards, warnings } = await store.snapshot(project.id), shown = boards.filter(({ title }) => title === "Plan");
  assert.deepEqual([shown.length, new Set(shown.map(({ id }) => id)).size, warnings], [2, 2, []]);
});

test("a project gets another folder while another save gives a name", async (t) => {
  const { store, make, card, at } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), fileNames = store.fileNames.bind(store);
  await card(project, "Plant");
  await store.snapshot(project.id);
  await fs.rm(at("Projects/Garden/tasks/GARDEN-2 Plant.md"));
  await fs.rename(at("Projects/Garden/tasks/GARDEN-1 Dig.md"), at("Projects/Garden/tasks/GARDEN-2 Plant.md"));
  await fs.rename(at("Projects/Garden"), at("Projects/Beds"));
  store.changed(at("Projects/Beds/project.md"));
  store.fileNames = async (...all) => { const one = await fileNames(...all); store.fileNames = fileNames; store.turn++; return one; }; // as `know` does it
  const { tasks, warnings } = await store.snapshot(project.id);
  assert.deepEqual([tasks.map(({ id }) => id), warnings], [[dig.id], []]);
});

test("a new card under the name of a deleted one, added beside the old one on a canvas", async (t) => {
  const { store, make, card, board, change, rename, at } = await vault(t), project = await make("Garden"), old = await card(project, "Dig"), plan = await board(project, "Plan"), file = at("Projects/Garden/boards/Plan.canvas");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: old.id, x: 0, y: 0, w: 200, h: 90 }] });
  await store.mutate(async () => store.removeRecord(project.id, "tasks", old.id, (await store.read(store.file(project.id, "tasks", old.id))).revision));
  const fresh = await card(project, "Dig"), canvas = JSON.parse(await read(file));
  await rename("Projects/Garden/tasks/GARDEN-2 Dig.md", "Projects/Garden/tasks/GARDEN-1 Dig.md"); // the person uses the old name
  canvas.nodes.push({ id: "n2", type: "file", file: "Projects/Garden/tasks/GARDEN-1 Dig.md", x: 0, y: 200, width: 200, height: 90 });
  await fs.writeFile(file, JSON.stringify(canvas, null, "\t"));
  store.changed(file);
  const { nodes } = (await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id);
  assert.ok(JSON.stringify(nodes.find(({ id }) => id === "n2")).includes(fresh.id));
  assert.ok(JSON.stringify(nodes.find(({ id }) => id === "n1")).includes(old.id));
});

test("a damaged canvas does not stop a new name or a file from Trash", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig");
  await fs.mkdir(at("Projects/Garden/boards"), { recursive: true });
  for (const [n, text] of ['{"nodes":null,"x":"Projects/Garden/tasks/GARDEN-1 Dig.md"}', '{"nodes":[null,"Projects/Garden/tasks/GARDEN-1 Dig.md"]}', "null", "{"].entries()) await fs.writeFile(at(`Projects/Garden/boards/${n}.canvas`), text);
  store.changed();
  await change(dig, { title: "Plant" });
  await store.mutate(async () => store.removeRecord(project.id, "tasks", dig.id, (await store.read(store.file(project.id, "tasks", dig.id))).revision));
  await store.mutate(async () => store.restoreTrash((await store.trash())[0].key));
  assert.deepEqual(await names("Projects/Garden/tasks"), ["GARDEN-1 Plant.md"]);
});

test("a person corrects one of two folders with one ID, and nobody says that a file changed", async (t) => {
  const { store, make, at } = await vault(t), project = await make("Garden"), copy = at("Projects/Garden copy");
  await fs.cp(at("Projects/Garden"), copy, { recursive: true });
  assert.equal((await store.list()).warnings.length, 1);
  await fs.writeFile(path.join(copy, "project.md"), (await read(path.join(copy, "project.md"))).replace(project.id, "p-00000009"));
  const { projects, warnings } = await store.list();
  assert.deepEqual([projects.map(({ id }) => id).sort(), warnings], [[project.id, "p-00000009"].sort(), []]);
});

test("a card that a person copied on a canvas stays this card after another program gave its file a new name", async (t) => {
  const { store, make, card, board, change, rename, at } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plan = await board(project, "Plan"), file = at("Projects/Garden/boards/Plan.canvas");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }] });
  const canvas = JSON.parse(await read(file));
  canvas.nodes.push({ ...canvas.nodes[0], id: "n2", y: 200 });
  await fs.writeFile(file, JSON.stringify(canvas, null, "\t"));
  store.changed(file);
  await rename("Projects/Garden/tasks/GARDEN-1 Dig.md", "Projects/Garden/tasks/My digging.md"); // and nothing corrects the canvas
  assert.deepEqual((await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id).nodes.map(({ task }) => task), [dig.id, dig.id]);
});

test("a folder that is no project keeps its name, also with other capitals", async (t) => {
  const { make, at, names } = await vault(t);
  await fs.mkdir(at("Projects/garden"), { recursive: true });
  await make("Garden");
  assert.deepEqual(await names("Projects"), ["Garden 2", "garden"]);
});

test("\"Dig 2\" keeps its name while it has its title, also when the other \"Dig\" is gone", async (t) => {
  const { store, make, document, change, names } = await vault(t), project = await make("Garden"), first = await document(project, "Dig"), second = await document(project, "Dig");
  await store.mutate(async () => store.removeRecord(project.id, "documents", first.id, (await store.read(store.file(project.id, "documents", first.id))).revision));
  await change(second, { body: "More" });
  assert.deepEqual([await names("Projects/Garden/documents"), await store.namePlan()], [["Dig 2.md"], []]);
  await change(second, { title: "Plant" });
  await change(second, { title: "Dig" });
  assert.deepEqual(await names("Projects/Garden/documents"), ["Dig.md"]);
});

test("a path on a canvas finds its card with each form of an accent", async (t) => {
  const { store, make, card, board, change, rename, at } = await vault(t), project = await make("Garden"), tea = await card(project, "Tea"), plan = await board(project, "Plan"), file = at("Projects/Garden/boards/Plan.canvas");
  await change(plan, { nodes: [{ id: "n1", type: "task", task: tea.id, x: 0, y: 0, w: 200, h: 90 }] });
  await rename("Projects/Garden/tasks/GARDEN-1 Tea.md", `Projects/Garden/tasks/${"Café".normalize("NFD")}.md`);
  const canvas = JSON.parse(await read(file));
  canvas.nodes[0].file = `Projects/Garden/tasks/${"Café".normalize("NFC")}.md`;
  await fs.writeFile(file, JSON.stringify(canvas, null, "\t"));
  store.changed(file);
  assert.equal((await store.snapshot(project.id)).boards.find(({ id }) => id === plan.id).nodes[0].task, tea.id);
});

test("Pencils makes a project while the store reads the names for the first time", async (t) => {
  const { store, make, card, board, at, root } = await vault(t), project = await make("Garden"), dig = await card(project, "Dig"), plan = await board(project, "Plan"), other = new Store(root), { folders } = other;
  t.after(() => other.close());
  let times = 0;
  other.folders = async function () {
    const found = await folders.call(this);
    if (!times++) this.know("Projects/p-new00001", "Projects/New"); // it came after this read
    return found;
  };
  const { tasks, boards, warnings } = await other.snapshot(project.id);
  assert.deepEqual([tasks.map(({ id }) => id), boards.map(({ id }) => id).includes(plan.id), warnings, times], [[dig.id], true, [], 2]);
});
