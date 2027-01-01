// What the plugin for Obsidian needs from the store: hidden temporary files, a start in two steps, and two answers that
// the server uses itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { onDisk } from "./on-disk.js";

const folder = async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-adapter-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
};

test("on an adapter no temporary file is beside a note, and a start removes one that a stop left", async (t) => {
  const root = await folder(t), store = new Store(root, { adapter: true }), project = await store.createProject({ title: "Garden" }), opened = [], { open } = fs;
  t.mock.method(fs, "open", (file, ...rest) => { opened.push(path.relative(root, file)); return open(file, ...rest); });
  const card = await store.mutate(() => store.createTask(project.id, { title: "Dig" }));
  await store.mutate(() => store.updateTask(project.id, card.id, { title: "Dig the bed", revision: card.revision }));
  await store.mutate(() => store.createDocument(project.id, { title: "Plan" }));
  const temporary = opened.filter((name) => name.endsWith(".tmp"));
  assert.ok(temporary.length > 3);
  assert.deepEqual(temporary.filter((name) => !name.startsWith(".pencils/")), []);
  const left = path.join(root, ".pencils", "tmp", "left.tmp");
  await fs.writeFile(left, "a part");
  await new Store(root, { adapter: true }).init();
  await assert.rejects(fs.access(left), { code: "ENOENT" });
});

test("the first step of a start changes no note, and the second one can run in a save", async (t) => {
  const root = await folder(t), first = new Store(root), project = await first.createProject({ title: "Garden" });
  first.close();
  const plain = onDisk(root, "Projects", project.id, "tasks", "t-plain001.md");
  await fs.mkdir(path.dirname(plain), { recursive: true });
  await fs.writeFile(plain, `---\nid: t-plain001\nkind: task\nproject: ${project.id}\ntitle: From another app\ntype: task\nstatus: backlog\npriority: medium\n---\n`);
  const before = await fs.readFile(plain, "utf8"), store = new Store(root, { adapter: true });
  store.initialise = store.prepare;
  await store.init();
  assert.equal(await fs.readFile(plain, "utf8"), before);
  // A failure in the save takes all of the upgrade back.
  await assert.rejects(store.mutate(async () => { await store.upgrade(); throw new Error("stop"); }), /stop/);
  assert.equal(await fs.readFile(plain, "utf8"), before);
  await store.mutate(() => store.upgrade());
  assert.match(await fs.readFile(plain, "utf8"), /key: GARDEN-1/);
});

test("a new store on an adapter makes its folders before it writes", async (t) => {
  const root = await folder(t), store = new Store(root, { adapter: true });
  await store.prepare();
  assert.deepEqual((await fs.readdir(root)).sort(), [".pencils", "Organisations", "Projects"]);
});

test("the store knows its own write from one of another program", async (t) => {
  const root = await folder(t), store = new Store(root), project = await store.createProject({ title: "Garden" });
  t.after(() => store.close());
  const card = await store.createTask(project.id, { title: "Dig" }), file = store.file(project.id, "tasks", card.id);
  assert.equal(await store.ownWrite(file), true);
  assert.equal(await store.ownWrite(file), false); // each write is told one time
  await store.updateTask(project.id, card.id, { title: "Dig the bed", revision: card.revision });
  await fs.appendFile(file, "Written elsewhere\n");
  assert.equal(await store.ownWrite(file), false);
  assert.equal(await store.ownWrite(onDisk(root, "Projects", "no.md")), false);
});

test("the next card of a repeat is made one time, also for a card that another program marked as done", async (t) => {
  const root = await folder(t), store = new Store(root), project = await store.createProject({ title: "Garden" });
  t.after(() => store.close());
  const card = await store.createTask(project.id, { title: "Water", due: "2026-12-30", recurrence: { unit: "day", interval: 2 } });
  const { config, record } = { config: (await store.read(store.file(project.id, "project"))).data.schema, record: await store.read(store.file(project.id, "tasks", card.id)) };
  const done = { ...record.data, status: "done" };
  const id = await store.nextRepeat(project.id, done, record.data, record.body, config);
  assert.equal((await store.read(store.file(project.id, "tasks", id))).data.due, "2027-01-01");
  assert.equal(await store.nextRepeat(project.id, done, record.data, record.body, config), id);
  assert.equal(await store.nextRepeat(project.id, { ...done, recurrence_next: id }, record.data, record.body, config), undefined);
  assert.equal(await store.nextRepeat(project.id, done, done, record.body, config), undefined); // it was done before
});
