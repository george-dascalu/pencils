// A project is a folder and an organisation is a note. A person can give each of them any name: the ID is in the note (F0.24-80).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { createServer } from "../server/index.js";

async function vault(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-names-")), store = new Store(root);
  store.givesNames = false; // as an older version made the files: each has its ID as its name
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  const organisation = await store.createOrganisation({ title: "Home" });
  const project = await store.createProject({ title: "Garden", organisation: organisation.id });
  const card = await store.mutate(() => store.createTask(project.id, { title: "Buy seeds", body: "First text." }));
  const at = (...parts) => path.join(root, ...parts);
  // Another program, such as Obsidian, gives the folder or the note another name.
  const rename = (from, to) => fs.rename(at(from), at(to));
  return { root, store, organisation, project, card, at, rename, folder: path.relative(root, store.projectDir(project.id)) };
}
const read = (file) => fs.readFile(file, "utf8");

test("a project opens from a folder with any name, and each save goes into that folder", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  for (const name of ["Garden", "Garten & Köche 🌱", "garden. (2027)"]) {
    await rename(path.relative(at(), store.projectDir(project.id)), `Projects/${name}`);
    const { projects, warnings } = await store.list();
    assert.deepEqual([projects.map(({ id }) => id), warnings], [[project.id], []], name);
    const snapshot = await store.snapshot(project.id), now = snapshot.tasks.find(({ id }) => id === card.id);
    assert.deepEqual([snapshot.warnings, now.title], [[], "Buy seeds"]);
    await store.mutate(() => store.updateTask(project.id, card.id, { body: `Text in ${name}`, revision: now.revision }));
    const made = await store.mutate(() => store.createTask(project.id, { title: `New in ${name}` }));
    assert.match(await read(at("Projects", name, "tasks", `${card.id}.md`)), new RegExp(`Text in ${name.replace(/[.()]/g, "\\$&")}`));
    assert.match(await read(at("Projects", name, "tasks", `${made.id}.md`)), /New in/);
    assert.deepEqual(await fs.readdir(at("Projects")), [name], "no second folder");
  }
  assert.notEqual(folder, "Projects/Garden");
});

