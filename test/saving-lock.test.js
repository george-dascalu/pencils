// The Pencils server and the plugin in Obsidian can use one folder. Only one of them saves at a time.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { SavingLock } from "../server/saving-lock.js";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function folder(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-lock-"));
  await fs.mkdir(path.join(root, ".pencils"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const lock = (owner, more) => Object.assign(new SavingLock(fs, root, owner), more);
  return { root, lock, file: path.join(root, ".pencils", "saving.lock") };
}

// A program of its own: adds 1 to a number in a file, many times, under the lock.
if (process.send && process.argv[2] === "count") {
  const [, , , root, owner, times] = process.argv, lock = new SavingLock(fs, root, owner), file = path.join(root, "number");
  for (let n = 0; n < Number(times); n++) {
    await lock.take();
    const now = Number(await fs.readFile(file, "utf8"));
    await fs.writeFile(file, String(now + 1));
    await lock.give();
  }
  process.disconnect();
} else {
  test("two programs that save at the same time lose nothing", async (t) => {
    const { root } = await folder(t);
    await fs.writeFile(path.join(root, "number"), "0");
    const kids = ["server", "plugin"].map((owner) => fork(fileURLToPath(import.meta.url), ["count", root, owner, "300"]));
    const codes = await Promise.all(kids.map((kid) => once(kid, "exit")));
    assert.deepEqual(codes.map(([code]) => code), [0, 0]);
    assert.equal(await fs.readFile(path.join(root, "number"), "utf8"), "600");
  });

  test("a save waits for the save of the other program", async (t) => {
    const { lock } = await folder(t), server = lock("server"), plugin = lock("plugin"), steps = [];
    await server.take();
    const second = plugin.take().then(() => steps.push("plugin"));
    await wait(60);
    steps.push("server");
    await server.give();
    await second;
    assert.deepEqual(steps, ["server", "plugin"]);
    await plugin.give();
  });

  test("a lock tells if the other program saved after the last save here", async (t) => {
    const { lock } = await folder(t), server = lock("server"), plugin = lock("plugin"), save = async (one) => { const other = await one.take(); await one.give(); return other; };
    await save(server);
    assert.equal(await save(server), false);
    assert.equal(await save(plugin), true);
    assert.equal(await save(server), true);
    assert.equal(await save(server), false);
  });

  test("the other program takes the lock of a program that stopped, but not of one that works", async (t) => {
    const { lock } = await folder(t), stopped = lock("server"), plugin = lock("plugin", { patience: 300 });
    await stopped.take();
    clearInterval(stopped.beat); // it stopped: nothing touches the file
    const at = performance.now();
    await plugin.take();
    assert.ok(performance.now() - at >= 290);
    await plugin.give();

    const slow = lock("server", { pulse: 50 });
    await slow.take();
    let taken = false;
    const second = plugin.take().then(() => { taken = true; });
    await wait(600);
    assert.equal(taken, false);
    await slow.give();
    await second;
    await plugin.give();
  });

  test("a program that starts again has its old lock at once, so its repair comes first", async (t) => {
    const { lock } = await folder(t), stopped = lock("server"), again = lock("server"), plugin = lock("plugin", { patience: 400 });
    await stopped.take();
    clearInterval(stopped.beat);
    const second = plugin.take(), at = performance.now();
    await again.take();
    assert.ok(performance.now() - at < 200);
    await stopped.give(); // it is not its lock now
    await assert.rejects(stopped.touch(true), { status: 423 });
    await again.touch(true);
    await again.give();
    await second;
    await plugin.give();
  });

  test("a save that lost its lock stops", async (t) => {
    const { lock, file } = await folder(t), server = lock("server");
    await server.take();
    await fs.writeFile(file, "plugin 1");
    await assert.rejects(server.touch(true), { status: 423 });
    await server.give();
    assert.equal(await fs.readFile(file, "utf8"), "plugin 1");
  });

  test("a save does not wait without an end", async (t) => {
    const { lock } = await folder(t), server = lock("server"), plugin = lock("plugin", { longest: 200 });
    await server.take();
    await assert.rejects(plugin.take(), { status: 423, message: /saves now/ });
    await server.give();
    await plugin.take();
    await plugin.give();
  });

  test("a folder that is not there gets no files", async (t) => {
    const { root } = await folder(t), gone = path.join(root, "not here");
    await assert.rejects(new SavingLock(fs, gone, "server").take(), { code: "ENOENT" });
    await assert.rejects(fs.stat(gone), { code: "ENOENT" });
  });

  test("the pulse finds a lost lock, and the save then stops", async (t) => {
    const { lock, file } = await folder(t), one = lock("server", { pulse: 300 });
    await one.take();
    await fs.writeFile(file, "plugin x"); // after a stop of the computer the other program took it
    await wait(350);
    await assert.rejects(one.touch(), { status: 423 });
    await assert.rejects(one.touch(true), { status: 423 });
    await one.give();
    assert.equal(await fs.readFile(file, "utf8"), "plugin x");
    await fs.rm(file);
    await one.take();
    await one.touch(true);
    await one.give();
  });

  // The program sleeps after it read its lock file, one time, and the other program takes the lock in that time.
  const asleep = (file, more = () => fs.writeFile(file, "plugin x")) => { let slept = false; return { ...fs, async readFile(...all) {
    const text = await fs.readFile(...all);
    if (all[0] === file && !slept) { slept = true; await more(); }
    return text;
  } }; };

  test("after a sleep each check looks at the file, also when the pulse looks at the same moment", async (t) => {
    const { lock, file } = await folder(t), one = lock("server");
    await one.take();
    one.touched = -Infinity;
    await fs.writeFile(file, "plugin x");
    const both = await Promise.allSettled([one.touch(), one.touch()]);
    assert.deepEqual(both.map(({ reason }) => reason?.status), [423, 423]);
    await one.give();
  });

  test("a sleep in the check itself is no reason to write", async (t) => {
    const { root, file } = await folder(t), one = new SavingLock(asleep(file, async () => { await fs.writeFile(file, "plugin x"); await wait(60); }), root, "server");
    one.patience = 100;
    await one.take();
    clearInterval(one.beat);
    await assert.rejects(one.touch(true), { status: 423 });
  });

  for (const [what, change] of [["goes away", (file) => fs.rm(file)], ["gets another owner", (file) => fs.writeFile(file, "plugin x")]]) test(`a lock file that ${what} in the check is a lost lock`, async (t) => {
    const { root, file } = await folder(t), one = new SavingLock({ ...fs, async utimes(...all) { await change(file); return fs.utimes(...all); } }, root, "server");
    await one.take();
    await assert.rejects(one.touch(true), { status: 423 });
    await assert.rejects(one.touch(), { status: 423 });
    await one.give();
  });

  test("a start that sleeps before it writes its lock waits until the other program knows that it lost the lock", async (t) => {
    const { root, lock, file } = await folder(t), other = lock("plugin", { pulse: 200 });
    await fs.writeFile(file, "server old");
    const again = Object.assign(new SavingLock({ ...fs, async writeFile(...all) { if (all[0] === file && !all[2]) { await fs.rm(file); await other.take(); clearInterval(other.beat); await wait(60); } return fs.writeFile(...all); } }, root, "server"), { patience: 100, pulse: 200 });
    await again.take();
    await assert.rejects(other.touch(), { status: 423 });
    await again.touch(true);
    await again.give();
  });

  test("a disk that gives a moved file another number is no reason to wait", async (t) => {
    const { root, file } = await folder(t), moved = { ...fs, stat: async (...all) => { const stat = await fs.stat(...all); return Object.assign(stat, { ino: all[0] === file ? 1 : 2 }); } };
    await fs.writeFile(file, "server old");
    await Object.assign(new SavingLock(moved, root, "plugin"), { patience: 50, longest: 500 }).take();
  });

  test("a program that sleeps at the end of its save does not take the lock of the other one away", async (t) => {
    const { root, file } = await folder(t), one = new SavingLock(asleep(file), root, "server");
    await one.take();
    await one.give();
    assert.equal(await fs.readFile(file, "utf8"), "plugin x");
  });

  test("a program that wakes up at the moment of the takeover keeps its lock", async (t) => {
    const { root, lock, file } = await folder(t), one = lock("server");
    await one.take();
    clearInterval(one.beat);
    let first = true;
    const disk = { ...fs, ...Object.fromEntries(["rm", "rename"].map((call) => [call, async (...all) => { if (first && all[0] === file) { first = false; await one.touch(true); } return fs[call](...all); }])) };
    const other = Object.assign(new SavingLock(disk, root, "plugin"), { patience: 100, longest: 150 });
    await assert.rejects(other.take(), { status: 423 });
    await one.touch(true);
    await one.give();
    assert.deepEqual(await fs.readdir(path.dirname(file)), ["saving.last"]);
  });

  test("a start does not write over the lock that the other program took at this moment", async (t) => {
    const { root, file } = await folder(t), again = Object.assign(new SavingLock(asleep(file), root, "server"), { longest: 100 });
    await fs.writeFile(file, "server old");
    await assert.rejects(again.take(), { status: 423 });
    assert.equal(await fs.readFile(file, "utf8"), "plugin x");
  });

  test("after a lost lock the next save looks at the files again", async (t) => {
    const { root, lock, file } = await folder(t), one = lock("server"), plugin = lock("plugin");
    await one.take();
    await fs.rm(file);
    await plugin.take(); await plugin.give();
    await fs.writeFile(path.join(root, ".pencils", "saving.last"), "server"); // it slept before this write
    await assert.rejects(one.touch(true), { status: 423 });
    await one.give();
    assert.equal(await one.take(), true);
    await one.give();
    assert.equal(await one.take(), false);
    await one.give();
  });

  test("a lock that cannot start its save goes away", async (t) => {
    const { root, lock, file } = await folder(t), full = Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    const disk = { ...fs, writeFile: (path, ...more) => (path.endsWith("saving.last") ? Promise.reject(full) : fs.writeFile(path, ...more)) };
    const one = Object.assign(new SavingLock(disk, root, "server"), { pulse: 10 });
    await assert.rejects(one.take(), { code: "ENOSPC" });
    await assert.rejects(fs.readFile(file), { code: "ENOENT" });
    await lock("plugin").take();
  });

}
