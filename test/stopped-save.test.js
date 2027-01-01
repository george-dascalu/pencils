// A save that stops at any of its writes leaves whole notes, and the next start works. The server has an atomic rename.
// Obsidian's files have not: there a stop can leave a part of the note that a save replaces.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { onDisk } from "./on-disk.js";

// Stops the "process" at write number `at`: this write does half of its work, and no later one does any. With `goesOn`
// only this one write fails, as on a full disk.
function stopAt(t, at, { adapter, goesOn = false }) {
  const real = { ...fs }, state = { writes: 0 };
  const dead = () => Object.assign(new Error("The process stopped."), { code: "STOPPED" });
  const write = (half, whole) => async (...values) => {
    state.writes++;
    if (state.writes > at && !goesOn) throw dead();
    if (state.writes !== at) return whole(...values);
    await half(...values);
    throw dead();
  };
  const none = async () => {}, exists = (file) => real.stat(file).then((stat) => stat.isFile(), () => false);
  const part = async (file, data) => { const bytes = Buffer.from(data); await real.writeFile(file, bytes.subarray(0, bytes.length >> 1)); };
  const replace = { // an adapter writes the target in place, and the source goes last
    half: async (from, to) => { if (await exists(to)) await part(to, await real.readFile(from)); },
    whole: async (from, to) => { if (!(await exists(to))) return real.rename(from, to); await real.writeFile(to, await real.readFile(from)); await real.rm(from); },
  };
  const mocks = {
    rename: adapter ? write(replace.half, replace.whole) : write(none, real.rename),
    link: adapter ? write(async (from, to) => part(to, await real.readFile(from)), (from, to) => real.copyFile(from, to, fs.constants.COPYFILE_EXCL)) : write(none, real.link),
    mkdir: write(none, real.mkdir),
    rm: write(async (file, options) => { // a folder goes file by file: here only its last name is gone
      if (!options?.recursive || await exists(file)) return;
      const last = (await real.readdir(file).catch(() => [])).sort().at(-1);
      if (last) await real.rm(path.join(file, last), { recursive: true });
    }, real.rm),
    writeFile: write(part, real.writeFile), appendFile: write(none, real.appendFile),
    open: async (file, flag, ...rest) => {
      if (state.writes >= at && !goesOn && flag !== "r") throw dead();
      const handle = await real.open(file, flag, ...rest), own = handle.writeFile.bind(handle);
      handle.sync = none; // the test stops the process, not the disk
      handle.writeFile = write((data) => own(Buffer.from(data).subarray(0, Buffer.byteLength(data) >> 1)), own);
      return handle;
    },
  };
  const all = Object.entries(mocks).map(([name, run]) => t.mock.method(fs, name, run));
  return { state, restore: () => all.forEach(({ mock }) => mock.restore()) };
}