test("the address of a record has the ID, not the name of the folder, so an open page and a link stay right", async (t) => {
  const { store, organisation, project, card, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  await rename(`Organisations/${organisation.id}.md`, "Organisations/Home.md");
  const { projects: [listed] } = await store.list(), { tasks: [now], boards: [board] } = await store.snapshot(project.id);
  assert.equal(listed.file, `Projects/${project.id}/project.md`);
  assert.equal(listed.place, "Projects/Garden", "where a person finds it");
  assert.equal(now.file, `Projects/${project.id}/tasks/${card.id}.md`);
  assert.equal(board.file, `Projects/${project.id}/boards/${board.id}.canvas`);
  assert.equal((await store.getOrganisation(organisation.id)).file, `Organisations/${organisation.id}.md`);
  assert.equal(store.resolveFile(now.file), store.file(project.id, "tasks", card.id));
  assert.match(store.resolveFile(now.file), /\/Projects\/Garden\/tasks\//);
  assert.match(store.resolveFile(`Organisations/${organisation.id}.md`), /\/Organisations\/Home\.md$/);
});

test("an organisation opens from a note with any name, and its projects stay", async (t) => {
  const { store, organisation, project, at, rename } = await vault(t);
  await rename(`Organisations/${organisation.id}.md`, "Organisations/Our home.md");
  await rename("Organisations/o-default.md", "Organisations/Our organisation.md");
  const { organisations, warnings } = await store.listOrganisations();
  assert.deepEqual([organisations.map(({ id }) => id).sort(), warnings], [["o-default", organisation.id].sort(), []]);
  assert.deepEqual((await store.list(organisation.id)).projects.map(({ id }) => id), [project.id]);
  const now = await store.getOrganisation(organisation.id);
  await store.mutate(() => store.updateOrganisation(organisation.id, { title: "House", revision: now.revision }));
  assert.match(await read(at("Organisations/Our home.md")), /^title: House$/m);
  // A start does not make the first organisation a second time.
  const again = new Store(at());
  await again.init();
  assert.deepEqual((await fs.readdir(at("Organisations"))).sort(), ["Our home.md", "Our organisation.md"]);
});

test("history stays with a card, a project and an organisation through a new name", async (t) => {
  const { store, organisation, project, card, at, rename, folder } = await vault(t);
  const edit = (id, body) => store.mutate(async () => store.updateTask(project.id, id, { body, revision: (await store.read(store.file(project.id, "tasks", id))).revision }));
  await edit(card.id, "Second text.");
  const address = `Projects/${project.id}/tasks/${card.id}.md`, before = (await store.historyPage(address)).versions.length;
  assert.ok(before >= 1);
  await rename(folder, "Projects/Garden");
  await rename(`Organisations/${organisation.id}.md`, "Organisations/Home.md");
  await edit(card.id, "Third text.");
  const { versions } = await store.historyPage(address);
  assert.equal(versions.length, before + 1);
  const first = (await Promise.all(versions.map(({ revision }) => store.historyVersion(address, revision)))).find(({ body }) => body.startsWith("First text."));
  const now = await store.read(store.resolveFile(address));
  await store.mutate(() => store.restoreVersion(address, first.revision, now.revision));
  assert.match(await read(at("Projects/Garden/tasks", `${card.id}.md`)), /First text\./);
  const house = await store.getOrganisation(organisation.id);
  await store.mutate(() => store.updateOrganisation(organisation.id, { title: "House", revision: house.revision }));
  assert.equal((await store.historyPage(house.file)).versions.length, 1);
});

test("a copy of a folder gives an error, and Pencils changes neither of the two", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  await fs.cp(at("Projects/Garden"), at("Projects/Garden copy"), { recursive: true });
  const state = async () => Promise.all(["Garden", "Garden copy"].map((name) => read(at("Projects", name, "tasks", `${card.id}.md`)))), before = await state();
  const { projects, warnings } = await store.list();
  assert.deepEqual(projects, []);
  assert.deepEqual(warnings, ['Projects: "Garden" and "Garden copy" are the same project (Garden). Pencils changes neither. Remove one of them, or move it out of this folder.']);
  await assert.rejects(store.mutate(() => store.createTask(project.id, { title: "Where?" })), { status: 409, message: /"Garden" and "Garden copy" are the same project/ });
  await assert.rejects(store.snapshot(project.id), { status: 409 });
  assert.deepEqual(await state(), before);
  await fs.rm(at("Projects/Garden copy"), { recursive: true });
  store.changed();
  assert.equal((await store.list()).projects.length, 1, "it opens again");
});

test("a copy of the note of an organisation gives an error too", async (t) => {
  const { store, organisation, at } = await vault(t);
  await fs.copyFile(at(`Organisations/${organisation.id}.md`), at("Organisations/Copy.md"));
  const { organisations, warnings } = await store.listOrganisations();
  assert.deepEqual(organisations.map(({ id }) => id), ["o-default"]);
  assert.match(warnings.join("\n"), /^Organisations: "Copy" and "o-\w+" are the same organisation \(Home\)\./);
  await assert.rejects(store.getOrganisation(organisation.id), { status: 409 });
});

test("the name of a folder is never an ID of its own", async (t) => {
  const { store, project, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  await store.list();
  await assert.rejects(async () => store.mutate(() => store.createTask("Garden", { title: "Wrong place" })), { status: 404 });
  assert.equal((await fs.readdir(at("Projects/Garden/tasks"))).length, 1);
  assert.ok(project.id);
});

test("a folder that is no project, and a project without an ID, give a warning with their name", async (t) => {
  const { store, project, at } = await vault(t);
  await fs.mkdir(at("Projects/Old things"));
  await fs.mkdir(at("Projects/No ID"));
  await fs.writeFile(at("Projects/No ID/project.md"), "---\nkind: project\ntitle: No ID\n---\n");
  await fs.writeFile(at("Organisations/My note.md"), "Only text.\n");
  const { projects, warnings } = await store.list();
  assert.deepEqual(projects.map(({ id }) => id), [project.id]);
  assert.equal(warnings.length, 3);
  assert.match(warnings.join("\n"), /^Organisations\/My note\.md: This note has no organisation ID\./m);
  assert.match(warnings.join("\n"), /^No ID: This project has no ID\./m);
  assert.match(warnings.join("\n"), /^Old things: This folder has no project\.md\./m);
});

test("a project.md that nobody can read keeps its project, so the error says what is wrong", async (t) => {
  const { store, project, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  const text = await read(at("Projects/Garden/project.md"));
  await fs.writeFile(at("Projects/Garden/project.md"), text.replace("kind: project", "kind: [project"));
  const again = new Store(at());
  await assert.rejects(again.snapshot(project.id), { status: 422, message: /Invalid YAML in project\.md/ });
  assert.match((await again.list()).warnings.join("\n"), /^Garden: Invalid YAML in project\.md/);
});

test("the running server follows a folder that gets another name in Obsidian", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  const server = createServer(store);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => server.close(done)));
  const call = async (method, url, body) => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json() };
  };
  const before = (await call("GET", `/projects/${project.id}`)).data;
  await rename(folder, "Projects/Garden");
  await new Promise((done) => setTimeout(done, 250)); // the watcher waits 100 ms for more changes
  const { status, data } = await call("PATCH", `/projects/${project.id}/tasks/${card.id}`, { title: "Buy more seeds", revision: before.tasks[0].revision });
  assert.deepEqual([status, data.title], [200, "Buy more seeds"]);
  assert.equal((await call("GET", `/projects/${project.id}/delta?since=${before.version}`)).data.full, true, "an open page reads all again");
  assert.equal((await call("GET", `/history?file=${encodeURIComponent(before.tasks[0].file)}`)).data.versions.length, 1, "with the address from before");
  assert.deepEqual(await fs.readdir(at("Projects")), ["Garden"]);
});

