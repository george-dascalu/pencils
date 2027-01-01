// Names of files that are hard to follow: a restored backup, unusual IDs, two files of one record, accents and folders (F0.24-81).
import test from "node:test";
import assert from "node:assert/strict";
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
  await swap("tasks", "Dig.md", "Plant.md");
  await swap("boards", "Plan.canvas", "Sketch.canvas");
  store.changed(); // the watcher that reports no file
  const { tasks, boards, warnings } = await store.snapshot(project.id), places = Object.fromEntries([...tasks, ...boards].map(({ id, on_disk: place }) => [id, path.basename(place)]));
  assert.deepEqual([places[dig.id], places[plant.id], places[plan.id], places[sketch.id], warnings], ["Plant.md", "Dig.md", "Sketch.canvas", "Plan.canvas", []]);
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
  await fs.rename(at("Projects/Garden/tasks/Shirts.md"), at("Projects/Garden/tasks/t-shirt.md"));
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
  const old = [await read(at("Projects/Garden/tasks/Dig.md")), (await read(at("Projects/Garden/documents/Brief.md"))).replace(/^saved_as: .*\n/m, "")];
  await rename("Projects/Garden/tasks/Dig.md", "Projects/Garden/tasks/Mine.md");
  await rename("Projects/Garden/documents/Brief.md", "Projects/Garden/documents/My brief.md");
  await change(one, { body: "New text" });
  await change(two, { body: "New text" });
  const files = ["tasks/Dig.md", `documents/${two.id}.md`].map((name) => at("Projects/Garden", name));
  for (const [i, file] of files.entries()) { await fs.writeFile(file, old[i]); store.changed(file); }
  const { tasks, documents, warnings } = await store.snapshot(project.id);
  assert.deepEqual([tasks, documents], [[], []]);
  assert.match(warnings.join("\n"), /tasks: "Dig" and "Mine" are the same card/);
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
  await rename("Projects/Garden/tasks/Dig.md", "Projects/Garden/tasks/Mine.md");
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
  await rename("Projects/Budget/tasks/Report.md", "Projects/Budget/tasks/Report 2026.md");
  await rename("Projects/Budget", "Projects/Budget 2027");
  await store.list();
  await change(one, { title: "Yearly report" });
  await change(project, { title: "Money" });
  assert.deepEqual([await names("Projects"), await names("Projects/Budget 2027/tasks")], [["Budget 2027"], ["Report 2026.md"]]);
});

test("two names that differ only in the form of an accent are two records", async (t) => {
  const { store, make, card, change, rename, at } = await vault(t), project = await make("Garden"), one = await card(project, "One", { body: "First" }), two = await card(project, "Two", { body: "Second" });
  const composed = "Caf\u00e9", parts = "Cafe\u0301";
  await rename("Projects/Garden/tasks/One.md", `Projects/Garden/tasks/${composed}.md`);
  await rename("Projects/Garden/tasks/Two.md", `Projects/Garden/tasks/${parts}.md`);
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
  await fs.rename(at("Projects/Garden/tasks/Dig.md"), at("Projects/Garden/tasks/2026/Dig.md"));
  store.changed();
  assert.deepEqual((await store.snapshot(project.id)).warnings, ["tasks/2026: Pencils does not read a folder in this folder. Move its files up."]);
});

test("Trash keeps the name that a person gave", async (t) => {
  const { store, make, card, board, rename, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig"), two = await card(project, "Plant"), plan = await board(project, "Plan");
  await rename("Projects/Garden/tasks/Dig.md", "Projects/Garden/tasks/My name.md");
  await rename("Projects/Garden/boards/Plan.canvas", "Projects/Garden/boards/My plan.canvas");
  await store.list();
  await store.mutate(async () => store.deleteTask(project.id, one.id, (await store.read(store.file(project.id, "tasks", one.id))).revision));
  for (const [kind, id] of [["tasks", two.id], ["boards", plan.id]]) await store.mutate(async () => store.removeRecord(project.id, kind, id, (await store.read(store.file(project.id, kind, id))).revision));
  const trash = await store.trash();
  assert.deepEqual(trash.map(({ id }) => id).sort(), [one.id, two.id, plan.id].sort());
  for (const { key } of trash) await store.mutate(() => store.restoreTrash(key));
  assert.deepEqual([await names("Projects/Garden/tasks"), (await names("Projects/Garden/boards")).includes("My plan.canvas")], [["My name.md", "Plant.md"], true]);
});

test("a link or a folder that looks like a board does not stop a new title", async (t) => {
  const { store, make, card, change, at, names } = await vault(t), project = await make("Garden"), one = await card(project, "Dig");
  await fs.symlink("/nonexistent/x.canvas", at("Projects/Garden/boards/Link.canvas"));
  await fs.mkdir(at("Projects/Garden/boards/Old.canvas"));
  store.changed();
  await change(one, { title: "Plant" });
  assert.deepEqual(await names("Projects/Garden/tasks"), ["Plant.md"]);
});

test("a file that appears under the new name at the last moment stays, and the save goes back", async (t) => {
  const { store, make, card, change, at } = await vault(t), project = await make("Garden"), one = await card(project, "Dig", { body: "Text" });
  const persist = store.journal.persist.bind(store.journal);
  store.journal.persist = async (record) => {
    await persist(record);
    if (store.journal.active?.moves.length) await fs.writeFile(at("Projects/Garden/tasks/Plant.md"), "A note of the person");
  };
  await assert.rejects(change(one, { title: "Plant" }), { status: 409 });
  assert.equal(await read(at("Projects/Garden/tasks/Plant.md")), "A note of the person");
  assert.match(await read(at("Projects/Garden/tasks/Dig.md")), /^title: Dig$/m);
});

test("a property of a person with the name `place` stays as it is", async (t) => {
  const { store, make, document, at } = await vault(t), project = await make("Garden"), one = await document(project, "Trip"), file = at("Projects/Garden/documents/Trip.md");
  await fs.writeFile(file, (await read(file)).replace("title: Trip", "title: Trip\nplace: Berlin"));
  store.changed(file);
  assert.equal((await store.getDocument(project.id, one.id)).place, "Berlin");
});