for (const adapter of [false, true]) test(`a save that stops at any write leaves whole notes ${adapter ? "on an adapter" : "on the server"}`, { timeout: 120_000 }, async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), [base, root, saved] = ["base", "root", "saved"].map((name) => path.join(folder, name));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const first = new Store(base, { adapter }), project = await first.createProject({ title: "Garden" });
  const one = await first.createTask(project.id, { title: "Dig", body: "a ".repeat(200) }), two = await first.createTask(project.id, { title: "Plant" });
  const files = [one, two].map(({ id }) => path.join(root, path.relative(base, first.file(project.id, "tasks", id))));
  const before = await Promise.all([one, two].map(({ id }) => fs.readFile(first.file(project.id, "tasks", id), "utf8")));
  for (let at = 1; ; at++) {
    await fs.cp(base, root, { recursive: true });
    const store = new Store(root, { adapter }), { state, restore } = stopAt(t, at, { adapter });
    let error;
    try {
      await store.mutate(async () => {
        await store.updateTask(project.id, one.id, { title: "Dig the bed", body: "b ".repeat(400), revision: one.revision });
        await store.updateTask(project.id, two.id, { title: "Plant the beans", revision: two.revision });
        await store.createTask(project.id, { title: "Water" });
      });
    } catch (caught) { error = caught; } finally { restore(); }
    if (state.writes < at) { assert.equal(error, undefined); assert.ok(at > 20, `only ${at} writes`); return; }

    // The next start repairs. It can stop too, at each of its writes, and then the start after it repairs.
    const records = await fs.readdir(store.journal.root, { recursive: true }).then((names) => names.filter((name) => name.endsWith(".json")).sort(), () => []);
    if (!adapter) assert.ok(records.every((name) => path.basename(name) === "transaction.json"), "the version before this one finds the record");
    const committed = records.length > 0 && (await fs.readFile(path.join(store.journal.root, records.at(-1)), "utf8")).includes('"phase":"committed"');
    await fs.cp(root, saved, { recursive: true });
    const temporary = async () => (await fs.readdir(root, { recursive: true })).filter((name) => name.endsWith(".tmp")).sort(), had = await temporary();
    for (let again = 1, whole = false; !whole; again++) {
      const place = `write ${at}, then write ${again} of the repair`, stop = stopAt(t, again, { adapter });
      await new Store(root, { adapter }).journal.recover().catch((error) => { if (error.code !== "STOPPED") throw error; }).finally(stop.restore);
      whole = stop.state.writes < again;
      const next = new Store(root, { adapter }), snapshot = await next.snapshot(project.id), titles = snapshot.tasks.map(({ title }) => title).sort().join();
      assert.ok([...(committed ? [] : ["Dig,Plant"]), "Dig the bed,Plant the beans,Water"].includes(titles), `${place}: ${titles}`);
      if (titles === "Dig,Plant") assert.deepEqual(await Promise.all(files.map((file) => fs.readFile(file, "utf8"))), before, place);
      assert.deepEqual([await next.journal.issues(), snapshot.warnings, await fs.readdir(next.journal.root)], [[], [], []], place);
      assert.deepEqual((await temporary()).filter((name) => adapter || !had.includes(name)), [], `${place}: a temporary file of the repair stays`);
      if (whole) await next.createTask(project.id, { title: "After the stop" });
      await fs.rm(root, { recursive: true });
      if (!whole) await fs.cp(saved, root, { recursive: true });
    }
    await fs.rm(saved, { recursive: true });
  }
});

for (const adapter of [false, true]) test(`a save with one failed write leaves whole notes ${adapter ? "on an adapter" : "on the server"}`, { timeout: 120_000 }, async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), [base, root] = ["base", "root"].map((name) => path.join(folder, name));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const first = new Store(base, { adapter }), project = await first.createProject({ title: "Garden" }), card = await first.createTask(project.id, { title: "Dig", body: "a ".repeat(200) });
  const before = await fs.readFile(first.file(project.id, "tasks", card.id), "utf8");
  for (let at = 1; ; at++) {
    await fs.cp(base, root, { recursive: true });
    const store = new Store(root, { adapter }), { state, restore } = stopAt(t, at, { adapter, goesOn: true });
    const refused = await store.mutate(() => store.updateTask(project.id, card.id, { title: "Dig the bed", body: "b ".repeat(400), revision: card.revision })).then(() => false, () => true).finally(restore);
    if (state.writes < at) return assert.ok(at > 8, `only ${at} writes`);
    const now = await fs.readFile(onDisk(root, card.file), "utf8"); // with the new title the file has another name
    if (now !== before) assert.match(now, /title: Dig the bed\n[^]*(b ){400}/, `write ${at}`);
    const next = new Store(root, { adapter });
    const { warnings, tasks } = await next.snapshot(project.id);
    assert.deepEqual([warnings, await next.journal.issues()], [[], []], `write ${at}`);
    assert.equal(tasks[0].title, refused ? "Dig" : "Dig the bed", `write ${at}: a person sees an error only for a change that does not stay`);
    assert.deepEqual((await fs.readdir(root, { recursive: true })).filter((name) => name.endsWith(".tmp")), [], `write ${at} leaves no temporary file`);
    // The same process goes on for days, and then it starts again: that start must not undo what people saw meanwhile.
    await fs.rm(root, { recursive: true }); await fs.cp(base, root, { recursive: true });
    const busy = new Store(root, { adapter }), fault = stopAt(t, at, { adapter, goesOn: true });
    await busy.mutate(() => busy.updateTask(project.id, card.id, { title: "Dig the bed", body: "b ".repeat(400), revision: card.revision })).catch(() => {}).finally(fault.restore);
    await busy.mutate(() => busy.createTask(project.id, { title: "Later" }));
    const titles = async (one) => (await one.snapshot(project.id)).tasks.map(({ title }) => title).sort(), seen = await titles(busy), again = new Store(root, { adapter });
    assert.deepEqual([await titles(again), await again.journal.issues()], [seen, []], `write ${at}, then a save, then a restart`);
    await fs.rm(root, { recursive: true });
  }
});