test("a deleted project comes back from Trash, and an old backup restores", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  const old = await store.createBackup(); // the folder has the ID
  await rename(folder, "Projects/Garden");
  const { projects: [{ revision }] } = await store.list();
  await store.mutate(() => store.removeRecord(project.id, "project", null, revision));
  assert.deepEqual((await store.list()).projects, []);
  const [{ key }] = await store.trash();
  await store.mutate(() => store.restoreTrash(key));
  assert.equal((await store.snapshot(project.id)).tasks[0].id, card.id);
  const named = await store.createBackup();
  await store.restoreBackup(old.id);
  assert.deepEqual(await fs.readdir(at("Projects")), [project.id]);
  assert.equal((await store.snapshot(project.id)).tasks[0].id, card.id);
  await store.restoreBackup(named.id);
  assert.equal((await store.snapshot(project.id)).tasks[0].id, card.id);
});

// Obsidian's own Canvas finds a file by its path, so a board on the disk has the name of the folder and never the ID.
const filesOf = async (file) => JSON.parse(await read(file)).nodes.map(({ file }) => file).filter(Boolean);

test("a board on the disk has the real paths, and a page has the addresses", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden & shed");
  const { boards: [board] } = await store.snapshot(project.id), note = `Projects/${project.id}/notes/Plan.md`;
  const nodes = [
    { id: "n-card", type: "task", task: card.id, x: 0, y: 0, w: 200, h: 100 }, { id: "n-image", type: "image", src: "attachments/a-1.png", text: "Gate", x: 300, y: 0, w: 200, h: 100 },
    { id: "n-note", type: "file", file: note, x: 0, y: 300, w: 200, h: 100 }, { id: "n-other", type: "file", file: "Projects/Holiday/Plan.md", x: 300, y: 300, w: 200, h: 100 },
  ];
  await store.mutate(() => store.updateBoard(project.id, board.id, { nodes, revision: board.revision }));
  const disk = at("Projects/Garden & shed/boards", `${board.id}.canvas`);
  assert.deepEqual(await filesOf(disk), [`Projects/Garden & shed/tasks/${card.id}.md`, "Projects/Garden & shed/attachments/a-1.png", "Projects/Garden & shed/notes/Plan.md", "Projects/Holiday/Plan.md"]);
  const shown = async (one = store) => (await one.snapshot(project.id)).boards[0].nodes.map(({ type, task, src, file }) => [type, task || src || file]);
  const right = [["task", card.id], ["image", "attachments/a-1.png"], ["file", note], ["file", "Projects/Holiday/Plan.md"]];
  assert.deepEqual(await shown(), right);
  // A new name that Obsidian did not put into the board: the board still works, and the next save corrects the paths.
  await rename("Projects/Garden & shed", "Projects/Beds");
  store.changed();
  assert.deepEqual(await shown(), right);
  assert.deepEqual(await shown(new Store(at())), right);
  const now = (await store.snapshot(project.id)).boards[0];
  await store.mutate(() => store.updateBoard(project.id, board.id, { title: "Beds", revision: now.revision }));
  assert.deepEqual(await filesOf(at("Projects/Beds/boards", `${board.id}.canvas`)), [`Projects/Beds/tasks/${card.id}.md`, "Projects/Beds/attachments/a-1.png", "Projects/Beds/notes/Plan.md", "Projects/Holiday/Plan.md"]);
});

