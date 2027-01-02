// One project in two programs: the app opens the folder of Pencils in an Obsidian vault as a second place for projects.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { VaultStore } from "../server/vault-store.js";
import { lineReader } from "../server/card-line.js";
import { SavingLock } from "../server/saving-lock.js";
import { Problem } from "../server/problem.js";
import { FORMAT, HOME, homeNote } from "../server/home-note.js";
import { RULES, withFolder } from "../server/vault-folder.js";
import { createServer } from "../server/http/application.js";
import { onDisk } from "./on-disk.js";
import { plugin, setUp } from "./two-programs.js";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (work) => { for (let n = 0; n < 100; n++) { if (await work()) return; await wait(20); } assert.fail("It did not come"); };
const exists = (file) => fs.stat(file).then(() => true, () => false);

// The page of the app can show a half save of Obsidian. The app takes it back first, so the first save of the page can get a 409.
const twice = (save) => save().catch((error) => { assert.equal(error.status, 409); return save(); });
const titles = async (store) => (await store.list()).projects.map(({ title }) => title);

test("the app shows the projects of both places, and a change goes into the files of the vault", async (t) => {
  const { store, desk, garden, dig, own, disk } = await setUp(t);
  assert.deepEqual(await store.list().then(({ warnings }) => warnings), []);
  assert.deepEqual(await titles(store), ["Garden", "House"]);
  const card = (await store.snapshot(garden.id)).tasks[0];
  await store.mutate(() => store.updateTask(garden.id, dig.id, { priority: "high", revision: card.revision }), { project: garden.id });
  assert.match(await fs.readFile(disk("Projects", garden.id, "tasks", `${dig.id}.md`), "utf8"), /^priority: high$/m);
  assert.equal((await desk.children(garden.id, "tasks")).items[0].priority, "high");
  assert.equal((await store.snapshot(own.id)).tasks[0].title, "Paint the door");
});

test("a card that the app makes gets the next number, and the plugin gives its file the name", async (t) => {
  const { store, desk, garden, dig, folder } = await setUp(t);
  const made = await store.mutate(() => store.createTask(garden.id, { title: "Buy seeds" }), { project: garden.id });
  assert.equal(made.number, dig.number + 1);
  const cards = path.dirname(onDisk(folder, "Projects", garden.id, "tasks", `${dig.id}.md`));
  assert.ok(await exists(path.join(cards, `${made.id}.md`)));
  desk.stale = true; // Obsidian tells the plugin
  desk.distrust();
  await desk.tidy();
  assert.ok(await exists(path.join(cards, "GARDEN-2 Buy seeds.md")));
  // The app saves the same card at once, before its watcher knows the new name.
  const now = await store.mutate(async () => { const { revision } = await store.getTask?.(garden.id, made.id) ?? await store.read(store.file(garden.id, "tasks", made.id)); return store.updateTask(garden.id, made.id, { priority: "low", revision }); }, { project: garden.id });
  assert.equal(now.priority, "low");
  assert.deepEqual((await fs.readdir(cards)).sort(), ["GARDEN-1 Dig the beds.md", "GARDEN-2 Buy seeds.md"]);
  assert.equal((await desk.read(desk.register(garden.id))).data.tasks[made.id], made.number);
});

test("a line of text goes into a tracker of the folder", async (t) => {
  const { store, desk, garden } = await setUp(t), rain = await store.mutate(() => store.createTask(garden.id, { title: "Rain 2026", type: "tracker", log: ["Rain: mm"], show: "total" }));
  const { entry } = lineReader([await store.list().then(({ projects }) => projects.find(({ id }) => id === garden.id))], garden.id, (await store.children(garden.id, "tasks")).items)("Rain: 5 mm", new Date(2027, 0, 1, 7));
  const made = await store.mutate(() => store.logLine(garden.id, entry, true));
  assert.deepEqual([rain.title, made.title, (await desk.children(garden.id, "tasks")).items.find(({ id }) => id === made.id).body], ["Rain 2026", "Rain 2027", "- 2027-01-01 07:00 5 mm\n"]);
});

test("the app finds a card at once after the plugin gave its file another name", async (t) => {
  const { store, desk, garden, dig, disk } = await setUp(t);
  const server = createServer(store);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const ask = async (method, address, body) => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/projects/${garden.id}${address}`, { method, ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: answer.status, data: await answer.json() };
  };
  const card = (await store.snapshot(garden.id)).tasks[0], rename = async (title) => desk.mutate(async () => desk.updateProject(garden.id, { title, revision: (await desk.read(desk.file(garden.id, "project"))).revision }));
  await desk.mutate(() => desk.updateTask(garden.id, dig.id, { title: "Dig deep", revision: card.revision }));
  assert.match(disk("Projects", garden.id, "tasks", `${dig.id}.md`), /Dig deep\.md$/);
  const now = await ask("GET", `/tasks/${dig.id}`);
  assert.equal(now.data.title, "Dig deep");
  await rename("Yard");
  assert.equal((await ask("GET", "")).data.project.title, "Yard");
  await rename("Park");
  const saved = await ask("PATCH", `/tasks/${dig.id}`, { priority: "high", revision: now.data.revision });
  assert.equal(saved.data.priority, "high");
  assert.equal((await ask("GET", "/tasks/t-12345678")).status, 404);
});

test("a card that gets another name while the app reads the list stays in the list", async (t) => {
  const { store, garden, dig, disk } = await setUp(t), inner = store.of(garden.id), file = inner.file(garden.id, "tasks", dig.id), read = inner.read.bind(inner);
  let renamed = false;
  inner.read = async (one) => {
    if (one === file && !renamed) { renamed = true; await fs.rename(file, path.join(path.dirname(file), "Dig deeper.md")); }
    return read(one);
  };
  inner.changed(null);
  const { tasks, warnings } = await store.snapshot(garden.id);
  assert.equal(renamed, true);
  assert.deepEqual([tasks.map(({ id }) => id), warnings], [[dig.id], []]);
});

test("a name that goes away while the app reads the names is free for another card", async (t) => {
  const { store, garden, dig, disk } = await setUp(t), inner = store.of(garden.id), water = await store.mutate(() => store.createTask(garden.id, { title: "Water" }), { project: garden.id });
  const old = inner.file(garden.id, "tasks", dig.id), other = inner.file(garden.id, "tasks", water.id), identify = inner.identify.bind(inner);
  inner.identify = async (file) => {
    if (file === old) { inner.identify = identify; await fs.rename(old, path.join(path.dirname(old), "Dig deeper.md")); }
    return identify(file);
  };
  await fs.appendFile(old, "More\n"); // the app reads only the names of files that changed
  await inner.lookAgain();
  assert.equal(inner.identify, identify);
  await fs.rename(other, old);
  const { tasks, warnings } = await store.snapshot(garden.id);
  assert.deepEqual([tasks.map(({ id }) => id).sort(), warnings], [[dig.id, water.id].sort(), []]);
});

test("two cards that changed names stay in the list before the app hears of it", async (t) => {
  const { store, desk, garden, dig } = await setUp(t), inner = store.of(garden.id), water = await desk.mutate(() => desk.createTask(garden.id, { title: "Water" }));
  await store.snapshot(garden.id);
  const [one, two] = [dig, water].map(({ id }) => inner.file(garden.id, "tasks", id));
  await fs.rename(one, `${one}.tmp`);
  await fs.rename(two, one);
  await fs.rename(`${one}.tmp`, two);
  const { tasks, warnings } = await store.snapshot(garden.id);
  assert.deepEqual([tasks.map(({ id }) => id).sort(), warnings], [[dig.id, water.id].sort(), []]);
});

for (const last of ["documents", "boards"]) test(`a project whose folder gets another name while the app reads its ${last} shows no empty list`, async (t) => {
  const { store, garden } = await setUp(t), inner = store.of(garden.id), children = inner.children, server = createServer(store), done = [];
  await store.mutate(() => store.createDocument(garden.id, { title: "Plan" }), { project: garden.id });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  inner.children = async function (...all) {
    if (all[1] === last) {
      await until(() => done.length === 2); // the two other lists are read
      inner.children = children;
      const dir = inner.projectDir(garden.id);
      await fs.rename(dir, path.join(path.dirname(dir), "Yard"));
    }
    const value = await children.apply(inner, all);
    done.push(all[1]);
    return value;
  };
  const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/projects/${garden.id}`), { documents, boards, warnings } = await answer.json();
  assert.equal(inner.children, children);
  assert.deepEqual([answer.status, documents?.map(({ title }) => title), boards?.length, warnings], [200, ["Plan"], 1, []]);
});

test("a board that gets another name while the app reads the list stays in the list", async (t) => {
  const { store, garden } = await setUp(t), inner = store.of(garden.id), summary = inner.summary;
  const [before] = (await store.snapshot(garden.id)).boards;
  inner.changed(null);
  inner.summary = async (project, file) => {
    inner.summary = summary;
    await fs.rename(file, path.join(path.dirname(file), "Another name.canvas"));
    return summary.call(inner, project, file);
  };
  const { boards, warnings } = await store.snapshot(garden.id);
  assert.equal(inner.summary, summary);
  assert.deepEqual([boards.map(({ id }) => id), warnings], [[before.id], []]);
});