test("a person who reads while a failed save ends gets the notes, not an error", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), store = new Store(root), { journal } = store, { release, persist } = journal;
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" }), read = () => store.snapshot(project.id).then(({ tasks }) => tasks.map(({ title }) => title), ({ message }) => message);
  let seen;
  journal.persist = async (...given) => { if (journal.active.phase === "committed") throw new Error("The disk is full."); return persist.apply(journal, given); };
  journal.release = async () => { journal.release = release; seen = await read(); await release.call(journal); };
  await assert.rejects(store.mutate(() => store.createTask(project.id, { title: "Dig" })), /disk is full/);
  assert.deepEqual([seen, await read(), await fs.readdir(journal.root)], [["Dig"], [], []]); // then the repair takes the refused card away
});

for (const adapter of [false, true]) test(`after a stop, the text of another program stays ${adapter ? "on an adapter" : "on the server"}`, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), store = new Store(root, { adapter });
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" }), card = await store.createTask(project.id, { title: "Dig" }), file = store.file(project.id, "tasks", card.id);
  await store.journal.start();
  await store.updateTask(project.id, card.id, { title: "Dig the bed", revision: card.revision });
  await store.journal.release(); // the "process" stops here
  const text = (await fs.readFile(file, "utf8")).replace("Dig the bed", "Written in Obsidian");
  await fs.writeFile(file, text);
  const next = new Store(root, { adapter });
  await next.snapshot(project.id);
  assert.equal(await fs.readFile(file, "utf8"), text);
  assert.deepEqual((await next.journal.issues()).map(({ files }) => files), [[path.relative(root, file)]]);
});

test("a lock that gives an error when it closes does not stop later saves", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new Store(root), project = await store.createProject({ title: "Garden" }), { journal } = store, acquire = journal.acquire;
  t.mock.method(journal, "acquire", async () => {
    await acquire.call(journal);
    const { handle } = journal, close = handle.close.bind(handle);
    handle.close = async () => { await close(); throw new Error("EIO"); };
  }, { times: 1 });
  await store.mutate(() => store.createTask(project.id, { title: "Dig" }));
  await store.mutate(() => store.createTask(project.id, { title: "Later" }));
  assert.deepEqual((await store.snapshot(project.id)).tasks.map(({ title }) => title).sort(), ["Dig", "Later"]);
});

test("a repaired note has the mode of a saved note, also when the notes are on another disk", async (t) => {
  const { root, project, file, text } = await prepared(t, false), [before, { mode }, { rename }] = [await fs.readFile(file, "utf8"), await fs.stat(file), fs];
  await fs.writeFile(file, text); // the note has the new text already
  for (const disks of [1, 2]) {
    const saved = `${root}-${disks}`;
    t.after(() => fs.rm(saved, { recursive: true, force: true }));
    await fs.cp(root, saved, { recursive: true });
    if (disks === 2) t.mock.method(fs, "rename", async (from, to) => {
      if (from.includes("journal") !== to.includes("journal")) throw Object.assign(new Error("EXDEV"), { code: "EXDEV" });
      return rename(from, to);
    });
    await new Store(saved).snapshot(project.id);
    const note = path.join(saved, path.relative(root, file));
    assert.deepEqual([await fs.readFile(note, "utf8"), (await fs.stat(note)).mode], [before, mode], `${disks} disks`);
  }
});

test("a damaged record is kept as an issue, and the start goes on", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), store = new Store(root);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" }), id = "01234567-89ab-4cde-8f01-23456789abcd", folder = path.join(store.journal.root, id);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, "transaction.json"), '{"id":"0123');
  const next = new Store(root);
  assert.equal((await next.snapshot(project.id)).project.title, "Garden");
  assert.deepEqual(await next.journal.issues(), [{ id, files: [] }]);
});

test("a record that names a temporary file outside the vault is refused, and that file stays", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), root = path.join(folder, "root"), store = new Store(root);
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" }), id = "01234567-89ab-4cde-8f01-23456789abcd", own = path.join(store.journal.root, id);
  await fs.writeFile(path.join(folder, "keep.tmp"), "mine");
  await fs.mkdir(own, { recursive: true });
  await fs.writeFile(path.join(own, "transaction.json"), JSON.stringify({ id, phase: "active", moves: [], files: [{ path: "Projects/gone.md", before: null, after: [], temporary: "../keep.tmp" }] }));
  await assert.rejects(new Store(root).snapshot(project.id), { status: 400 });
  assert.equal(await fs.readFile(path.join(folder, "keep.tmp"), "utf8"), "mine");
});

