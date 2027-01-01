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
    let seen, since = start;
    while (!(await this.make(token))) {
      // From before a stop. The repair of that save comes first, and the other program waits for it.
      if ((await this.fs.readFile(this.file, "utf8").catch(gone))?.startsWith(`${this.owner} `)) { await this.fs.writeFile(this.file, token); break; }
      const look = await this.look(), now = performance.now();
      if (look !== seen) { seen = look; since = now; }
      else if (look && now - since > this.patience) { await this.fs.rm(this.file, { force: true }); continue; }
      if (now - start > this.longest) throw new Problem(423, `${this.owner === "server" ? "Obsidian" : "The Pencils app"} saves now. Try again in a moment.`);
      await wait(4);
    }
    Object.assign(this, { token, lost: false, touched: performance.now(), beat: setInterval(() => this.touch().catch(() => {}), this.pulse) });
    this.beat.unref?.();
    try {
      const other = (await this.fs.readFile(this.last, "utf8").catch(gone)) !== this.owner;
      if (other) await this.fs.writeFile(this.last, this.owner);
      return other;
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
  look() { return this.fs.stat(this.file).then(({ mtimeMs, ino }) => `${mtimeMs} ${ino}`, gone); }
  held() { return this.fs.readFile(this.file, "utf8").then((text) => text === this.token, gone); }
  // A long save calls this too, because a window in the background can have slow timers.
  async touch(now = false) {
    if (!now && !this.lost && performance.now() - this.touched < this.pulse / 2) return;
    this.touched = performance.now();
    this.lost ||= !(await this.held()); // the pulse can find it first, and the save must still know
    if (this.lost) throw new Problem(423, "Another program took over this folder during the save. Nothing is changed. Save again.");
    const at = new Date();
    await this.fs.utimes(this.file, at, at);
  }
  async give() {
    clearInterval(this.beat);
    if (await this.held()) await this.fs.rm(this.file, { force: true });
  }
}