test("a folder that gets the old name of another project does not take its cards on a board", async (t) => {
  const { store, organisation, project, card, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  const { boards: [board] } = await store.snapshot(project.id);
  await store.mutate(() => store.updateBoard(project.id, board.id, { nodes: [{ id: "n-card", type: "task", task: card.id, x: 0, y: 0, w: 200, h: 100 }], revision: board.revision }));
  await rename("Projects/Garden", "Projects/Beds");
  const other = await store.createProject({ title: "Other garden", organisation: organisation.id });
  await rename(`Projects/${other.id}`, "Projects/Garden");
  store.changed();
  assert.deepEqual((await store.snapshot(project.id)).boards[0].nodes.map(({ type, task }) => [type, task]), [["task", card.id]]);
  assert.match((await filesOf(at("Projects/Beds/boards", `${board.id}.canvas`)))[0], /^Projects\/Garden\/tasks\//);
});

test("an undo on a board works after the folder has another name", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  const { boards: [board] } = await store.snapshot(project.id), note = { id: "n-note", type: "file", file: `Projects/${project.id}/documents/d-1.md`, x: 0, y: 0, w: 200, h: 100 };
  const one = await store.mutate(() => store.updateBoard(project.id, board.id, { nodes: [note], revision: board.revision }));
  const two = await store.mutate(() => store.updateBoard(project.id, board.id, { nodes: [], revision: one.revision }));
  await rename("Projects/Garden", "Projects/Beds");
  store.changed();
  await store.mutate(() => store.undoBoard(project.id, board.id, { operation: two.operations.at(-1).id }, "Ada"));
  assert.deepEqual(await filesOf(at("Projects/Beds/boards", `${board.id}.canvas`)), ["Projects/Beds/documents/d-1.md"]);
  assert.ok(card);
});

test("a board from Obsidian comes in with its cards", async (t) => {
  const { store, project, card, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  const canvas = { nodes: [{ id: "a", type: "file", file: `Projects/Garden/tasks/${card.id}.md`, x: 0, y: 0, width: 200, height: 100 }], edges: [] };
  const made = await store.mutate(() => store.createBoard(project.id, { title: "From Obsidian", canvas }));
  assert.deepEqual(made.nodes.map(({ type, task }) => [type, task]), [["task", card.id]]);
});

test("the notes of a board open and save in a folder with any name", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t);
  await rename(folder, "Projects/Garden");
  await fs.mkdir(at("Projects/Garden/notes"));
  await fs.writeFile(at("Projects/Garden/notes/Plan.md"), `# Plan\nSee [[${card.id}]].\n`);
  const file = `Projects/${project.id}/notes/Plan.md`;
  await store.list();
  assert.deepEqual((await store.canvasNoteChoices(project.id)).map(({ file }) => file), [file]);
  const note = await store.canvasNote(project.id, file);
  await store.mutate(() => store.editCanvasNote(project.id, { file, revision: note.revision, body: "New plan\n" }));
  assert.equal(await read(at("Projects/Garden/notes/Plan.md")), "New plan\n");
  await fs.writeFile(at("Projects/Garden/notes/Plan.md"), `[[${card.id}]]\n`);
  const linked = async () => (await store.canvasBacklinks(project.id, `Projects/${project.id}/tasks/${card.id}.md`)).map((one) => one.file);
  assert.deepEqual(await linked(), [file]);
  await fs.writeFile(at("Projects/Garden/notes/Plan.md"), `[[Projects/Garden/tasks/${card.id}|Seeds]]\n`); // as Obsidian can write it
  assert.deepEqual(await linked(), [file]);
});