test("a link in the journal is refused, and what it points to stays", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), root = path.join(folder, "root"), outside = path.join(folder, "outside"), store = new Store(root);
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" }), id = "01234567-89ab-4cde-8f01-23456789abcd";
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, "transaction.json"), JSON.stringify({ id, phase: "committed", files: [], moves: [] }));
  await fs.mkdir(store.journal.root, { recursive: true });
  await fs.symlink(outside, path.join(store.journal.root, id));
  await assert.rejects(new Store(root).snapshot(project.id), { status: 400 });
  assert.deepEqual(await fs.readdir(outside), ["transaction.json"]);
});

// A save that is prepared but has not changed the note yet: `stop` is the state on disk at that moment.
async function prepared(t, adapter) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), store = new Store(root, { adapter });
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" }), card = await store.createTask(project.id, { title: "Dig", body: "One line.\nThe last line.\n" }), file = store.file(project.id, "tasks", card.id);
  await store.journal.start();
  const text = (await fs.readFile(file, "utf8")).replace("title: Dig", "title: Dig the bed"), temporary = `${file}.new.tmp`;
  await fs.writeFile(temporary, text);
  await store.journal.stage(file, text, temporary);
  await store.journal.release(); // the "process" stops here
  return { root, project, file, text, backup: path.join(store.journal.root, store.journal.active.id, store.journal.active.files[0].backup) };
}

test("on an adapter, lines that a person deleted after a stop stay deleted", async (t) => {
  const { root, project, file } = await prepared(t, true), shorter = (await fs.readFile(file, "utf8")).replace("The last line.\n", "");
  await fs.writeFile(file, shorter);
  const next = new Store(root, { adapter: true });
  await next.snapshot(project.id);
  assert.equal(await fs.readFile(file, "utf8"), shorter);
  assert.deepEqual((await next.journal.issues()).map(({ files }) => files), [[path.relative(root, file)]]);
});

for (const [name, damage] of [["damaged", (file) => fs.truncate(file, 10)], ["lost", (file) => fs.rm(file)]]) test(`a ${name} backup does not replace a whole note`, async (t) => {
  const { root, project, file, text, backup } = await prepared(t, false);
  await fs.writeFile(file, text); // the note has the new text already
  await damage(backup);
  const next = new Store(root);
  assert.deepEqual((await next.snapshot(project.id)).tasks.map(({ title }) => title), ["Dig the bed"]);
  assert.deepEqual((await next.journal.issues()).map(({ files }) => files), [[path.relative(root, file)]]);
});

for (const adapter of [false, true]) test(`a restore of a backup that stops leaves the old notes ${adapter ? "on an adapter" : "on the server"}, also when its repair stops`, { timeout: 120_000 }, async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-stopped-")), root = path.join(folder, "root"), saved = path.join(folder, "saved"), store = new Store(root, { adapter });
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const project = await store.createProject({ title: "Garden" });
  await store.createTask(project.id, { title: "Dig" });
  // As in restoreBackup: the folder goes away and the restored one takes its place.
  await store.journal.start();
  const staging = path.join(store.journal.root, store.journal.active.id, "restore"), projects = path.join(root, "Projects");
  await fs.mkdir(path.join(staging, "old"), { recursive: true });
  await fs.mkdir(path.join(staging, "new", "Projects"), { recursive: true });
  await store.journal.move(projects, path.join(staging, "old", "Projects"));
  await store.journal.move(path.join(staging, "new", "Projects"), projects);
  await store.journal.release();
  await fs.cp(root, saved, { recursive: true });
  for (let again = 1, whole = false; !whole; again++) {
    const stop = stopAt(t, again, { adapter });
    await new Store(root, { adapter }).journal.recover().catch((error) => { if (error.code !== "STOPPED") throw error; }).finally(stop.restore);
    whole = stop.state.writes < again;
    const next = new Store(root, { adapter });
    assert.deepEqual([(await next.snapshot(project.id)).tasks.map(({ title }) => title), await next.journal.issues()], [["Dig"], []], `write ${again} of the repair`);
    await fs.rm(root, { recursive: true }); await fs.cp(saved, root, { recursive: true });
  }
});
