// Owner request (improvement report, item 2): the automatic backups of the last 7 days stay, and one
// for each of the 4 weeks before. The backups that a person made stay, whatever their age.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../server/store.js";
import { backupsToPrune } from "../server/recovery.js";
import { onDisk } from "./on-disk.js";

const AUTO = "automatic before first edit of the day";
const day = (n) => new Date(Date.UTC(2026, 11, 29) - n * 86_400_000).toISOString();
const made = (n, reason = AUTO, extra = {}) => ({ id: `b${n}${reason === AUTO ? "" : "-own"}`, created: day(n), reason, ...extra });

test("7 daily and 4 weekly automatic backups stay; the others go", () => {
  // 29 December 2026 is a Tuesday. One backup on each of the last 60 days.
  const backups = Array.from({ length: 60 }, (_, n) => made(n));
  const kept = backups.filter((b) => !backupsToPrune(backups).includes(b.id)).map((b) => b.created.slice(0, 10));
  assert.deepEqual(kept, [
    "2026-12-29", "2026-12-28", "2026-12-27", "2026-12-26", "2026-12-25", "2026-12-24", "2026-12-23",
    // The newest backup of each of the 4 weeks (Monday to Sunday) before those days.
    "2026-12-22", "2026-12-20", "2026-12-13", "2026-12-06",
  ]);
});

test("days without a backup do not use up the 7 days, and a person's backups always stay", () => {
  const backups = [made(0), made(3), made(40), made(41), made(100), made(200, "manual"), made(300, "before restore"), made(400, "uploaded backup")];
  assert.deepEqual(backupsToPrune(backups), []);
  // A second automatic backup on one day: the newer one stays.
  const twice = [{ ...made(0), id: "late", created: "2026-12-29T18:00:00.000Z" }, { ...made(0), id: "early", created: "2026-12-29T06:00:00.000Z" }];
  assert.deepEqual(backupsToPrune(twice), ["early"]);
  // An id that is not a plain name never reaches the file system.
  assert.deepEqual(backupsToPrune([...Array.from({ length: 40 }, (_, n) => made(n)), { ...made(50), id: "../x" }]).includes("../x"), false);
});

// F0.24-11: the start numbers the cards that another app made while the server was away. That write
// can be the day's first, whose backup waited for the start that waited for it: the server never came up.
test("the server starts when the start itself makes the day's backup", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-start-"), store = new Store(root);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await store.init();
  const project = await store.createProject({ title: "Edited in another app" }), card = await store.createTask(project.id, { title: "First" });
  store.close();
  const file = onDisk(root, card.file), text = await fs.readFile(file, "utf8");
  await fs.writeFile(path.join(path.dirname(file), "t-outside.md"), text.replaceAll(card.id, "t-outside").replace(/^(number|key): .*\n/gm, ""));
  await fs.rm(path.join(root, ".backups"), { recursive: true, force: true });
  const reopened = new Store(root);
  t.after(() => reopened.close());
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, 5000, "never"); });
  assert.equal(await Promise.race([reopened.init().then(() => "started"), late]), "started");
  clearTimeout(timer);
  const backups = await reopened.backups();
  assert.deepEqual(backups.map((b) => b.reason), [AUTO]);
  await reopened.verifyBackup(backups[0].id);
  assert.equal((await reopened.snapshot(project.id)).tasks.find((t) => t.id === "t-outside").number, card.number + 1);
});

