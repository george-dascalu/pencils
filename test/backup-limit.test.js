// Owner request (improvement report, item 2): the automatic backups of the last 7 days stay, and one
// for each of the 4 weeks before. The backups that a person made stay, whatever their age.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../server/store.js";
import { backupsToPrune } from "../server/recovery.js";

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

  await store.mutate(() => store.createProject({ title: "First edit of the day" }));

  const left = await fs.readdir(folder), automatic = (await store.backups()).filter((b) => b.reason === AUTO);
  assert.equal(automatic.length, 11, "7 days and 4 weeks");
  assert.equal(left.filter((name) => name.endsWith(".zip")).length, 12, "11 automatic archives and the person's own");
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