// Cards, boards and documents. A person finds a file by its name, so its name can be the title, or anything else.
async function named(t) {
  const all = await vault(t), { store, project, card, rename, folder } = all;
  const { boards: [board] } = await store.snapshot(project.id);
  const document = await store.mutate(() => store.createDocument(project.id, { title: "Brief", body: "# Plan\n" }));
  const nodes = [{ id: "n-card", type: "task", task: card.id, x: 0, y: 0, w: 200, h: 100 }, { id: "n-doc", type: "file", file: document.file, x: 300, y: 0, w: 200, h: 100 }];
  await store.mutate(() => store.updateBoard(project.id, board.id, { nodes, revision: board.revision }));
  await rename(folder, "Projects/Garden");
  await rename(`Projects/Garden/tasks/${card.id}.md`, "Projects/Garden/tasks/Buy seeds 🌱.md");
  await rename(`Projects/Garden/boards/${board.id}.canvas`, "Projects/Garden/boards/Project canvas.canvas");
  await rename(`Projects/Garden/documents/${document.id}.md`, "Projects/Garden/documents/Brief.md");
  store.changed();
  return { ...all, board, document, files: (kind) => fs.readdir(all.at("Projects/Garden", kind)) };
}

test("cards, boards and documents open from files with any name, and each save goes into that file", async (t) => {
  const { store, project, card, board, document, at, files } = await named(t);
  const { tasks: [task], boards: [canvas], documents: [text], warnings } = await store.snapshot(project.id);
  assert.deepEqual([task.id, canvas.id, text.id, warnings], [card.id, board.id, document.id, []]);
  assert.deepEqual([task.file, canvas.file, text.file], [`Projects/${project.id}/tasks/${card.id}.md`, `Projects/${project.id}/boards/${board.id}.canvas`, `Projects/${project.id}/documents/${document.id}.md`]);
  assert.deepEqual([task.place, canvas.place, text.place], ["Projects/Garden/tasks/Buy seeds 🌱.md", "Projects/Garden/boards/Project canvas.canvas", "Projects/Garden/documents/Brief.md"]);
  assert.deepEqual(canvas.nodes.map(({ task, file }) => task || file), [card.id, document.file]);
  await store.mutate(() => store.updateTask(project.id, card.id, { body: "New text.", revision: task.revision }));
  await store.mutate(() => store.updateDocument(project.id, document.id, { body: "New plan.", revision: text.revision }));
  await store.mutate(() => store.updateBoard(project.id, board.id, { title: "Beds", revision: canvas.revision }));
  assert.match(await read(at("Projects/Garden/tasks/Buy seeds 🌱.md")), /New text\./);
  assert.match(await read(at("Projects/Garden/documents/Brief.md")), /New plan\./);
  assert.deepEqual(await filesOf(at("Projects/Garden/boards/Project canvas.canvas")), ["Projects/Garden/tasks/Buy seeds 🌱.md", "Projects/Garden/documents/Brief.md"]);
  assert.deepEqual([await files("tasks"), await files("documents"), await files("boards")], [["Buy seeds 🌱.md"], ["Brief.md"], ["Project canvas.canvas"]]);
  const again = await new Store(at()).snapshot(project.id);
  assert.deepEqual([again.tasks[0].body, again.boards[0].title, again.documents[0].body, again.warnings], ["New text.\n", "Beds", "New plan.", []].map((value, i) => i === 0 ? again.tasks[0].body : value));
  assert.match(again.tasks[0].body, /^New text\./);
});

