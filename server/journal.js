import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { Problem } from "./problem.js";
// The records of a transaction, oldest first: one name on the server, a new name for each on an adapter (persist).
const recordsIn = (names) => names.filter((name) => /^(transaction|tx-\d{8})\.json$/.test(name)).sort();
const none = (error) => { if (error.code !== "ENOENT") throw error; return []; };
const ID = /^[a-f0-9-]{36}$/;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function atomic(file, bytes, beside = file, mode = 0o600, sure, still) {
  const tmp = `${beside}.${randomUUID()}.tmp`,
    handle = await fs.open(tmp, "wx", mode);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await sure?.();
  still?.(await fs.readFile(file, "utf8")); // as in `replace` of names.js
  await fs.rename(tmp, file, sure, still);
  // No folder: this program slept after the rename, and the other one removed this complete record.
  const dir = await fs.open(path.dirname(file), "r").catch((error) => { if (error.code !== "ENOENT") throw error; });
  try {
    await dir?.sync();
  } finally {
    await dir?.close();
  }
}
export class WriteJournal {
  constructor(store) {
    this.store = store;
    this.root = path.join(store.hidden, "journal");
    this.lock = path.join(store.hidden, "writer.lock");
    this.active = null;
    this.owed = true; // a start does not know if the last repair ended
    this.context = new AsyncLocalStorage();
  }
  // Runs fn as the active transaction's own work.
  run(fn) {
    return this.context.run(this.active, fn);
  }
  // A scoped transaction (mutate's) takes only the writes made inside run(): another writer's save,
  // even one made while it starts, goes unjournaled instead of being undone with it (F0.22-8).
  foreign(tx) {
    return tx.scoped && this.context.getStore() !== tx;
  }
  // `store.saving` is for a folder that two programs use (saving-lock.js). `other`: the other one saved after the last save here, and the store has not looked at that yet.
  // `owed`: that one can have stopped in its save, or it sleeps. Its half save goes first, or a save here would use a part of it, which the other program takes back later.
  async acquire() {
    await this.acquireOwn();
    try {
      const { saving, root } = this.store;
      if (await saving?.take()) this.other = this.owed = true;
      if (saving && this.owed) await this.claim(path.join(root, saving.owner === "server" ? ".pencils" : ".pencils-server", "journal")).catch(async (error) => { await saving.touch(true); throw error; });
      this.owed = false;
    } catch (error) { await this.release(); throw error; }
  }
  // The record moves into the journal of this program first. So the other one cannot write "committed" into it any more, and a stop here is a stop in a save of this program.
  async claim(journal) {
    const { root } = this.store, sure = async () => this.store.saving.touch();
    const usable = async ({ files, moves }) => {
      for (const file of files) await this.store.safe(path.join(root, file.path));
      for (const file of moves.flatMap(({ source, target }) => [path.join(root, source), path.join(root, target)])) { await this.store.safe(file); await this.fingerprint(file).catch(none); }
    };
    await fs.mkdir(this.root, { recursive: true });
    for (const id of await fs.readdir(journal).catch(none)) if (ID.test(id)) try {
      const record = await this.record(id, journal);
      if (record?.phase === "conflict") continue;
      // Such as a folder that is a symbolic link, or has one in it: this program cannot use it, so its owner repairs it. The other projects go on.
      const refused = record && await usable(record).then(() => false, (error) => { if (error.status !== 400) throw error; return true; });
      if (refused) continue;
      await sure();
      await fs.rename(path.join(journal, id), path.join(this.root, id), sure);
    } catch (error) { none(error); } // the other one wakes up after its complete save, and removes the record now
    await this.repair();
  }
  async acquireOwn() {
    if (this.handle) throw new Problem(423, "Another Pencils process writes this vault now. Try again soon.");
    if (this.store.adapter) return void (this.handle = { async close() {} }); // no other process writes these files
    await this.store.safe(this.lock);
    await fs.mkdir(path.dirname(this.lock), { recursive: true });
    const guard = path.join(path.dirname(this.lock), "writer.guard");
    await this.store.safe(guard);
    const handle = await fs.open(guard, "a+", 0o600);
    try {
      // flock belongs to the inherited open file description: our descriptor holds it until close/crash.
      await new Promise((resolve, reject) => {
        const child = spawn("flock", ["-n", "3"], { stdio: ["ignore", "ignore", "pipe", handle.fd] });
        child.on("error", reject);
        child.on("exit", code => code === 0 ? resolve() : reject(new Problem(423, "Another Pencils process writes this vault now. Try again soon.")));
      });
      this.kernelProtocol = (await handle.readFile("utf8")) === "kernel\n";
      if (!this.kernelProtocol && !(await fs.stat(this.lock).catch(error => { if (error.code !== "ENOENT") throw error; }))) {
        await handle.writeFile("kernel\n"); await handle.sync(); this.kernelProtocol = true;
      }
      await this.acquireOwner(handle);
      this.handle = handle;
    } catch (error) { await handle.close(); throw error; }
  }
  async acquireOwner(handle) {
    try {
      await fs.mkdir(this.lock);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let old;
      try {
        old = JSON.parse(
          await fs.readFile(path.join(this.lock, "owner.json"), "utf8"),
        );
      } catch {
        if (this.kernelProtocol) old = { kernel: true };
        else throw new Problem(
          423,
          "The vault writer lock is not complete. Stop the other servers. Inspect .pencils/writer.lock before you remove it.",
        );
      }
      if (!old.kernel && old.host !== os.hostname())
        throw new Problem(423, "Another host owns the vault writer lock.");
      if (!old.kernel && !Number.isInteger(old.pid))
        throw new Problem(423, "The old writer lock has no valid process ID. Stop the other servers. Inspect the lock before you remove it.");
      let alive = true;
      try {
        if (!old.kernel) process.kill(old.pid, 0);
      } catch (e) {
        if (e.code === "ESRCH") alive = false;
      }
      if (!old.kernel && alive)
        throw new Problem(
          423,
          "Another Pencils process writes this vault now. Try again soon.",
        );
      if (!this.kernelProtocol) { await handle.writeFile("kernel\n"); await handle.sync(); this.kernelProtocol = true; }
      await fs.rm(this.lock, { recursive: true });
      await fs.mkdir(this.lock);
    }
    await fs.writeFile(
      path.join(this.lock, "owner.json"),
      JSON.stringify({
        pid: process.pid,
        host: os.hostname(),
        created: new Date().toISOString(),
        kernel: true,
      }),
      { flag: "wx", mode: 0o600 },
    );
  }
  // The work under the lock is done, so an error here must not say that it failed. The next writer removes a folder that stays.
  async release() {
    if (!this.handle) return;
    await this.store.saving?.give().catch(() => {});
    await this.releaseOwn();
  }
  async releaseOwn() {
    if (!this.store.adapter) await fs.rm(this.lock, { recursive: true, force: true }).catch(() => {});
    await this.handle.close().catch(() => {});
    this.handle = null;
  }
  async start({ scoped = false } = {}) {
    await this.acquire();
    try {
      await this.store.safe(this.root);
      await fs.mkdir(this.root, { recursive: true });
      const id = randomUUID();
      this.active = { id, phase: "active", files: [], moves: [], ...(scoped && { scoped }) };
      await fs.mkdir(path.join(this.root, id));
      await this.persist();
    } catch (error) {
      this.active = null;
      try { await this.store.saving?.touch(true); } finally { await this.release(); } // after a long sleep the folder is not there: this says why
      throw error;
    }
  }
  // An adapter has no atomic replace. There each record has a new name, so that a stop never leaves a part of the only
  // one, and the newest one counts. The server keeps the one name, which an older version finds after a return to it.
  // A record that was of the other program keeps the form of that one.
  async persist(record = this.active) {
    const sure = async () => this.store.saving?.touch(); // also directly before the rename: after that, the record says that the save is complete
    await sure();
    const folder = path.join(this.root, record.id), name = (number) => path.join(folder, `tx-${String(number).padStart(8, "0")}.json`);
    if (!this.store.adapter && !record.records) return atomic(path.join(folder, "transaction.json"), JSON.stringify(record), undefined, undefined, sure);
    const number = (record.records = (record.records || 0) + 1);
    await atomic(name(number), JSON.stringify(record), undefined, undefined, sure);
    if (number > 1) await fs.rm(name(number - 1), { force: true }).catch(() => {}); // the newest one counts, and discard() removes all
  }
  // The newest record of a folder, or null. One that cannot be read is kept as a conflict without files.
  async record(id, root = this.root) {
    const folder = path.join(root, id), newest = recordsIn(await fs.readdir(folder)).at(-1);
    if (!newest) return null;
    await this.store.safe(path.join(folder, newest));
    const text = await fs.readFile(path.join(folder, newest), "utf8");
    try { return JSON.parse(text); } catch { return { id, phase: "conflict", conflicts: [] }; }
  }
  // The oldest record goes first: a stop here must not leave an older "active" one, which would undo a finished save.
  async discard(id) {
    const folder = path.join(this.root, id);
    // No folder: this program slept, and the other one took its save back.
    for (const name of recordsIn(await fs.readdir(folder).catch(none))) await fs.rm(path.join(folder, name), { force: true });
    await fs.rm(folder, { recursive: true, force: true });
  }
  // A transaction can end while a write waits here (another save finishes); that write then goes
  // unjournaled, as with no transaction, instead of reading the ended transaction.
  async stage(file, text, temporary) {
    // A closing transaction (finish has begun) counts as ended (T35).
    const tx = this.active, ended = () => this.active !== tx || tx.closing;
    if (!tx || tx.closing || this.foreign(tx)) return;
    const relative = path.relative(this.store.root, file);
    await this.store.safe(file);
    if (ended()) return;
    let item = tx.files.find((f) => f.path === relative);
    if (!item) {
      let before = null;
      try {
        before = await fs.readFile(file);
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      if (ended()) return;
      item = {
        path: relative,
        before: before ? digest(before) : null,
        after: [],
        // Unique, so files staged at once keep their own backups (T35).
        backup: `before-${randomUUID()}`,
      };
      // An ended transaction's folder may be gone before its backup lands.
      if (before)
        await atomic(path.join(this.root, tx.id, item.backup), before).catch((error) => { if (!ended()) throw error; });
      if (ended()) return;
      tx.files.push(item);
    }
    item.after.push(digest(text));
    // The new text is there until the save ends: rollback() knows a part of it as our own.
    if (temporary) item.temporary = path.relative(this.store.root, temporary);
    await this.persist();
  }
  // Another program changed the file after stage(), so this text did not go in. The rollback leaves that file as it is, and
  // it is no conflict, if this save wrote nothing else into it.
  missed(file) {
    const tx = this.active, at = tx && !tx.closing && !this.foreign(tx) ? tx.files.findIndex((f) => f.path === path.relative(this.store.root, file)) : -1;
    if (at < 0) return;
    tx.files[at].after.pop();
    if (!tx.files[at].after.length) tx.files.splice(at, 1);
  }
  // Without hidden files, such as .DS_Store: Obsidian does not list them, and the two programs must find the same.
  async fingerprint(file) {
    const stat = await fs.lstat(file);
    if (stat.isSymbolicLink())
      throw new Problem(400, "Journal moves cannot follow symlinks.");
    if (stat.isDirectory()) {
      const entries = (await fs.readdir(file)).filter((name) => !name.startsWith(".")).sort(),
        parts = [];
      for (const name of entries)
        parts.push(`${name}:${await this.fingerprint(path.join(file, name))}`);
      return digest(parts.join("\n"));
    }
    return digest(await fs.readFile(file));
  }
  // A rename that writes over no file. Obsidian refuses a file in the way, and with `taken` also one that comes at the last moment.
  // shortcut: a server has no such move, so Sync has less than a millisecond between the look and the rename.
  async place(source, target) {
    const sure = async () => this.store.saving?.touch(), there = () => fs.lstat(target).then(() => true, () => false);
    const taken = () => { throw new Problem(409, `"${path.basename(target)}" is the name of another file now. Save again.`); };
    if (await there()) taken();
    await sure(); // the last one: a program can sleep in the look
    await fs.rename(source, target, sure, taken).catch(async (error) => { if (this.store.adapter && error.code !== "ENOENT" && await there()) taken(); throw error; });
  }
  async move(source, target) {
    const tx = this.active;
    if (!tx || this.foreign(tx)) return fs.rename(source, target);
    await this.store.safe(source);
    await this.store.safe(target);
    const hash = await this.fingerprint(source);
    // As in stage: a transaction that ended meanwhile leaves this move unjournaled.
    if (this.active === tx && !tx.closing) {
      tx.moves.push({
        source: path.relative(this.store.root, source),
        target: path.relative(this.store.root, target),
        hash,
      });
      await this.persist();
    }
    await this.place(source, target).catch((error) => { throw error.code === "ENOENT" ? new Problem(409, `Another program moved "${path.basename(source)}". Save again.`) : error; });
  }
  // On an adapter a stop can leave a part of the new text, or of the old one if it stopped a rollback (`restoring`).
  // Without a rollback a shorter old text is the work of a person who deleted lines.
  async partOfOurs(record, item, bytes) {
    if (!this.store.adapter && !record.records) return false;
    for (const file of [item.temporary && path.join(this.store.root, item.temporary), record.restoring && path.join(this.root, record.id, item.backup)]) {
      const whole = file && await fs.readFile(file).catch(() => null);
      if (whole && bytes.length < whole.length && bytes.every((byte, at) => byte === whole[at])) return true;
    }
    return false;
  }
  async rollback(record) {
    const conflicts = [], sure = async () => this.store.saving?.touch(); // without the lock this stops, and recover() does it later
    for (const move of [...record.moves].reverse()) {
      const source = path.join(this.store.root, move.source),
        target = path.join(this.store.root, move.target);
      await this.store.safe(source);
      await this.store.safe(target);
      const has = async (file) =>
        fs.lstat(file).then(
          () => true,
          (e) => (e.code === "ENOENT" ? false : Promise.reject(e)),
        );
      if (await has(source)) {
        // The hash tells a move that an earlier repair undid from a new file in its place.
        if ((await has(target)) && (await this.fingerprint(source)) !== move.hash) conflicts.push(move.source);
        continue;
      }
      // Sync removes an empty folder, so the folder of the file can be gone.
      if ((await has(target)) && (await this.fingerprint(target)) === move.hash)
        await sure().then(() => fs.mkdir(path.dirname(source), { recursive: true })).then(() => this.place(target, source)).catch((error) => { if (error.status !== 409) throw error; conflicts.push(move.source); });
      else conflicts.push(move.source);
    }
    for (const item of [...record.files].reverse()) {
      const file = path.join(this.store.root, item.path);
      await this.store.safe(file);
      let bytes = null;
      try {
        if (!(await fs.lstat(file)).isFile()) { conflicts.push(item.path); continue; } // such as a folder: each repair would fail
        bytes = await fs.readFile(file);
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      const current = bytes ? digest(bytes) : null;
      if (current === item.before) { await this.sweep(item); continue; }
      if (current && (item.after.includes(current) || await this.partOfOurs(record, item, bytes))) {
        const changed = new Error("Sync writes this file now."), keep = (error) => { if (error !== changed && error.code !== "ENOENT") throw error; conflicts.push(item.path); };
        if (item.before) {
          const backup = path.join(this.root, record.id, item.backup);
          await this.store.safe(backup);
          const old = await fs.readFile(backup).catch((error) => { if (error.code !== "ENOENT") throw error; });
          if (!old || digest(old) !== item.before) { conflicts.push(item.path); continue; } // a whole note stays
          if (this.store.adapter && !record.restoring) { record.restoring = true; await this.persist(record); }
          // A repair that stops leaves its temporary file beside the backup, and discard() removes it. A rename works only
          // on one disk. The mode is that of a normal save, so a sync program can read the note.
          // shortcut: a text that ends inside a letter is no text, so nothing looks at it again. It is a part of ours, from a stop.
          const text = new TextDecoder().decode(bytes), still = text.endsWith("\uFFFD") && !item.after.includes(current) ? undefined : (now) => { if (now.replace(/^\uFEFF/, "") !== text) throw changed; };
          const back = (beside) => atomic(file, old, beside, 0o666, sure, still);
          try { await back(backup).catch((error) => { if (error.code !== "EXDEV") throw error; return back(file); }); } catch (error) { keep(error); continue; }
        } else {
          // shortcut: no program has a step that checks and removes, so a moment stays.
          const last = async () => { if (digest(await fs.readFile(file)) !== current) throw changed; await sure(); };
          try { await last(); await fs.rm(file, { force: true }, last); } catch (error) { if (error.code !== "ENOENT") { keep(error); continue; } } // it is gone already
        }
        await this.sweep(item);
      } else if (!(current === null && item.before === null))
        conflicts.push(item.path);
    }
    return conflicts;
  }
  // A write calls this for its temporary file, also when it failed. On an adapter a failed write can leave a part of the
  // note, so the rollback needs the new text and removes the file itself.
  async drop(temporary) {
    const relative = path.relative(this.store.root, temporary), tx = this.active;
    if (this.store.adapter && tx && !tx.closing && tx.files.some((item) => item.temporary === relative)) return;
    await fs.rm(temporary, { force: true });
  }
  // A stopped save leaves its temporary file beside the note.
  async sweep(item) {
    if (!item.temporary) return;
    const file = path.join(this.store.root, item.temporary);
    await this.store.safe(file);
    await fs.rm(file, { force: true });
  }
  async finish(success) {
    if (!this.active || this.active.closing) return;
    const record = this.active;
    let failed = false, saved = false;
    record.closing = true;
    try {
      if (success) {
        record.phase = "committed";
        await this.persist();
        saved = true;
        if (this.store.adapter) for (const item of record.files) await this.sweep(item);
        await this.discard(record.id);
      } else {
        await this.store.saving?.touch(true); // the other program perhaps took this save back, and this says so, also directly after a good look
        const conflicts = await this.rollback(record);
        if (conflicts.length) {
          record.phase = "conflict";
          record.conflicts = conflicts;
          await this.persist();
        } else await this.discard(record.id);
      }
    } catch (error) {
      if (saved) return; // the notes and the word "committed" are on the disk, and the next start removes the rest
      // The record still says "active", so a start would undo this save. The next read or save repairs first, before
      // people work on notes that a later start takes away.
      failed = true;
      await this.store.saving?.touch(true); // the same for a sleep in the rollback
      throw error;
    } finally {
      this.active = null;
      // Successful writes invalidate their own file. Clearing every parsed note
      // here made unrelated readers reparse the entire vault after each save.
      if (!success || failed) this.store.cache.clear();
      // A repair needs the lock, so it must not start before this.
      await this.release();
      if (failed) this.store.initialising = null;
    }
  }
  async recover() {
    await this.acquire();
    try {
      await this.store.safe(this.root);
      await fs.mkdir(this.root, { recursive: true });
      await this.repair();
    } finally {
      await this.release();
    }
  }
  // Takes each save back that did not end.
  async repair() {
    for (const id of await fs.readdir(this.root)) {
      if (!ID.test(id)) continue;
      const record = await this.record(id);
      if (!record) { await this.discard(id); continue; } // it stopped before its first write, or after its last
      if (record.id !== id)
        throw new Problem(
          409,
          "The journal identity is not correct. Keep the journal and inspect it before you continue.",
        );
      if (record.phase === "conflict") continue;
      if (record.phase === "active") {
        const conflicts = await this.rollback(record);
        if (conflicts.length) {
          record.phase = "conflict";
          record.conflicts = conflicts;
          await this.persist(record);
          continue;
        }
      }
      await this.discard(id);
    }
  }
  async issues() {
    try {
      const items = [];
      for (const id of await fs.readdir(this.root)) {
        if (!ID.test(id)) continue;
        const r = await this.record(id).catch((e) => { if (e.code !== "ENOENT") throw e; }); // a save that ends now takes its record away
        if (r?.phase === "conflict") items.push({ id, files: r.conflicts });
      }
      return items;
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
  }
}
