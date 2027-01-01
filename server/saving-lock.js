// One save at a time in a folder that two programs of one computer use: the server, and the plugin in Obsidian.
// The lock is a file that only one program can make. Its owner touches it. A lock that stays the same for `patience` of
// the other program's own running time has no owner any more, so a computer that sleeps in a save loses no lock.
// A phone does not use this lock: its changes come through Sync, and the store joins them.
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Problem } from "./problem.js";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const gone = (error) => { if (error.code !== "ENOENT") throw error; return null; };

export class SavingLock {
  patience = 5000;
  pulse = 1000;
  longest = 30_000;
  // `fs` is fs.promises of Node, which Obsidian on a desktop has too. `owner` is "server" or "plugin".
  constructor(fs, folder, owner) {
    Object.assign(this, { fs, owner, file: path.join(folder, ".pencils", "saving.lock"), last: path.join(folder, ".pencils", "saving.last") });
  }
  // True: the other program saved after the last save of this one, so a file can have another name now.
  async take() {
    const start = performance.now(), token = `${this.owner} ${randomUUID()}`;
    let seen, since = start, touched;
    for (;;) {
      touched = performance.now();
      if (await this.make(token)) break;
      // From before a stop. The repair of that save comes first, and the other program waits for it.
      const old = await this.read();
      if (old?.startsWith(`${this.owner} `) && (await this.renew()) && (await this.read()) === old) {
        await this.fs.writeFile(this.file, token);
        if (performance.now() - touched > this.patience / 2) await wait(this.pulse); // it slept: the other program perhaps had the lock, and sees in this time that it lost it
        break;
      }
      const look = await this.look(), now = performance.now();
      if (look !== seen) { seen = look; since = now; }
      else if (look && now - since > this.patience) await this.remove(async (file) => (await this.look(file)) === seen);
      if (now - start > this.longest) throw new Problem(423, `${this.owner === "server" ? "Obsidian" : "The Pencils app"} saves now. Try again in a moment.`);
      await wait(4);
    }
    const missed = this.lost; // it slept, and the other program saved in that time
    Object.assign(this, { token, lost: false, touched, beat: setInterval(() => this.touch().catch(() => {}), this.pulse) });
    this.beat.unref?.();
    try {
      const other = (await this.fs.readFile(this.last, "utf8").catch(gone)) !== this.owner;
      if (other) await this.fs.writeFile(this.last, this.owner);
      return other || missed;
    } catch (error) { await this.give().catch(() => {}); throw error; } // such as a full disk: the other program must not wait for this one
  }
  // The folder must be there, so nothing makes an empty one while its disk is away.
  async make(token) {
    try { await this.fs.writeFile(this.file, token, { flag: "wx" }); return true; } catch (error) {
      if (error.code === "EEXIST") return false;
      if (error.code !== "ENOENT") throw error;
      await this.fs.mkdir(path.dirname(this.file)).catch((error) => { if (error.code !== "EEXIST") throw error; });
      return false;
    }
  }
  async look(file = this.file) { const stat = await this.fs.stat(file).catch(gone); return stat && `${stat.mtimeMs} ${await this.read(file)}`; }
  read(file = this.file) { return this.fs.readFile(file, "utf8").catch(gone); }
  async held(file) { return (await this.read(file)) === this.token; }
  // False: there is no lock file.
  renew() { const at = new Date(); return this.fs.utimes(this.file, at, at).then(() => true, (error) => Boolean(gone(error))); }
  // The program can sleep between a look and a remove, and the lock is then another one. So the file first goes aside, and comes back if `right` says no.
  async remove(right) {
    const aside = `${this.file}.${this.owner}`;
    try { await this.fs.rename(this.file, aside); } catch (error) { return gone(error); }
    if (await right(aside)) await this.fs.rm(aside, { force: true }); else await this.fs.rename(aside, this.file);
  }
  // A save calls this directly before each change of a file, and a long one also because a window in the background can have slow timers.
  // `touched` is the start of the last complete check, so a sleep at any moment gives a new one.
  // shortcut: no file system can join this check and the change. A program that sleeps between the two, for longer than the other one waits, can write over its save.
  async touch(now = false) {
    if (!now && !this.lost && performance.now() - this.touched < this.pulse / 2) return;
    let start;
    do {
      start = performance.now();
      // In this order: a lock that is still here after its new time was here at that time. The pulse can find it first, and the save must still know.
      this.lost ||= !(await this.renew()) || !(await this.held());
      if (this.lost) throw new Problem(423, "Another program took over this folder during the save. Nothing is changed. Save again.");
      this.touched = start;
    } while (performance.now() - start > this.patience / 2); // it slept in this check
  }
  async give() {
    clearInterval(this.beat);
    if (await this.held()) await this.remove((file) => this.held(file));
  }
}