test("a board keeps its card when the file of the card gets another name, and another card its old one", async (t) => {
  const { store, project, card, board, at, rename } = await named(t);
  const shown = async (one = store) => (await one.snapshot(project.id)).boards[0].nodes[0].task;
  const { boards: [{ revision }] } = await store.snapshot(project.id);
  await store.mutate(() => store.updateBoard(project.id, board.id, { title: "Beds", revision }));
  await rename("Projects/Garden/tasks/Buy seeds 🌱.md", "Projects/Garden/tasks/Order seeds.md"); // the board still has the old path
  const other = await store.mutate(() => store.createTask(project.id, { title: "Another card" }));
  await rename(path.relative(at(), store.file(project.id, "tasks", other.id)), "Projects/Garden/tasks/Buy seeds 🌱.md");
  store.changed();
  assert.equal(await shown(), card.id);
  assert.equal(await shown(new Store(at())), card.id);
});

test("the revision of a board does not depend on the names of the files", async (t) => {
  const { store, project, card, board, rename } = await named(t);
  const now = async () => (await store.snapshot(project.id)).boards[0];
  await store.mutate(async () => store.updateBoard(project.id, board.id, { title: "Beds", revision: (await now()).revision }));
  const { revision } = await now();
  const rewritten = async () => { await store.mutate(() => store.repath(store.file(project.id, "boards", board.id))); return (await now()).revision; };
  await rename("Projects/Garden/tasks/Buy seeds 🌱.md", "Projects/Garden/tasks/Order seeds.md");
  store.changed();
  assert.equal(await rewritten(), revision);
  assert.equal((await filesOf(store.file(project.id, "boards", board.id)))[0], "Projects/Garden/tasks/Order seeds.md");
  await rename("Projects/Garden/tasks/Order seeds.md", `Projects/Garden/tasks/${card.id}.md`);
  await rename("Projects/Garden/documents/Brief.md", `Projects/Garden/documents/${(await now()).nodes[1].file.split("/").pop()}`);
  await rename("Projects/Garden", `Projects/${project.id}`);
  store.changed();
  assert.equal(await rewritten(), revision, "also with the ID as the name of each");
  assert.doesNotMatch(await read(store.file(project.id, "boards", board.id)), /"place"|"files"/);
});

test("a copy of a card in Obsidian gives a warning, and the card still works", async (t) => {
  const { store, project, card, at } = await named(t);
  const file = at("Projects/Garden/tasks/Buy seeds 🌱.md"), copy = at("Projects/Garden/tasks/Buy seeds 🌱 1.md");
  await fs.writeFile(file, (await read(file)).replace(/^saved_as: .*$/m, "saved_as: Buy seeds 🌱")); // the name that Pencils gave
  await fs.copyFile(file, copy);
  store.changed();
  const before = await read(copy), { tasks, warnings } = await store.snapshot(project.id);
  assert.deepEqual(tasks.map(({ id }) => id), [card.id]);
  assert.deepEqual(warnings, ['tasks/Buy seeds 🌱 1.md: This is a copy of "Buy seeds 🌱". Pencils does not use it. Remove it, or move it out of this folder.']);
  await store.mutate(() => store.updateTask(project.id, card.id, { title: "Order seeds", revision: tasks[0].revision }));
  assert.equal(await read(copy), before);
});

test("two files that can both be the card give an error, and Pencils changes neither", async (t) => {
  const { store, project, card, at } = await named(t);
  const files = ["Buy seeds 🌱", "Seeds to buy"].map((name) => at("Projects/Garden/tasks", `${name}.md`));
  await fs.copyFile(...files);
  store.changed();
  const before = await Promise.all(files.map(read)), { tasks, warnings } = await store.snapshot(project.id);
  assert.deepEqual(tasks, []);
  assert.deepEqual(warnings, ['tasks: "Buy seeds 🌱" and "Seeds to buy" are the same card (Buy seeds). Pencils changes neither. Remove one of them, or move it out of this folder.']);
  await assert.rejects(store.mutate(() => store.updateTask(project.id, card.id, { title: "Which?", revision: "x" })), { status: 409, message: /are the same card/ });
  assert.deepEqual(await Promise.all(files.map(read)), before);
});