test("a new automatic backup removes the files of the old ones, and nothing else", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-limit-"), store = new Store(root), folder = path.join(root, ".backups");
  await store.init();
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  await fs.mkdir(folder, { recursive: true });
  // Skip today: the store makes today's backup itself.
  for (let n = 1; n <= 45; n++) {
    await fs.writeFile(path.join(folder, `b${n}.zip`), "zip");
    await fs.writeFile(path.join(folder, `b${n}.json`), JSON.stringify({ ...made(n), created: new Date(Date.now() - n * 86_400_000).toISOString() }));
  }
  await fs.mkdir(path.join(folder, "old-files.files"));
  await fs.writeFile(path.join(folder, "old-files.files", "card.md"), "card");
  await fs.writeFile(path.join(folder, "old-files.json"), JSON.stringify({ id: "old-files", created: new Date(Date.now() - 44.5 * 86_400_000).toISOString(), reason: AUTO, format: "directory" }));
  await fs.writeFile(path.join(folder, "mine.zip"), "zip");
  await fs.writeFile(path.join(folder, "mine.json"), JSON.stringify({ id: "mine", created: new Date(Date.now() - 300 * 86_400_000).toISOString(), reason: "manual" }));
  await fs.writeFile(path.join(folder, "notes.txt"), "not a backup");
  // A person's archive whose metadata is damaged, and a stray automatic record that names it.
  await fs.writeFile(path.join(folder, "mine2.zip"), "zip");
  await fs.writeFile(path.join(folder, "mine2.json"), "{ damaged");
  await fs.writeFile(path.join(folder, "stray.json"), JSON.stringify({ id: "mine2", created: new Date(Date.now() - 44.2 * 86_400_000).toISOString(), reason: AUTO }));
  // An archive whose own metadata file names another id, and a stray record that names the archive.
  await fs.writeFile(path.join(folder, "x1.zip"), "zip");
  await fs.writeFile(path.join(folder, "x1.json"), JSON.stringify({ id: "y1", created: new Date(Date.now() - 44.3 * 86_400_000).toISOString(), reason: AUTO }));
  await fs.writeFile(path.join(folder, "z1.json"), JSON.stringify({ id: "x1", created: new Date(Date.now() - 44.4 * 86_400_000).toISOString(), reason: AUTO }));

  await store.mutate(() => store.createProject({ title: "First edit of the day" }));

  const left = await fs.readdir(folder), automatic = (await store.backups()).filter((b) => b.reason === AUTO && !["mine2", "x1", "y1"].includes(b.id));
  assert.equal(automatic.length, 11, "7 days and 4 weeks");
  assert.equal(left.filter((name) => name.endsWith(".zip")).length, 14, "11 automatic archives, the person's two and the misnamed one");
  assert.ok(left.includes("mine2.zip") && left.includes("x1.zip"), "an archive goes only if the metadata file of its own name says so");
  assert.ok(left.includes("mine.zip") && left.includes("mine.json") && left.includes("notes.txt"));
  assert.equal(left.includes("old-files.files") || left.includes("old-files.json"), false);
  assert.equal(left.includes("b45.zip") || left.includes("b45.json"), false);
});

test("a failed removal does not stop the edit that started the backup", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-limit-"), store = new Store(root);
  await store.init();
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  store.pruneBackups = async () => { throw new Error("disk"); };
  const errors = t.mock.method(console, "error", () => {});
  const project = await store.mutate(() => store.createProject({ title: "Still saved" }));
  assert.ok(project.id);
  assert.match(String(errors.mock.calls[0]?.arguments[0]), /Backups: .*disk/);
});

// From the independent review of the first version.
test("a copied or edited metadata file never sends a kept backup away", () => {
  const forty = Array.from({ length: 40 }, (_, n) => made(n));
  // Today's backup, listed twice (a sync tool's copy of its metadata).
  assert.deepEqual(backupsToPrune([made(0), made(0), made(1)]), []);
  // An old automatic record that names a person's backup, and one that names today's backup.
  assert.equal(backupsToPrune([...forty, { ...made(60), id: "b200-own" }, made(200, "manual")]).includes("b200-own"), false);
  assert.equal(backupsToPrune([...forty, { ...made(60), id: "b0" }]).includes("b0"), false);
});

test("backups dated in the future use no day or week, and weeks without a backup use none", () => {
  const now = Date.UTC(2026, 11, 29, 12);
  const future = Array.from({ length: 60 }, (_, n) => ({ ...made(-n - 2), id: `f${n}` }));
  assert.deepEqual(backupsToPrune([...future, made(0)], now), []);
  const kept = (list) => list.filter((b) => !backupsToPrune(list, now).includes(b.id)).length;
  assert.equal(kept([...future, ...Array.from({ length: 60 }, (_, n) => made(n))]), 60 + 11);
  // 7 days, then backups in 5 different weeks, two of them with a second backup.
  const gaps = [0, 1, 2, 3, 4, 5, 6, 10, 11, 30, 31, 60, 90, 120].map((n) => made(n));
  assert.deepEqual(backupsToPrune(gaps, now), ["b11", "b31", "b120"]);
});