test("Home shows all projects when one folder gets another name while the app reads them", async (t) => {
  const { store, garden } = await setUp(t), inner = store.of(garden.id), children = inner.children, server = createServer(store);
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  inner.children = async (...all) => {
    inner.children = children;
    const dir = inner.projectDir(garden.id);
    await fs.rename(dir, path.join(path.dirname(dir), "Yard"));
    return children.apply(inner, all);
  };
  const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/overview`), { error, projects } = await answer.json();
  assert.equal(inner.children, children);
  assert.deepEqual([answer.status, error, projects?.length], [200, undefined, 2]);
});

test("a note without an ID does not make the app look at all names for each list", async (t) => {
  const { store, garden, dig } = await setUp(t), inner = store.of(garden.id), look = inner.look;
  await fs.writeFile(path.join(path.dirname(inner.file(garden.id, "tasks", dig.id)), "Idea.md"), "---\ntags: [x]\n---\nAn idea\n");
  await store.snapshot(garden.id);
  let looks = 0;
  inner.look = function () { looks++; return look.call(this); };
  const { tasks } = await store.snapshot(garden.id);
  assert.deepEqual([tasks.map(({ id }) => id), looks], [[dig.id], 0]);
});

test("a change in Obsidian comes to the open page as a small change", async (t) => {
  const { store, garden, dig, disk } = await setUp(t);
  store.watch();
  await store.snapshot(garden.id);
  const since = store.version, file = disk("Projects", garden.id, "tasks", `${dig.id}.md`), heard = [];
  store.events.on("change", (version, { project } = {}) => heard.push(project));
  await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace("priority: medium", "priority: urgent"));
  await until(() => heard.includes(garden.id));
  const delta = await store.delta(garden.id, since);
  assert.equal(delta.full, false);
  assert.equal(delta.records[0].value.priority, "urgent");
});

test("the project of the folder shows once, also with an old copy on the server", async (t) => {
  const { vault, folder, garden, dig, app } = await setUp(t, { open: false });
  await fs.cp(onDisk(folder, "Projects", garden.id), path.join(vault, "Projects", garden.id), { recursive: true });
  const copy = path.join(vault, "Projects", garden.id, "project.md");
  await fs.writeFile(copy, (await fs.readFile(copy, "utf8")).replace("title: Garden", "title: Old garden"));
  const store = app();
  await store.init();
  assert.deepEqual(await titles(store), ["Garden", "House"]);
  const { revision } = (await store.snapshot(garden.id)).tasks[0];
  await store.mutate(() => store.updateTask(garden.id, dig.id, { title: "Dig deep", revision }), { project: garden.id });
  assert.match(await fs.readFile(onDisk(vault, "Projects", garden.id, "tasks", `${dig.id}.md`), "utf8"), /^title: Dig the beds$/m);
});

test("without the folder the app says so, shows no empty project and makes no file there", async (t) => {
  const { store, root, garden, own, paint, app } = await setUp(t);
  await store.list();
  await fs.rename(path.join(root, "obsidian"), path.join(root, "away"));
  await store.ready();
  const { projects, warnings } = await store.list();
  assert.deepEqual(projects.map(({ title }) => title), ["House"]);
  assert.match(warnings.join(), /folder .*Pencils.* is not there/);
  await assert.rejects(async () => store.snapshot(garden.id), { status: 503 });
  await assert.rejects(store.mutate(() => store.createTask(garden.id, { title: "Lost?" }), { project: garden.id }), { status: 503 });
  await store.mutate(() => store.updateTask(own.id, paint.id, { priority: "high", revision: paint.revision }), { project: own.id });
  await store.mutate(() => store.createProject({ title: "Boat" }));

  const again = app(); // a start without the disk
  await again.init();
  assert.deepEqual(await titles(again), ["Boat", "House"]);
  await assert.rejects(async () => again.snapshot(garden.id), { status: 503 });
  assert.equal(await exists(path.join(root, "obsidian")), false);

  await fs.rename(path.join(root, "away"), path.join(root, "obsidian"));
  for (const one of [store, again]) { await one.ready(); assert.deepEqual(await titles(one), ["Boat", "Garden", "House"]); await one.mutate(() => {}); }
  await again.mutate(() => again.createTask(garden.id, { title: "Back" }), { project: garden.id });
});

test("an empty folder in place of the disk gets no file", async (t) => {
  const { root, folder, garden, app } = await setUp(t, { open: false }), first = app();
  await first.init();
  await first.mutate(() => {});
  await fs.rename(path.join(root, "obsidian"), path.join(root, "away"));
  await fs.mkdir(folder, { recursive: true }); // as Docker makes it
  const store = app();
  await store.init();
  assert.deepEqual(await titles(store), ["House"]);
  await assert.rejects(store.mutate(() => store.createTask(garden.id, { title: "Lost?" }), { project: garden.id }), { status: 503 });
  await store.mutate(() => store.createProject({ title: "Boat" }));
  assert.deepEqual(await fs.readdir(folder), []);
});

test("with an old plugin, or with files of a newer version, the app only shows the projects", async (t) => {
  for (const [options, reason] of [[{ lock: false }, /Update the Pencils plugin/], [{ format: 99 }, /newer version/]]) {
    const { store, folder, garden, dig, own } = await setUp(t, options);
    assert.deepEqual(await titles(store), ["Garden", "House"]);
    assert.match((await store.list()).warnings.join(), reason);
    await assert.rejects(store.mutate(() => store.updateTask(garden.id, dig.id, { title: "No", revision: dig.revision }), { project: garden.id }), { status: 403, message: reason });
    await store.mutate(() => store.updateProject(own.id, { title: "House 2", revision: own.revision }), { project: own.id });
    await store.mutate(() => store.createProject({ title: "Boat" }));
    assert.equal(await exists(path.join(folder, ".pencils-server")), false);
    if (options.format) continue;
    await fs.writeFile(path.join(folder, ".pencils", "saving.last"), "plugin"); // the new plugin started
    await store.ready();
    assert.deepEqual((await store.list()).warnings, []);
    await store.mutate(() => store.createTask(garden.id, { title: "Now it can" }), { project: garden.id });
  }
});

test("a card with one time waits for the plugin that can read it", async (t) => {
  const { store, folder, garden, dig } = await setUp(t, { format: 2 }), note = path.join(folder, HOME);
  const at = (time, revision) => store.mutate(() => store.updateTask(garden.id, dig.id, { start: "2027-01-03", due: "2027-01-03", start_time: "15:45", due_time: time, revision }), { project: garden.id });
  await assert.rejects(at("15:45", dig.revision), { status: 400, message: /restart Obsidian and open Pencils/ });
  let hour = await at("16:45", dig.revision);
  await fs.writeFile(note, (await fs.readFile(note, "utf8")).replace("format: 2", `format: ${FORMAT}`)); // the new plugin started on the home device
  let one = await at("15:45", hour.revision);
  assert.equal(one.due_time, "15:45");
  // The note is empty for a moment while Obsidian writes it: what the home device can read stays.
  await fs.writeFile(note, "");
  one = await at("16:00", one.revision);
  one = await at("15:45", one.revision);
  // An older plugin is the home device again: this card is there already, so all its other fields save.
  await fs.writeFile(note, homeNote("0f0f0f0f-0000-4000-8000-000000000001", "Desk").replace(`format: ${FORMAT}`, "format: 2"));
  one = await store.mutate(() => store.updateTask(garden.id, dig.id, { priority: "high", revision: one.revision }), { project: garden.id });
  assert.deepEqual([one.priority, one.due_time], ["high", "15:45"]);
  // The next card of a repeat is not the choice of a person, so a done card stays possible.
  one = await store.mutate(() => store.updateTask(garden.id, dig.id, { recurrence: { interval: 1, unit: "week" }, revision: one.revision }), { project: garden.id });
  one = await store.mutate(() => store.updateTask(garden.id, dig.id, { status: "done", revision: one.revision }), { project: garden.id });
  const next = (await store.children(garden.id, "tasks")).items.find(({ recurrence_source }) => recurrence_source === dig.id);
  assert.deepEqual([one.status, next.start, next.start_time, next.due, next.due_time], ["done", "2027-01-10", "15:45", "2027-01-10", "15:45"]);
  const later = await store.mutate(() => store.updateTask(garden.id, next.id, { due_time: "16:45", revision: next.revision }), { project: garden.id });
  await assert.rejects(store.mutate(() => store.updateTask(garden.id, next.id, { due_time: "15:45", revision: later.revision }), { project: garden.id }), { status: 400 });
  hour = await at("16:45", one.revision);
  await assert.rejects(at("15:45", hour.revision), { status: 400 });
});

test("a project note with a wrong list of data sources saves, also with an older plugin", async (t) => {
  const { store, garden, disk } = await setUp(t, { format: 2 }), file = disk("Projects", garden.id, "project.md");
  for (const [n, wrong] of ["data_sources: Jira", "data_sources:\n  -\n  - Jira"].entries()) {
    await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(/^data_sources:.*\n(?: .*\n)*/m, "").replace(/^---\n/, `---\n${wrong}\n`));
    const place = store.of(garden.id), { data, markdown, revision } = await place.read(place.file(garden.id, "project"));
    assert.equal((await store.mutate(async () => { await place.write(place.file(garden.id, "project"), { ...data, title: `Garden ${n}` }, markdown, { data, markdown, revision }); return place.read(place.file(garden.id, "project")); }, { project: garden.id })).data.title, `Garden ${n}`);
  }
});

test("a stop of the app in a save leaves whole notes, and the plugin does not touch that save", async (t) => {
  const { store, desk, app, garden, dig, disk, folder } = await setUp(t);
  const file = disk("Projects", garden.id, "tasks", `${dig.id}.md`), before = await fs.readFile(file, "utf8"), place = store.of(garden.id);
  const never = new Promise(() => {});
  await store.mutate(() => {}); // the work of the start is complete
  place.mutate(async () => { await place.updateTask(garden.id, dig.id, { title: "Half", revision: dig.revision }); store.close(); clearInterval(place.saving.beat); await never; });
  await until(async () => (await fs.readFile(file, "utf8")) !== before);
  assert.equal((await fs.readdir(path.join(folder, ".pencils", "journal"))).length, 0);
  desk.saving.patience = 300;
  const later = desk.mutate(() => desk.createTask(garden.id, { title: "From the desk" }));
  place.journal.handle.close(); // the process is gone, and its lock of the kernel with it
  const again = app();
  await again.init();
  await later;
  assert.equal(await fs.readFile(file, "utf8"), before);
  assert.deepEqual(await fs.readdir(path.join(folder, ".pencils-server", "journal")), []);
});

// The plugin stops at one moment of a save that gives a file its new name. The app saves before Obsidian starts again.
for (const moment of ["before", "after"]) for (const same of [true, false]) test(`a stop of Obsidian ${moment} a rename: the save of the app in ${same ? "that" : "another"} card stays, and no card has two files`, async (t) => {
  const { store, desk, garden, dig, folder } = await setUp(t), id = garden.id, { journal } = desk, move = journal.move.bind(journal), inner = store.of(id);
  const water = await desk.mutate(() => desk.createTask(id, { title: "Water" })), now = async (one, card) => { one.changed(null); return (await one.snapshot(id)).tasks.find((task) => task.id === card); };
  const stopped = new Promise((done) => { journal.move = async (...files) => { if (moment === "after") await move(...files); done(); await new Promise(() => {}); }; });
  desk.mutate(async () => desk.updateTask(id, dig.id, { title: "Dig deeper", body: "Half a save", revision: (await now(desk, dig.id)).revision }));
  await stopped;
  clearInterval(desk.saving.beat);
  desk.close();
  await journal.handle.close();
  inner.saving.patience = 100;
  const card = same ? dig.id : water.id, save = async () => { const { revision } = await now(inner, card); return store.mutate(() => store.updateTask(id, card, { body: "From the app", revision }), { project: id }); };
  await twice(save);
  const again = await plugin(folder);
  t.after(() => again.close());
  const names = await fs.readdir(path.join(path.dirname(inner.file(id, "tasks", water.id)))), snapshot = await again.snapshot(id);
  assert.equal(names.length, 2, names.join());
  assert.deepEqual([snapshot.warnings, snapshot.tasks.length], [[], 2]);
  for (const one of [again, inner]) assert.equal((await now(one, card)).body.trim(), "From the app");
  assert.equal((await now(again, dig.id)).title, "Dig the beds");
  assert.deepEqual(await again.journal.issues(), []);
});

// A program can sleep for longer than the other one waits for the lock. It must not write over the save of that one.
for (const [what, input] of [["backup", { body: "From Obsidian" }], ["write", { body: "From Obsidian" }], ["move", { title: "Dig deeper" }], ["way back", { body: "From Obsidian" }]]) test(`Obsidian sleeps just before its ${what}, and the app saves: that save stays`, async (t) => {
  const { store, desk, garden, dig } = await setUp(t), id = garden.id, inner = store.of(id), { saving } = desk;
  const now = async (one) => { one.changed(null); return (await one.snapshot(id)).tasks[0]; }, { revision } = await now(desk);
  const sleep = async () => {
    clearInterval(saving.beat);
    Object.assign(saving, { touched: -Infinity });
    const save = async () => { const { revision } = await now(inner); return store.mutate(() => store.updateTask(id, dig.id, { body: "From the app", revision }), { project: id }); };
    await twice(save);
  };
  inner.saving.patience = 100;
  if (what === "backup") { const { journal } = desk, { stage } = journal; journal.stage = async (...all) => { journal.stage = stage; await sleep(); return stage.apply(journal, all); }; }
  else if (what === "write") { const { replace } = desk; desk.replace = async (...files) => { desk.replace = replace; await sleep(); return replace.apply(desk, files); }; }
  else { const { journal } = desk, { fingerprint } = journal, { lstat } = fs; journal.fingerprint = async (file) => { const hash = await fingerprint.call(journal, file); fs.lstat = async (...all) => { fs.lstat = lstat; await sleep(); return lstat(...all); }; return hash; }; t.after(() => { fs.lstat = lstat; }); }
  if (what === "way back") { const { open } = fs; fs.open = async (...all) => { if (desk.journal.active?.closing && /before-[^/]+\.tmp$/.test(all[0])) { fs.open = open; await sleep(); } return open(...all); }; t.after(() => { fs.open = open; }); }
  await assert.rejects(desk.mutate(async () => { await desk.updateTask(id, dig.id, { ...input, revision }); if (what === "way back") throw new Problem(409, "Another save came first"); }), { status: 423 });
  for (const one of [desk, inner]) { const { title, body } = await now(one); assert.deepEqual([title, body.trim()], ["Dig the beds", "From the app"]); }
  assert.equal(path.basename(inner.file(id, "tasks", dig.id)), "GARDEN-1 Dig the beds.md");
  for (const one of [desk, inner]) assert.deepEqual(await one.journal.issues(), []);
});

// The next card of the repeat is a half save of Obsidian. The app must not use it, because Obsidian takes it back.
// `looked`: its last look at the lock is new, so a write does not look again. The error must still say that the other program saved.
for (const [wakes, looked] of [[true], [true, true], [false]]) test(`Obsidian ${wakes ? "sleeps" : "stops"}${looked ? " directly after its look at the lock," : ""} after it made the next card of a repeat, and the app completes that card: it has one next card`, async (t) => {
  const { store, desk, folder, garden } = await setUp(t), id = garden.id, inner = store.of(id), { saving, write } = desk;
  inner.saving.patience = 100;
  const daily = await desk.mutate(() => desk.createTask(id, { title: "Water", due: "2027-01-02", recurrence: { unit: "day", interval: 1 } }));
  const complete = async () => { inner.changed(null); const { revision } = (await inner.snapshot(id)).tasks.find((card) => card.id === daily.id); return store.mutate(() => store.updateTask(id, daily.id, { status: "done", revision }), { project: id }); };
  let asleep, last = desk;
  const slept = new Promise((done) => { asleep = done; });
  desk.write = async (...all) => {
    if (desk.address(all[0]).endsWith(`${daily.id}.md`)) { desk.write = write; clearInterval(saving.beat); saving.touched = -Infinity; if (wakes) { await complete(); if (looked) saving.touched = performance.now(); } else { asleep(); await new Promise(() => {}); } }
    return write.apply(desk, all);
  };
  const save = desk.mutate(() => desk.updateTask(id, daily.id, { status: "done", revision: daily.revision }));
  if (wakes) await assert.rejects(save, { status: 423 });
  else { await slept; desk.close(); await desk.journal.handle.close(); await complete(); last = await plugin(folder); t.after(() => last.close()); }
  for (const one of [last, inner]) { one.changed(null); const { tasks } = await one.snapshot(id); assert.deepEqual(tasks.filter((card) => card.recurrence_source === daily.id).map((card) => card.id), [tasks.find((card) => card.id === daily.id).recurrence_next]); }
});

test("a program that loses the lock while it repairs the save of the other one says so, and not that a file is missing", async (t) => {
  const { desk, garden } = await setUp(t), { journal, saving } = desk;
  journal.owed = true;
  journal.claim = async () => { await fs.rm(saving.file); throw Object.assign(new Error("ENOENT: no such file"), { code: "ENOENT" }); };
  await assert.rejects(desk.mutate(() => desk.createTask(garden.id, { title: "Water" })), { status: 423 });
});

// The app takes the lock of a stopped Obsidian, and its repair does not end. The next start of the app still owes it.
for (const how of ["stops", "has a full disk"]) test(`the app ${how} while it takes the half save of Obsidian back: it does that at its next start`, async (t) => {
  const { store, desk, garden, app } = await setUp(t), id = garden.id, { saving, write } = desk, daily = await desk.mutate(() => desk.createTask(id, { title: "Water", due: "2027-01-02", recurrence: { unit: "day", interval: 1 } }));
  const slept = new Promise((done) => { desk.write = async (...all) => { if (desk.address(all[0]).endsWith(`${daily.id}.md`)) { clearInterval(saving.beat); done(); await new Promise(() => {}); } return write.apply(desk, all); }; });
  desk.mutate(() => desk.updateTask(id, daily.id, { status: "done", revision: daily.revision }));
  await slept;
  desk.close();
  await desk.journal.handle.close();
  const { journal, saving: lock } = store.of(id), add = (one) => one.mutate(() => one.createTask(id, { title: "Plant" }), { project: id });
  lock.patience = 100;
  const begun = new Promise((done) => { journal.repair = async () => { done(); if (how !== "stops") throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); await new Promise(() => {}); }; }), first = add(store);
  const inner = store.of(id);
  if (how === "stops") { await begun; clearInterval(lock.beat); } else await assert.rejects(first, /ENOSPC/);
  store.close();
  if (how === "stops") for (const one of [journal, store.journal]) await one.handle?.close(); else await Promise.allSettled([inner.queue, store.queue]); // its last saves give their locks back
  const again = app();
  await again.init();
  await add(again);
  assert.deepEqual(await fs.readdir(desk.journal.root), []);
  assert.deepEqual((await again.snapshot(id)).tasks.map(({ title, status }) => `${title} ${status}`).sort(), ["Dig the beds todo", "Plant todo", "Water todo"]);
});

test("Obsidian stops in a save of a folder that the app cannot use: the app saves in the other projects", async (t) => {
  const { store, desk, garden, folder, root } = await setUp(t, { adapter: true }), other = await desk.mutate(() => desk.createProject({ title: "Far" })), card = await desk.mutate(() => desk.createTask(other.id, { title: "Walk" })), { replace } = desk;
  const stopped = new Promise((done) => { desk.replace = async (...files) => { await replace.apply(desk, files); done(); await new Promise(() => {}); }; });
  desk.mutate(() => desk.updateTask(other.id, card.id, { body: "Half", revision: card.revision }));
  await stopped;
  await fs.rename(path.join(folder, "Projects", "Far"), path.join(root, "far"));
  await fs.symlink(path.join(root, "far"), path.join(folder, "Projects", "Far"));
  clearInterval(desk.saving.beat);
  store.of(garden.id).saving.patience = 100;
  await store.mutate(() => store.createTask(garden.id, { title: "Plant" }), { project: garden.id });
  assert.equal((await fs.readdir(desk.journal.root)).length, 1); // Obsidian takes it back at its start
});

// Obsidian lists no hidden files and follows a link, so the app sees more in the folder than the plugin did.
for (const inside of ["hidden file", "link"]) test(`Obsidian stops after it gave a project folder with a ${inside} its new name: the app ${inside === "link" ? "saves in the other projects" : "takes that back"}`, async (t) => {
  const { store, desk, garden, folder, root } = await setUp(t, { adapter: true }), id = garden.id, { journal } = desk, { move } = journal, far = await desk.mutate(() => desk.createProject({ title: "Far" })), app = store.of(id);
  app.changed(null);
  await store.list(); // the page of the app shows the new project
  const stopped = new Promise((done) => { journal.move = async (...files) => { await move.apply(journal, files); done(); await new Promise(() => {}); }; }), { revision } = (await desk.snapshot(id)).project;
  desk.mutate(() => desk.updateProject(id, { title: "Yard", revision }));
  await stopped;
  const yard = path.join(folder, "Projects", "Yard");
  if (inside === "link") { await fs.mkdir(path.join(root, "pictures")); await fs.symlink(path.join(root, "pictures"), path.join(yard, "pictures")); } else await fs.writeFile(path.join(yard, ".DS_Store"), "x");
  clearInterval(desk.saving.beat);
  app.saving.patience = 100;
  await store.mutate(() => store.createTask(far.id, { title: "Plant" }), { project: far.id });
  assert.deepEqual(await app.journal.issues(), []);
  assert.equal((await fs.readdir(journal.root)).length, inside === "link" ? 1 : 0); // Obsidian takes that one back at its start
  assert.deepEqual((await fs.readdir(path.join(folder, "Projects"))).sort(), ["Far", inside === "link" ? "Yard" : "Garden"]);
});

test("after a lost lock between two new names, the list has the old titles at once", async (t) => {
  const { store, desk, garden, dig } = await setUp(t), id = garden.id, { journal, saving } = desk, { move } = journal, other = store.of(id).saving;
  desk.watcher = { close() {} }; // as in Obsidian, which tells of each change: the list is not read again for each look
  const water = await desk.mutate(() => desk.createTask(id, { title: "Water" })), titles = async () => (await desk.snapshot(id)).tasks.map(({ title }) => title).sort();
  let moves = 0;
  journal.move = async (...files) => { if (++moves === 2) { clearInterval(saving.beat); saving.touched = -Infinity; other.patience = 100; await other.take(); await other.give(); } return move.apply(journal, files); };
  await assert.rejects(desk.mutate(async () => { for (const { id: card, revision } of (await desk.snapshot(id)).tasks) await desk.updateTask(id, card, { title: `New ${card}`, revision }); }), { status: 423 });
  assert.deepEqual(await titles(), [dig.title, water.title].sort());
});

// Obsidian writes a note in place, so a stop can leave a part of the text. Each program can repair the record of the other one.
for (const who of ["Obsidian", "the app"]) test(`${who} stops in the middle of its write: the other program has the whole old note at its next save`, async (t) => {
  const { store, desk, garden, dig } = await setUp(t, { adapter: true }), id = garden.id, inner = store.of(id), [stops, other] = who === "Obsidian" ? [desk, inner] : [inner, desk];
  const save = (one, work) => (one === desk ? desk.mutate(() => work(desk)) : store.mutate(() => work(store), { project: id })), before = await fs.readFile(inner.file(id, "tasks", dig.id), "utf8");
  const stopped = new Promise((done) => { stops.replace = async (temporary, file) => { const text = await fs.readFile(temporary, "utf8"); await fs.writeFile(file, who === "Obsidian" ? text.slice(0, -9) : text); done(); await new Promise(() => {}); }; });
  save(stops, (one) => one.updateTask(id, dig.id, { body: "A new text that does not end", revision: dig.revision })).catch(() => {});
  await stopped;
  clearInterval(stops.saving.beat);
  other.saving.patience = 100;
  await save(other, (one) => one.createTask(id, { title: "Water" }));
  assert.equal(await fs.readFile(inner.file(id, "tasks", dig.id), "utf8"), before);
  assert.deepEqual(await fs.readdir(stops.journal.root), []);
  stops.close();
  await stops.journal.handle.close();
});

test("Obsidian sleeps between the cards of a new card with subtasks: the app takes the half save back, and no part of it stays", async (t) => {
  const { store, desk, garden } = await setUp(t), id = garden.id, inner = store.of(id), { saving, write } = desk;
  inner.saving.patience = 100;
  let cards = 0;
  desk.write = async (...all) => {
    if (all[0].includes(`${path.sep}tasks${path.sep}`) && ++cards === 2) { clearInterval(saving.beat); saving.touched = -Infinity; await store.mutate(() => store.createTask(id, { title: "From the app" }), { project: id }); }
    return write.apply(desk, all);
  };
  await assert.rejects(desk.mutate(() => desk.createTask(id, { title: "Plant", type: "story", subtasks: [{ title: "Water", type: "task" }] })), { status: 423 });
  for (const one of [desk, inner]) { one.changed(null); assert.deepEqual((await one.snapshot(id)).tasks.map(({ title }) => title).sort(), ["Dig the beds", "From the app"]); assert.deepEqual(await one.journal.issues(), []); }
});

test("an organisation in both places is one: a change goes into both notes, from each side", async (t) => {
  const { store, desk, garden, own } = await setUp(t), { organisations } = await store.listOrganisations();
  assert.equal(organisations.length, 1);
  store.watch();
  const [{ id, revision }] = organisations, person = { id: "ada-0001", name: "Ada" };
  const now = await store.mutate(() => store.updateOrganisation(id, { title: "Our home", people: [person], revision }));
  desk.changed(null);
  assert.equal((await desk.getOrganisation(id)).title, "Our home");
  assert.equal(JSON.stringify((await desk.getOrganisation(id)).people), JSON.stringify(now.people));
  const there = await desk.getOrganisation(id);
  await desk.mutate(() => desk.updateOrganisation(id, { people: [...there.people, { id: "grace-001", name: "Grace" }], revision: there.revision }));
  await until(async () => (await store.getOrganisation(id)).people.length === 2);
  const all = await store.getOrganisation(id);
  for (const project of [garden, own]) {
    const { project: now } = await store.snapshot(project.id);
    await store.mutate(() => store.updateProject(project.id, { people: all.people.map(({ id }) => id), revision: now.revision }), { project: project.id });
  }
});

const ADA = { id: "ada-0001", name: "Ada" }, GRACE = { id: "grace-001", name: "Grace" }, CREW = { id: "crew-0001", name: "Crew", members: [ADA.id] };
const change = async (store, input) => { const [{ id, revision }] = (await store.listOrganisations()).organisations; return store.mutate(() => store.updateOrganisation(id, { ...input, revision })); };
const people = async (store) => { if (store instanceof VaultStore) store.changed(null); return (await store.listOrganisations()).organisations[0].people?.map(({ name }) => name) ?? []; };

test("the first start joins an organisation that is in both places: nobody goes", async (t) => {
  const { server, desk, app } = await setUp(t, { open: false });
  await change(server, { title: "My company", people: [ADA], teams: [CREW] });
  await change(desk, { people: [GRACE, { id: "ada-other", name: "ada" }] });
  const store = app();
  await store.init();
  await until(async () => (await people(desk)).length === 3);
  const [one] = (await store.listOrganisations()).organisations;
  assert.deepEqual([one.title, one.people.map(({ name }) => name), one.teams.map(({ name }) => name)], ["My company", ["Ada", "Grace", "ada (Obsidian)"], ["Crew"]]);
  assert.deepEqual(await people(desk), ["Ada", "Grace", "ada (Obsidian)"]);
  assert.equal((await desk.listOrganisations()).organisations[0].title, "My company");
});

test("a change of an organisation stays when the folder was away, and a person that one side takes out stays out", async (t) => {
  const { folder, desk, store, app } = await setUp(t);
  await change(store, { people: [ADA, GRACE], teams: [CREW] });
  await until(async () => (await people(desk)).length === 2);
  await fs.rename(folder, `${folder}-away`);
  await store.ready();
  await change(store, { title: "New name" });
  await fs.rename(`${folder}-away`, folder);
  await change(desk, { people: [ADA] });
  await store.ready();
  await until(async () => (await people(desk)).length === 1 && (await desk.listOrganisations()).organisations[0].title === "New name");
  assert.deepEqual(await people(store), ["Ada"]);
  await store.mutate(() => {}); // the first app is ready with its work
  store.close();
  const next = app(); // a new start knows what both had
  await next.init();
  await change(desk, { people: [], teams: [] });
  await next.mutate(() => {});
  next.watch();
  await until(async () => (await people(next)).length === 0);
});

const firm = async (store) => { if (store instanceof VaultStore) store.changed(null); return (await store.listOrganisations()).organisations[0]; };
const BOB = { id: "bob-0001", name: "Bob" }, CY = { id: "cy-00001", name: "Cy" };
// Both sides agree on this organisation, and then the folder goes away.
async function apart(t, input) {
  const all = await setUp(t), { folder, desk, store, garden } = all, { saving } = store.of(garden.id);
  await change(store, input);
  await until(async () => (await people(desk)).length === input.people.length);
  await store.mutate(() => {});
  await fs.rename(folder, `${folder}-away`);
  await store.ready();
  return { ...all, saving, back: () => fs.rename(`${folder}-away`, folder) };
}

test("a new note of an organisation in Obsidian does not take the people of the app away", async (t) => {
  const { desk, store } = await setUp(t);
  await change(store, { title: "Ludo", people: [ADA, BOB] });
  await until(async () => (await people(desk)).length === 2);
  await store.mutate(() => {});
  const { id } = await firm(desk), file = desk.organisationFile(id);
  await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(/^title: .*$/m, "title: Our organisation").replace(/^created: .*$/m, "created: 2027-02-02T10:00:00.000Z").replace(/^people:\n(?: .*\n|-.*\n)+/m, "people: []\n"));
  assert.deepEqual(await people(desk), []);
  store.of((await store.list()).projects.find(({ title }) => title === "Garden").id).changed(null);
  await store.mutate(() => {});
  await change(store, { color: "#112233" });
  for (const one of [store, desk]) assert.deepEqual([(await firm(one)).title, await people(one)], ["Ludo", ["Ada", "Bob"]]);
});

test("two changes of one team and of one person join", async (t) => {
  const { desk, store, back } = await apart(t, { people: [ADA, BOB, CY], teams: [CREW] });
  await change(store, { people: [{ ...ADA, capacity: 30 }, BOB, CY], teams: [{ ...CREW, members: [ADA.id, BOB.id] }] });
  await back();
  await change(desk, { people: [{ ...ADA, name: "Ada L" }, BOB, CY], teams: [{ ...CREW, name: "The crew", members: [ADA.id, CY.id] }] });
  await store.ready();
  for (const one of [store, desk]) await until(async () => (await firm(one)).teams[0].members.length === 3);
  for (const one of [store, desk]) { const { people: [ada], teams: [crew] } = await firm(one); assert.deepEqual([ada.name, ada.capacity, crew.name, [...crew.members].sort()], ["Ada L", 30, "The crew", [ADA.id, BOB.id, CY.id].sort()]); }
});

test("a person that the app added while the folder was away goes out with the next save", async (t) => {
  const { desk, store, back } = await apart(t, { people: [BOB] });
  await change(store, { people: [BOB, ADA] });
  const before = await firm(store);
  await back();
  await store.mutate(async () => store.updateOrganisation(before.id, { people: [BOB], revision: (await store.getOrganisation(before.id)).revision }));
  for (const one of [store, desk]) assert.deepEqual(await people(one), ["Bob"]);
});

test("a join of an organisation that failed comes again", async (t) => {
  const { desk, store, saving, back } = await apart(t, { people: [BOB] }), take = saving.take.bind(saving);
  await change(store, { people: [BOB, ADA] });
  saving.patience = 50;
  let failed = 0;
  saving.take = async () => { failed++; throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" }); };
  await back();
  await store.ready();
  await until(() => failed);
  const now = await change(store, { color: "#112233" }); // without the lock of the folder the change waits in the app
  assert.equal(now.color, "#112233");
  saving.take = take;
  await until(async () => { await store.ready(); return (await people(desk)).length === 2; });
  assert.equal((await firm(desk)).color, "#112233");
});

test("a property of a person that only the note has does not stop the next changes", async (t) => {
  const { desk, store, garden } = await setUp(t);
  await change(store, { people: [BOB] });
  await until(async () => (await people(desk)).length === 1);
  const file = desk.organisationFile((await firm(desk)).id);
  await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(/^( *)name: Bob$/m, "$1name: Bob\n$1nickname: B"));
  store.of(garden.id).changed(null);
  await store.of(garden.id).outside(file);
  for (const color of ["#112233", "#445566"]) await change(store, { color });
  assert.equal((await firm(desk)).color, "#445566");
});

test("without the events of the disk, a page can still change an organisation after a change in Obsidian", async (t) => {
  const { desk, store } = await setUp(t);
  await change(store, { people: [BOB] });
  await until(async () => (await people(desk)).length === 1);
  await change(desk, { people: [BOB, CY] });
  store.of((await store.list()).projects.find(({ title }) => title === "Garden").id).changed(null); // all that the check each 5 seconds does
  let tries = 0;
  await until(async () => { tries++; await store.ready(); return change(store, { color: "#112233" }).then(() => true, (error) => { assert.equal(error.status, 409); return false; }); });
  assert.ok(tries < 10, `${tries} tries`);
  for (const one of [store, desk]) assert.deepEqual([(await firm(one)).color, await people(one)], ["#112233", ["Bob", "Cy"]]);
});

test("a backup from before the folder came, or a new note in the app, takes nobody out of the organisation", async (t) => {
  const { desk, store, app, vault } = await setUp(t, { open: false }), server = new Store(vault);
  await change(server, { people: [BOB] });
  const { id: backup } = await server.createBackup();
  await change(desk, { people: [CY] });
  const both = async (one) => { await until(async () => (await people(one)).length === 2 && (await people(desk)).length === 2); await one.mutate(() => {}); };
  await store.init();
  await both(store);
  await store.restoreBackup(backup);
  await store.ready();
  await change(store, { color: "#112233" }).catch(() => {});
  await both(store);
  await store.mutate(() => {}); // the save before this one can start a join, and the first app must be ready with it
  store.close();
  await fs.rm(onDisk(vault, "Organisations", `${(await firm(desk)).id}.md`)); // a start makes it again
  const next = app();
  await next.init();
  await both(next);
});

test("a first start without the lock of the folder shows the projects", async (t) => {
  const { app } = await setUp(t, { open: false }), { take } = SavingLock.prototype;
  t.after(() => { SavingLock.prototype.take = take; });
  SavingLock.prototype.take = async function (...values) { if (this.owner === "server") throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" }); return take.apply(this, values); };
  const store = app();
  await store.init();
  await store.mutate(() => store.createProject({ title: "Boat" }));
  await store.ready();
  const { projects, warnings } = await store.list();
  assert.ok(projects.some(({ title }) => title === "House"));
  assert.match(warnings.join(), /no space left|cannot/);
  assert.equal((await store.listOrganisations()).organisations.length, 1);
  SavingLock.prototype.take = take;
  await until(async () => { await store.ready(); return (await titles(store)).includes("Garden"); });
});

test("with an old plugin, a change of an organisation waits in the app", async (t) => {
  const { folder, desk, store } = await setUp(t, { lock: false });
  await change(store, { people: [ADA] });
  assert.deepEqual([await people(store), await people(desk)], [["Ada"], []]);
  await fs.writeFile(path.join(folder, ".pencils", "saving.last"), "plugin");
  await store.ready();
  await until(async () => (await people(desk)).length === 1);
});

test("a project that nobody can read for a moment does not show its old copy, and no save goes into that", async (t) => {
  const { vault, folder, garden, dig, app, disk } = await setUp(t, { open: false });
  await fs.cp(onDisk(folder, "Projects", garden.id), path.join(vault, "Projects", garden.id), { recursive: true });
  const store = app(), file = disk("Projects", garden.id, "project.md");
  await store.init();
  const inner = store.of(garden.id), text = await fs.readFile(file, "utf8"), { revision } = (await store.snapshot(garden.id)).tasks[0];
  await fs.writeFile(file, "");
  inner.changed(null);
  await store.ready();
  await assert.rejects((async () => store.mutate(() => store.updateTask(garden.id, dig.id, { title: "Dig deep", revision }), { project: garden.id }))(), { status: 503 });
  assert.deepEqual(await titles(store), ["House"]);
  await fs.writeFile(file, text);
  inner.changed(null);
  await store.ready();
  assert.equal((await store.snapshot(garden.id)).tasks[0].title, "Dig the beds");
  await fs.rm(path.dirname(file), { recursive: true }); // a person deletes the project in Obsidian
  inner.changed(null);
  await store.ready();
  assert.deepEqual(await titles(store), ["Garden", "House"]); // the copy of the server is the only one now
});

test("a folder that is only for reading does not stop the other projects", async (t) => {
  const { folder, garden, dig, store } = await setUp(t), hidden = path.join(folder, ".pencils");
  await fs.chmod(hidden, 0o500);
  await store.ready();
  assert.match((await store.list()).warnings.join(), /cannot write in the folder "Pencils"/);
  const made = await store.mutate(() => store.createProject({ title: "Shed" }));
  assert.equal(made.title, "Shed");
  const { revision } = (await store.snapshot(garden.id)).tasks[0];
  await assert.rejects(store.mutate(() => store.updateTask(garden.id, dig.id, { title: "Dig deep", revision }), { project: garden.id }), { status: 403 });
  await fs.chmod(hidden, 0o700);
});

test("a save of the app's own works when the folder cannot give its lock", async (t) => {
  const { garden, store } = await setUp(t);
  store.of(garden.id).saving.take = async () => { throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" }); };
  assert.equal((await store.mutate(() => store.createProject({ title: "Shed" }))).title, "Shed");
});

test("two folders with one ID do not stop a save in another project of the folder", async (t) => {
  const { folder, desk, store, garden } = await setUp(t), shed = await desk.mutate(() => desk.createProject({ title: "Shed" })), card = await desk.mutate(() => desk.createTask(shed.id, { title: "Sweep" }));
  await fs.cp(onDisk(folder, "Projects", garden.id), path.join(folder, "Projects", "Garden copy"), { recursive: true });
  store.of(shed.id).changed(null);
  await store.ready();
  const { revision } = (await store.snapshot(shed.id)).tasks[0];
  await fs.writeFile(path.join(folder, ".pencils", "saving.last"), "plugin");
  const saved = await store.mutate(() => store.updateTask(shed.id, card.id, { title: "Sweep well", revision }), { project: shed.id });
  assert.equal(saved.title, "Sweep well");
});

// Sync waits for no lock. This is the last moment before the app puts its new text in the place of the old one.
test("a version of a card that Sync brings just before the app saves stays, and the save starts again", async (t) => {
  const { store, garden, dig } = await setUp(t), inner = store.of(garden.id), { saving, journal } = inner, touch = saving.touch.bind(saving), stage = journal.stage.bind(journal), file = inner.file(garden.id, "tasks", dig.id);
  const card = (await store.snapshot(garden.id)).tasks[0], save = async (revision) => store.mutate(() => store.updateTask(garden.id, dig.id, { priority: "high", revision }), { project: garden.id });
  let ready = false, done = false;
  journal.stage = async (...all) => { await stage(...all); ready = true; };
  saving.touch = async (...all) => {
    await touch(...all);
    if (done || !ready) return;
    done = true;
    await fs.writeFile(file, `${(await fs.readFile(file, "utf8")).trimEnd()}\nA line from the phone.\n`);
  };
  await assert.rejects(save(card.revision), { status: 409 });
  assert.ok(done);
  assert.deepEqual(await journal.issues(), []); // nothing of this save is in the folder
  assert.match(await fs.readFile(file, "utf8"), /A line from the phone/);
  const now = (await store.snapshot(garden.id)).tasks[0];
  await save((await inner.read(file)).revision);
  assert.deepEqual([now.id, /^priority: high$/m.test(await fs.readFile(file, "utf8")), /A line from the phone/.test(await fs.readFile(file, "utf8"))], [dig.id, true, true]);
});

for (const what of ["deleted card", "new card"]) test(`a version that Sync brings while the app takes a ${what} back stays`, async (t) => {
  const { store, garden, dig } = await setUp(t), inner = store.of(garden.id), { journal } = inner, { fingerprint } = journal, { readFile } = fs, { revision } = await inner.read(inner.file(garden.id, "tasks", dig.id));
  let file = inner.file(garden.id, "tasks", dig.id), came = 0; const text = `${(await fs.readFile(file, "utf8")).trimEnd()}\nA line from the phone.\n`;
  const sync = async () => { if (journal.active?.closing && !came++) await fs.writeFile(file, text); }; // after the app looked at the file of this save
  t.after(() => { fs.readFile = readFile; });
  if (what === "deleted card") journal.fingerprint = async (...all) => { const hash = await fingerprint.apply(journal, all); await sync(); return hash; };
  else fs.readFile = async (...all) => { const bytes = await readFile(...all); if (all[0] === file) await sync(); return bytes; };
  await assert.rejects(store.mutate(async () => {
    if (what === "deleted card") await store.deleteTask(garden.id, dig.id, revision);
    else file = inner.file(garden.id, "tasks", (await store.createTask(garden.id, { title: "Fresh" })).id);
    throw new Error("no");
  }, { project: garden.id }), /no/);
  assert.deepEqual([await fs.readFile(file, "utf8"), came > 0], [text, true]);
  assert.equal((await journal.issues()).length, 1); // both versions are there, and the settings say so
});

// Sync removes an empty folder. Without this, each repair failed, and no program could open the folder again.
test("a repair gives a file back also if its folder is gone", async (t) => {
  const { store, garden, folder } = await setUp(t), old = path.join(folder, "Projects", "Old name"), from = path.join(old, "tasks", "Dig.md"), to = path.join(folder, ".pencils", "old", "1-Dig.md");
  for (const file of [from, to]) await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(from, "A card.\n");
  await assert.rejects(store.mutate(async () => {
    await store.of(garden.id).journal.move(from, to);
    await fs.rm(old, { recursive: true });
    throw new Error("no");
  }, { project: garden.id }), /no/);
  assert.equal(await fs.readFile(from, "utf8"), "A card.\n");
  assert.deepEqual(await store.of(garden.id).journal.issues(), []);
});

test("a folder in the place of a note of a stopped save is a conflict, and both programs still open", async (t) => {
  const { store, garden, dig, folder } = await setUp(t), inner = store.of(garden.id), file = inner.file(garden.id, "tasks", dig.id), { revision } = await inner.read(file);
  await assert.rejects(store.mutate(async () => {
    await store.updateTask(garden.id, dig.id, { priority: "high", revision });
    await fs.rm(file);
    await fs.mkdir(file);
    throw new Error("no");
  }, { project: garden.id }), /no/);
  assert.deepEqual((await inner.journal.issues()).map(({ files }) => files), [[path.relative(folder, file)]]);
  await store.mutate(() => store.createTask(garden.id, { title: "Plant" }), { project: garden.id });
  (await plugin(folder)).close();
});

test("the app saves a card whose note has a byte order mark", async (t) => {
  const { store, garden, dig } = await setUp(t), inner = store.of(garden.id), file = inner.file(garden.id, "tasks", dig.id);
  await fs.writeFile(file, `\uFEFF${await fs.readFile(file, "utf8")}`);
  inner.cache.delete(file);
  const { revision } = await inner.read(file);
  await store.mutate(() => store.updateTask(garden.id, dig.id, { priority: "high", revision }), { project: garden.id });
  assert.match(await fs.readFile(file, "utf8"), /^priority: high$/m);
});

for (const when of ["before", "after"]) test(`a card that Sync deletes directly ${when} the last look of the app leaves no conflict`, async (t) => {
  const { store, garden, dig } = await setUp(t), inner = store.of(garden.id), { journal, saving } = inner, file = inner.file(garden.id, "tasks", dig.id), stage = journal.stage.bind(journal), touch = saving.touch.bind(saving), { revision } = await inner.read(file);
  let ready = false;
  journal.stage = async (...all) => { await stage(...all); if (when === "before") await fs.rm(file); else ready = true; };
  saving.touch = async (...all) => { await touch(...all); if (ready) { ready = false; await fs.rm(file); } };
  await assert.rejects(store.mutate(() => store.updateTask(garden.id, dig.id, { priority: "high", revision }), { project: garden.id }), ({ status }) => [404, 409].includes(status));
  assert.deepEqual(await journal.issues(), []);
});

test("the log of a board says when an earlier title came back", async (t) => {
  const { garden, store } = await setUp(t), id = garden.id, inner = store.of(id), save = (work) => store.mutate(work, { project: id });
  const made = await save(() => store.createBoard(id, { title: "Plan" })), now = async () => (await store.snapshot(id)).boards.find((board) => board.id === made.id);
  const first = await now(), gap = async () => (await inner.log(inner.file(id, "boards", made.id))).at(-1).gap;
  await save(async () => store.updateBoard(id, made.id, { title: "Plan B", revision: first.revision }));
  assert.equal(await gap(), undefined);
  await save(async () => store.restoreVersion(`Projects/${id}/boards/${made.id}.canvas`, first.revision, (await now()).revision));
  assert.deepEqual([(await now()).title, await gap()], ["Plan", true]);
});

test("an earlier version of a board that the app puts back does not go when a phone sends its own version", async (t) => {
  const { root, folder, garden, store } = await setUp(t), id = garden.id, inner = store.of(id), save = (work) => store.mutate(work, { project: id });
  const note = (name, x) => ({ id: name, type: "sticky", text: name, x, y: 10, w: 100, h: 100 });
  const made = await save(() => store.createBoard(id, { title: "Plan" })), now = async (one = store) => (await one.snapshot(id)).boards.find((board) => board.id === made.id);
  const draw = async (nodes) => { const { revision } = await now(); await save(() => store.updateBoard(id, made.id, { nodes, revision })); return now(); };
  const first = await draw([note("n-one", 10)]), second = await draw([note("n-one", 10), note("n-two", 200)]);
  await fs.cp(folder, path.join(root, "phone"), { recursive: true });
  const phone = Object.assign(new VaultStore(path.join(root, "phone")), { place: "Pencils", home: false, device: "phone001", person: "Phone", recordHistory: async () => {}, autoBackup: async () => {} });
  const there = await now(phone), file = (one) => one.file(id, "boards", made.id);
  await phone.mutate(() => phone.updateBoard(id, made.id, { nodes: [...there.nodes, note("n-phone", 400)], revision: there.revision }));
  const address = `Projects/${id}/boards/${made.id}.canvas`, versions = (await store.historyPage(address)).versions;
  const old = versions.find(({ revision }) => revision === first.revision);
  assert.ok(old, "the first version is in the list");
  await save(() => store.restoreVersion(address, old.revision, second.revision));
  await fs.copyFile(file(phone), file(inner)); // Sync
  inner.changed(file(inner));
  await inner.outside(file(inner));
  const drawings = (await store.snapshot(id)).boards.filter(({ title }) => title.startsWith("Plan")).map(({ nodes }) => nodes.map(({ id }) => id).sort().join());
  assert.deepEqual(drawings.sort(), ["n-one", "n-one,n-phone,n-two"]);
  phone.close();
});

test("the folder does not come back empty when it goes away between two requests", async (t) => {
  const { folder, garden, store } = await setUp(t);
  const inner = store.of(garden.id);
  await fs.rename(folder, `${folder}-away`);
  inner.changed(null);
  inner.initialising = null; // as after a save that failed
  await store.list().catch(() => {}); // a timer asks without a request
  assert.equal(await exists(folder), false);
  await fs.rename(`${folder}-away`, folder);
});

test("a save that did not take the lock of the folder stops, and a save for no one project takes it", async (t) => {
  const { store, garden, own, dig, disk } = await setUp(t);
  await store.mutate(() => {});
  const card = (await store.snapshot(garden.id)).tasks[0], file = disk("Projects", garden.id, "tasks", `${dig.id}.md`), before = await fs.readFile(file, "utf8");
  const change = () => store.updateTask(garden.id, dig.id, { priority: "high", revision: card.revision });
  await assert.rejects(store.mutate(change, { project: own.id }), /did not take the lock/);
  await assert.rejects(store.mutate(() => store.deleteTask(garden.id, dig.id, card.revision), { project: own.id }), /did not take the lock/);
  await assert.rejects(change(), /did not take the lock/);
  assert.equal(await fs.readFile(file, "utf8"), before);
  await store.mutate(change, { project: "ds-12345678" }); // a data source
  assert.match(await fs.readFile(file, "utf8"), /priority: high/);
});

test("a new project does not take the key of a project in the other place", async (t) => {
  const { store } = await setUp(t), made = await store.mutate(() => store.createProject({ title: "Garden" }));
  const keys = (await store.list()).projects.map(({ key }) => key);
  assert.equal(new Set(keys).size, 3);
  assert.equal((await store.keyOwners()).size, 3);
  assert.equal(store.of(made.id), store.of("p-nobody")); // in the vault of the server
});

test("Trash, versions, comments and files of the folder work from the app", async (t) => {
  const { store, folder, vault, garden, dig } = await setUp(t), at = { project: garden.id }, address = `Projects/${garden.id}/tasks/${dig.id}.md`;
  const first = (await store.snapshot(garden.id)).tasks[0];
  const second = await store.mutate(() => store.updateTask(garden.id, dig.id, { body: "New text", revision: first.revision }), at);
  const { versions } = await store.historyPage(address);
  assert.equal(versions.length, 1);
  await store.mutate(() => store.restoreVersion(address, versions[0].revision, second.revision));
  const back = (await store.snapshot(garden.id)).tasks[0];
  assert.equal(back.body, first.body);
  const attached = await store.mutate(() => store.attach(garden.id, { name: "plan.txt", type: "text/plain", data: Buffer.from("plan").toString("base64") }), at);
  assert.ok(attached);
  await store.mutate(() => store.deleteTask(garden.id, dig.id, back.revision), at);
  const [gone] = await store.trash();
  assert.equal(gone.id, dig.id);
  await store.mutate(() => store.restoreTrash(gone.key));
  assert.equal((await store.snapshot(garden.id)).tasks.length, 1);
  assert.ok((await fs.readdir(folder)).every((name) => !/backup|history/.test(name)), "versions and backups are on the disk of the server");
  assert.ok(await exists(path.join(vault, ".pencils", "vault-folder", ".history")));
});

test("a project that the app puts back from Trash has its folder name, and its boards find the cards", async (t) => {
  const { store, desk, folder, garden, dig, disk } = await setUp(t), at = { project: garden.id };
  const { id, revision } = await store.mutate(() => store.createBoard(garden.id, { title: "Plan" }), at);
  await store.mutate(() => store.updateBoard(garden.id, id, { revision, nodes: [{ id: "c", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }], edges: [] }), at);
  const paths = async () => JSON.parse(await fs.readFile(disk("Projects", garden.id, "boards", `${id}.canvas`), "utf8")).nodes.map(({ file }) => file);
  const back = async () => {
    await store.mutate(async () => store.removeRecord(garden.id, "project", "", (await store.snapshot(garden.id)).project.revision), at);
    await store.mutate(async () => store.restoreTrash((await store.trash())[0].key));
  };
  await back();
  assert.deepEqual([await fs.readdir(path.join(folder, "Projects")), await paths()], [["Garden"], ["Pencils/Projects/Garden/tasks/GARDEN-1 Dig the beds.md"]]);
  // Another project took the name.
  await store.mutate(async () => store.removeRecord(garden.id, "project", "", (await store.snapshot(garden.id)).project.revision), at);
  desk.stale = true;
  await desk.mutate(() => desk.createProject({ title: "Garden" }));
  await store.mutate(async () => store.restoreTrash((await store.trash())[0].key));
  assert.deepEqual(await paths(), ["Pencils/Projects/Garden 2/tasks/GARDEN-1 Dig the beds.md"]);
  desk.stale = true;
  desk.distrust();
  await desk.tidy();
  const { revision: now } = await desk.read(desk.file(garden.id, "project"));
  await desk.mutate(() => desk.updateProject(garden.id, { title: "Yard", revision: now }));
  assert.deepEqual((await fs.readdir(path.join(folder, "Projects"))).sort(), ["Garden", "Yard"]);
});

test("the day's backup has the folder too, and the app does not put it back by itself", async (t) => {
  const { store, garden } = await setUp(t);
  await store.mutate(() => store.createTask(garden.id, { title: "One" }), { project: garden.id });
  const all = await store.backups(), [own] = all.filter(({ reason }) => /Obsidian/.test(reason));
  assert.ok(own);
  assert.ok((await store.backupBytes(own.id)).length > 100);
  assert.ok(await store.verifyBackup(own.id));
  await assert.rejects(async () => store.restoreBackup(own.id), { status: 409 });
  const before = (await store.backups()).length;
  await store.mutate(() => store.createBackup());
  assert.equal((await store.backups()).length, before + 2);
});

test("a board has the paths of the vault, and keeps the objects of both programs", async (t) => {
  const { store, desk, garden, dig, disk } = await setUp(t), node = (id, more) => ({ id, type: "sticky", text: id, x: 0, y: 0, w: 50, h: 50, ...more });
  const { id, revision } = await store.mutate(() => store.createBoard(garden.id, { title: "Plan" }), { project: garden.id });
  const board = await store.mutate(() => store.updateBoard(garden.id, id, { revision, nodes: [node("a"), { id: "c", type: "task", task: dig.id, x: 0, y: 0, w: 200, h: 90 }], edges: [] }), { project: garden.id });
  const file = disk("Projects", garden.id, "boards", `${board.id}.canvas`);
  assert.ok(JSON.parse(await fs.readFile(file, "utf8")).nodes.some(({ file }) => file === `Pencils/Projects/Garden/tasks/GARDEN-1 Dig the beds.md`), await fs.readFile(file, "utf8"));
  desk.changed(null);
  const there = (await desk.children(garden.id, "boards")).items.find(({ id }) => id === board.id);
  await desk.mutate(() => desk.updateBoard(garden.id, board.id, { revision: there.revision, nodes: [...there.nodes, node("b")], edges: [] }));
  store.of(garden.id).changed(null);
  const now = (await store.snapshot(garden.id)).boards.find(({ id }) => id === board.id);
  assert.deepEqual(now.nodes.map(({ id }) => id).sort(), ["a", "b", "c"]);
});

// A phone can have a version that the app replaced before the plugin looked at the card. join() (strays.js) needs that version.
test("two fast changes of the app stay when Sync brings back the version between them", async (t) => {
  const { store, desk, garden, dig, disk } = await setUp(t, { adapter: true }), file = disk("Projects", garden.id, "tasks", `${dig.id}.md`);
  const change = async (values) => { await store.mutate(async () => store.updateTask(garden.id, dig.id, { ...values, revision: (await store.read(store.file(garden.id, "tasks", dig.id))).revision }), { project: garden.id }); desk.changed(file); };
  await desk.tidy();
  await change({ status: "in-progress", tags: ["garden"] });
  const between = await fs.readFile(file, "utf8");
  await change({ status: "done", tags: ["soil"] });
  await desk.mutate(async () => desk.updateTask(garden.id, dig.id, { title: "Dig deep", revision: (await desk.read(desk.file(garden.id, "tasks", dig.id))).revision }));
  assert.equal(await exists(file), false);
  await fs.writeFile(file, between.replace("priority: medium", "priority: high"));
  desk.changed(file);
  await desk.tidy();
  const { status, tags, priority } = (await desk.children(garden.id, "tasks")).items[0];
  assert.deepEqual({ status, tags, priority }, { status: "done", tags: ["soil"], priority: "high" });
});

test("a version that the full disk did not take is in the log after the next try", async (t) => {
  const { store, desk, folder, garden, dig } = await setUp(t, { adapter: true }), { appendFile } = fs, inner = store.of(garden.id), versions = path.join(folder, ".pencils", "versions");
  await desk.tidy();
  const { revision } = (await store.snapshot(garden.id)).tasks[0], save = () => store.mutate(() => store.updateTask(garden.id, dig.id, { status: "done", revision }), { project: garden.id });
  t.after(() => { fs.appendFile = appendFile; });
  fs.appendFile = async () => { throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" }); };
  await assert.rejects(save);
  fs.appendFile = appendFile;
  await save();
  const text = (await Promise.all((await fs.readdir(versions)).map((name) => fs.readFile(path.join(versions, name), "utf8")))).join("");
  assert.match(text, new RegExp(`"address":"[^"]+${dig.id}[^"]*","text":"${revision}"`), inner.root);
});

// A merge of Sync writes with no second look, so a save in that time is not in the text.
for (const first of ["plugin", "app"]) test(`a save of the app, and one of the plugin, while Sync merges the same card both stay: the ${first} sees it first`, async (t) => {
  const { store, desk, garden, dig, disk } = await setUp(t, { adapter: true }), inner = store.of(garden.id), file = disk("Projects", garden.id, "tasks", `${dig.id}.md`), base = await fs.readFile(file, "utf8");
  const save = (one, values) => one.mutate(async () => one.updateTask(garden.id, dig.id, { ...values, revision: (await one.read(one.file(garden.id, "tasks", dig.id))).revision }), { project: garden.id });
  await new Promise((done) => setTimeout(done, 3));
  const time = new Date().toISOString(); // of the change on the phone
  await new Promise((done) => setTimeout(done, 3));
  await save(store, { status: "done" });
  desk.changed(null);
  await save(desk, { tags: ["soil"] });
  inner.changed(null);
  await save(store, { body: "From the app.\n" });
  await fs.writeFile(file, base.replace("priority: medium", "priority: high").replace(/^updated: .*$/m, `updated: ${time}`));
  for (const one of first === "app" ? [inner, desk, inner] : [desk, inner, desk]) { one.changed(file); await one.outside(file); }
  desk.changed(null);
  const { status, tags, priority } = (await desk.children(garden.id, "tasks")).items[0];
  assert.deepEqual({ status, tags, priority }, { status: "done", tags: ["soil"], priority: "high" });
  assert.match(await fs.readFile(file, "utf8"), /From the app\./);
});

test("a save of the app that Sync wrote over comes back after the plugin corrected the mixed time of the card", async (t) => {
  const { store, desk, garden, dig, disk } = await setUp(t, { adapter: true }), inner = store.of(garden.id), file = disk("Projects", garden.id, "tasks", `${dig.id}.md`), base = await fs.readFile(file, "utf8");
  await desk.tidy(true);
  await store.mutate(async () => store.updateTask(garden.id, dig.id, { status: "done", revision: (await store.read(store.file(garden.id, "tasks", dig.id))).revision }), { project: garden.id });
  await fs.writeFile(file, base.replace("priority: medium", "priority: high").replace(/^updated: .*$/m, "updated: 2026-12-031T10:050:00.000Z"));
  desk.changed(file);
  await desk.outside(file);
  await desk.tidy();
  assert.match(await fs.readFile(file, "utf8"), /^updated: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/m);
  inner.changed(file);
  await inner.outside(file);
  const text = await fs.readFile(file, "utf8");
  assert.match(text, /^status: done$/m);
  assert.match(text, /^priority: high$/m);
});

for (const both of [false, true]) test(`a save of the app that Sync wrote over, when the card then has another file: ${both ? "the old file still has the save, so the plugin joins them" : "it comes back in the new one"}`, async (t) => {
  const { store, garden, dig, disk } = await setUp(t, { adapter: true }), inner = store.of(garden.id), file = disk("Projects", garden.id, "tasks", `${dig.id}.md`), other = path.join(path.dirname(file), "Another name.md"), base = await fs.readFile(file, "utf8");
  await store.mutate(async () => store.updateTask(garden.id, dig.id, { status: "done", revision: (await store.read(store.file(garden.id, "tasks", dig.id))).revision }), { project: garden.id });
  await fs.writeFile(other, base.replace("priority: medium", "priority: high").replace(/^updated: .*$/m, "updated: 2026-12-031T10:050:00.000Z").replace(/^saved_as: .*\n/m, "").replace("\nkind: task", "\nsaved_as: Another name\nkind: task"));
  if (!both) await fs.rm(file);
  inner.changed(null);
  await inner.list();
  for (const one of [file, other]) { inner.changed(one); await inner.outside(one); }
  assert.match(await fs.readFile(other, "utf8"), both ? /^status: todo$/m : /^status: done$/m);
});

test("a change that a person takes back in Obsidian some seconds after the save in the app stays taken back", async (t) => {
  const { store, desk, garden, dig, disk } = await setUp(t, { adapter: true }), inner = store.of(garden.id), file = disk("Projects", garden.id, "tasks", `${dig.id}.md`);
  const save = (one, values) => one.mutate(async () => one.updateTask(garden.id, dig.id, { ...values, revision: (await one.read(one.file(garden.id, "tasks", dig.id))).revision }), { project: garden.id });
  await save(store, { status: "done", tags: ["soil"] });
  desk.changed(null);
  await new Promise((done) => setTimeout(done, 2));
  await save(desk, { status: "todo" });
  inner.changed(file);
  await inner.outside(file);
  const text = await fs.readFile(file, "utf8");
  assert.match(text, /^status: todo$/m);
  await fs.writeFile(file, text.replace("  - soil\n", "").replace("tags:\n", "tags: []\n")); // in the source of the note
  inner.changed(file);
  await inner.outside(file);
  assert.match(await fs.readFile(file, "utf8"), /^tags: \[\]$/m);
});

// Sync can bring a new name of a board before it takes the old file away, and only the plugin knows that (strays.js).
test("the app leaves the ID of a copied board, and the log of the names, to the plugin", async (t) => {
  const { store, desk, folder, garden, dig, disk } = await setUp(t), inner = store.of(garden.id), at = { project: garden.id };
  Object.defineProperty(inner, "copyRest", { value: 0 }); // the copy rests for long enough
  const plan = await store.mutate(() => store.createBoard(garden.id, { title: "Plan" }), at), file = disk("Projects", garden.id, "boards", `${plan.id}.canvas`), copy = path.join(path.dirname(file), "Plan 1.canvas");
  const said = async () => JSON.parse(await fs.readFile(copy, "utf8")).pencils.id;
  await fs.copyFile(file, copy);
  inner.changed(copy);
  assert.equal((await store.snapshot(garden.id)).boards.length, 3); // with the first board of the project
  const { revision } = await store.read(store.file(garden.id, "tasks", dig.id));
  await store.mutate(() => store.updateTask(garden.id, dig.id, { title: "Dig deep", revision }), at);
  assert.equal(await said(), plan.id);
  for (const hidden of [".pencils", ".pencils-server"]) assert.deepEqual((await fs.readdir(path.join(folder, hidden))).filter((name) => /renames/.test(name)), []);
  desk.changed(null);
  Object.defineProperty(desk, "copyRest", { value: 0 });
  await desk.tidy();
  assert.notEqual(await said(), plan.id);
});

// A call with no rule could save in the wrong place, so it stops, and this test says it first.
test("each store call of the server has a rule for two places", () => {
  const here = new URL("../server/", import.meta.url), names = new Set();
  const inside = /^(store|names|journal|recovery|canvas|identity|vault-\w+|strays|mend|overwritten|saving-lock)\.js$/;
  for (const file of readdirSync(here, { recursive: true })) if (/\.(js|ts)$/.test(file) && !inside.test(file) && !file.startsWith("services")) {
    for (const [, name] of readFileSync(new URL(file, here), "utf8").matchAll(/\bstore\??\.(\w+)\s*\(/g)) names.add(name);
  }
  const all = Object.getOwnPropertyNames(Store.prototype), missing = [...names].filter((name) => all.includes(name) && !RULES.has(name));
  assert.deepEqual(missing, []);
  assert.ok(names.size > 40);
});