test("a second file with the ID as its name goes away, and the card opens again", async (t) => {
  const { store, project, card, at, rename, folder } = await vault(t), old = `${folder}/tasks/${card.id}.md`, text = await read(at(old));
  await rename(old, `${folder}/tasks/Buy seeds.md`);
  await fs.writeFile(at(folder, "tasks/Buy seeds.md"), text.replace(/saved_as: .*/, "saved_as: Buy seeds"));
  await fs.writeFile(at(old), text);
  store.changed();
  assert.match((await store.snapshot(project.id)).warnings.join(), /are the same card/);
  await fs.rm(at(old));
  store.changed(at(old));
  const { tasks, warnings } = await store.snapshot(project.id);
  assert.deepEqual([tasks.map(({ id }) => id), warnings], [[card.id], []]);
});

test("the name of a file is never an ID of its own", async (t) => {
  const { store, project, rename } = await named(t);
  await rename("Projects/Garden/documents/Brief.md", "Projects/Garden/documents/Letter.md");
  store.changed();
  await store.list();
  assert.throws(() => store.file(project.id, "documents", "Letter"), { status: 404 });
});

test("history, Trash and a change from outside work for a card with any file name", async (t) => {
  const { store, project, card, at } = await named(t);
  store.watch();
  const { tasks: [now], version } = await store.snapshot(project.id), file = at("Projects/Garden/tasks/Buy seeds 🌱.md");
  const saved = await store.mutate(() => store.updateTask(project.id, card.id, { body: "Second text.", revision: now.revision }));
  assert.equal((await store.historyPage(now.file)).versions.length, 1);
  await new Promise((done) => setTimeout(done, 250));
  const { version: then } = await store.snapshot(project.id);
  assert.ok(then > version);
  await fs.writeFile(file, (await read(file)).replace("Second text.", "From Obsidian."));
  await new Promise((done) => setTimeout(done, 250));
  const delta = await store.delta(project.id, then);
  assert.deepEqual([delta.full, delta.records?.map(({ value }) => [value.id, value.body.trim()])], [false, [[card.id, "From Obsidian."]]], "only this card is read again");
  const { tasks: [late] } = await store.snapshot(project.id);
  assert.notEqual(late.revision, saved.revision);
  await store.mutate(() => store.removeRecord(project.id, "tasks", card.id, late.revision));
  const gone = await store.snapshot(project.id);
  assert.deepEqual([gone.tasks, gone.taskAvailability[card.id].status, gone.warnings], [[], "deleted", []]);
  const [{ key }] = await store.trash();
  await store.mutate(() => store.restoreTrash(key));
  assert.equal((await store.snapshot(project.id)).tasks[0].body.trim(), "From Obsidian.");
});

test("a copy of a board in Obsidian is a board of its own", async (t) => {
  const { store, project, board, at, files } = await named(t);
  await fs.copyFile(at("Projects/Garden/boards/Project canvas.canvas"), at("Projects/Garden/boards/Project canvas 1.canvas"));
  store.changed();
  const { boards, warnings } = await store.snapshot(project.id);
  assert.deepEqual([boards.length, new Set(boards.map(({ id }) => id)).size, warnings], [2, 2, []]);
  assert.ok(boards.some(({ id }) => id === board.id));
  const copy = boards.find(({ id }) => id !== board.id);
  await store.mutate(() => store.updateBoard(project.id, copy.id, { title: "The copy", revision: copy.revision }));
  assert.equal(JSON.parse(await read(at(copy.place))).pencils.title, "The copy");
  assert.equal((await store.snapshot(project.id)).boards.find(({ id }) => id === board.id).title, "Project canvas");
  assert.equal((await files("boards")).length, 2);
});