test("a restore that is the first write of the day keeps the backup it restores, and all the others", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-limit-"), store = new Store(root), folder = path.join(root, ".backups");
  await store.init();
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  const project = await store.createProject({ title: "Before the damage" });
  await store.createTask(project.id, { title: "Keep this card" });
  const old = await store.createBackup(AUTO), file = path.join(folder, `${old.id}.json`);
  await fs.writeFile(file, JSON.stringify({ ...JSON.parse(await fs.readFile(file, "utf8")), created: new Date(Date.now() - 50 * 86_400_000).toISOString() }));
  for (let n = 1; n <= 45; n++) {
    await fs.writeFile(path.join(folder, `b${n}.zip`), "zip");
    await fs.writeFile(path.join(folder, `b${n}.json`), JSON.stringify({ ...made(n), created: new Date(Date.now() - n * 86_400_000).toISOString() }));
  }
  // The store believes that no backup exists today: the restore is the first write of the day.
  for (const b of await store.backups()) if (b.created.startsWith(new Date().toISOString().slice(0, 10))) await fs.rm(path.join(folder, `${b.id}.json`));
  store.lastBackupDay = null;
  store.pruneDue = false;

  await store.restoreBackup(old.id);

  const left = await fs.readdir(folder);
  assert.ok(left.includes(`${old.id}.zip`) && left.includes(`${old.id}.json`), "the restored backup stays");
  assert.ok(left.includes("b45.zip") && left.includes("b30.zip"), "no backup goes on the day of a restore");
  assert.equal((await store.snapshot(project.id)).tasks[0].title, "Keep this card");
});

test("one backup that cannot be removed does not keep the older ones", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-limit-"), store = new Store(root), folder = path.join(root, ".backups");
  await store.init();
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  await fs.mkdir(folder, { recursive: true });
  for (let n = 1; n <= 45; n++) {
    // A folder in the place of an archive: its removal fails.
    if (n === 40) { await fs.mkdir(path.join(folder, "b40.zip")); await fs.writeFile(path.join(folder, "b40.zip", "x"), "x"); }
    else await fs.writeFile(path.join(folder, `b${n}.zip`), "zip");
    await fs.writeFile(path.join(folder, `b${n}.json`), JSON.stringify({ ...made(n), created: new Date(Date.now() - n * 86_400_000).toISOString() }));
  }
  const errors = t.mock.method(console, "error", () => {});
  await store.mutate(() => store.createProject({ title: "First edit of the day" }));
  const left = await fs.readdir(folder);
  assert.ok(left.includes("b40.json"), "the one that failed is listed, for the next day");
  assert.equal(left.includes("b45.zip") || left.includes("b45.json") || left.includes("b41.zip"), false);
  assert.match(String(errors.mock.calls[0]?.arguments[0]), /Backups: b40 stays/);
});

test("a first write that fails removes nothing; the next write that works does", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-limit-"), store = new Store(root), folder = path.join(root, ".backups");
  await store.init();
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  await fs.mkdir(folder, { recursive: true });
  for (let n = 1; n <= 45; n++) {
    await fs.writeFile(path.join(folder, `b${n}.zip`), "zip");
    await fs.writeFile(path.join(folder, `b${n}.json`), JSON.stringify({ ...made(n), created: new Date(Date.now() - n * 86_400_000).toISOString() }));
  }
  const prune = t.mock.method(store, "pruneBackups");
  await assert.rejects(store.mutate(() => { throw new Error("refused"); }), /refused/);
  assert.ok((await fs.readdir(folder)).includes("b45.zip"));
  assert.equal(prune.mock.callCount(), 0);
  await store.mutate(() => store.createProject({ title: "The next edit" }));
  assert.equal((await fs.readdir(folder)).includes("b45.zip"), false);
  // One removal for each day's backup, not one for each write.
  await store.mutate(() => store.createProject({ title: "One more edit" }));
  assert.equal(prune.mock.callCount(), 1);
});

test("the removal refuses a backups folder that is a link out of the vault", async (t) => {
  const root = await fs.mkdtemp("/tmp/pencils-backup-limit-"), outside = await fs.mkdtemp("/tmp/pencils-backup-outside-"), store = new Store(root);
  await store.init();
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); await fs.rm(outside, { recursive: true, force: true }); });
  for (let n = 1; n <= 45; n++) {
    await fs.writeFile(path.join(outside, `b${n}.zip`), "zip");
    await fs.writeFile(path.join(outside, `b${n}.json`), JSON.stringify({ ...made(n), created: new Date(Date.now() - n * 86_400_000).toISOString() }));
  }
  await fs.rm(path.join(root, ".backups"), { recursive: true, force: true });
  await fs.symlink(outside, path.join(root, ".backups"));
  await assert.rejects(store.pruneBackups());
  assert.equal((await fs.readdir(outside)).length, 90);
});
