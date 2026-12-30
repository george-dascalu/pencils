// The real store on Obsidian's file adapter. Each save goes through the write journal, so a stop leaves whole notes.
import fs from "node:fs/promises";
import path from "node:path";
import { Problem } from "../../server/problem.js";
import { Store } from "../../server/store.js";
import { schema } from "../../server/model.js";
import { title } from "../../server/values.js";
import { directory } from "../../server/teams.js";
import { mend } from "./mend.js";
import { useAdapter } from "./shims/fs.js";

const NOTE = /\/(?:Projects\/([\w-]+)\/(?:(tasks|documents)\/[\w-]+|project)|Organisations\/[\w-]+)\.md$/;
const FILES = ["exists", "stat", "list", "read", "readBinary", "write", "writeBinary", "append", "mkdir", "remove", "rmdir", "rename", "copy"];

class VaultStore extends Store {
  // Obsidian tells of each change of a file, as the watcher of the server does. The caches of the store need one.
  watcher = { close() {} };
  given = new Map(); // project -> the last card number that this device gave
  // A device that only reads makes no folder.
  async initialise() {
    if (!this.writes && !(await fs.stat(path.join(this.root, ".pencils")).catch(() => null))) return;
    // The server has this folder while it writes, and its journal is not ours to repair.
    if (await fs.stat(this.journal.lock).catch(() => null)) throw new Problem(423, "A Pencils server uses this folder. Stop the server, or give the plugin a folder of its own.");
    this.writes = true;
    await this.prepare();
  }
  async mutate(work, options) {
    await this.flush?.(); // the text that a person types in an open note is on the disk before Pencils changes that note
    await this.init();
    if (!this.writes) { this.writes = true; this.initialising = null; }
    return super.mutate(work, options);
  }
  // Obsidian keeps versions of the notes itself, in its file recovery and in Sync.
  async recordHistory() {}
  async autoBackup() {}
  // A record from the index has no document of its own, and Obsidian can be late with its list of the files. So a save
  // reads the note itself, each time that it looks at it.
  async read(file) {
    if (file === this.held?.file && await fs.readFile(file, "utf8") === this.held.record.raw) return this.held.record;
    const old = this.cache.get(file)?.record;
    if (file === this.saves) this.cache.delete(file);
    const keep = () => { if (this.home && old && NOTE.test(file) && !this.before.has(file)) this.before.set(file, old); };
    try {
      const now = await super.read(file);
      if (now.revision !== old?.revision) keep();
      return now;
    } catch (error) { if (error.status !== 404) keep(); throw error; }
  }
  // The home device corrects what another program, or a merge of Sync, left in a note.
  before = new Map(); // a note that changed from outside -> its last version here
  async tidy(always = false) {
    if (!this.home || !(await fs.stat(path.join(this.root, "Projects")).catch(() => null))) return; // a wrong name in the settings makes no folder
    const adopt = async () => { for (const [file, old] of this.before) { this.before.delete(file); await this.adopt(file, old).catch((error) => error.status < 500 || console.error(error)); } };
    await this.list(); // reads the projects and the organisations
    await adopt();
    for (const { id } of (await this.list()).projects) for (const kind of ["tasks", "documents"]) await this.children(id, kind, { shared: true });
    await adopt();
    if (always || await this.untidy()) await this.repair();
  }
  async adopt(file, old) {
    const [, project, kind = "project"] = NOTE.exec(file), task = kind === "tasks";
    await this.mutate(async () => {
      const config = task && schema((await this.read(this.file(project, "project"))).data.schema);
      const valid = (data) => {
        for (const key of ["id", "kind", "project"]) if (data[key] !== old.data[key]) throw new Problem(422, `Another ${key}`);
        if (task) return this.validateTask(data, config);
        if (kind === "documents") return this.validateDocument(data);
        title(data.title);
        if (project) schema(data.schema); else directory(data.people, data.teams);
      };
      try { valid(old.data); } catch { return; } // that version was not correct too
      const now = mend(await fs.readFile(file, "utf8"), old.data, valid);
      if (!now) return;
      if (Object.keys(now.data).some((key) => JSON.stringify(now.data[key]) !== JSON.stringify(now.record.data[key]))) {
        // A value that is lost here stays in this copy of the note.
        const old = path.join(this.root, ".pencils", "old");
        await fs.mkdir(old, { recursive: true });
        await fs.writeFile(path.join(old, `${Date.now()}-${path.basename(file)}`), now.record.raw);
        this.held = { file, record: now.record };
        try { await this.write(file, now.data, now.record.body, now.record); } finally { this.held = null; }
      }
      if (task) await this.follow(file, old.data, config);
    });
  }
  // What Pencils itself does with a new title, a new person and a done card: the names for links, the ID of the person,
  // and the next card of a repeat. The store gets the card as it was, and the change as an edit.
  async follow(file, old, config) {
    const record = await this.read(file), { data } = record, done = ({ status }) => config.done.includes(status);
    const renamed = data.title !== old.title && !data.aliases?.includes(data.title);
    const person = (data.assignee || "") !== (old.assignee || "") && (data.assignee_id || null) === (old.assignee_id || null);
    const repeat = data.recurrence && !data.recurrence_next && done(data) && !done(old);
    if (!renamed && !person && !repeat) return;
    const { title, status, assignee = "" } = data;
    this.held = { file, record: { ...record, data: { ...data, title: old.title, status: old.status, assignee: old.assignee, assignee_id: old.assignee_id } } };
    try { await this.updateTask(data.project, data.id, { title, status, assignee: assignee || "", revision: record.revision }); }
    catch (error) { this.changed(file); throw error; } finally { this.held = null; } // no list keeps the card as it was
  }
  async write(file, data, markdown, existing) {
    this.saves = file;
    try {
      const now = existing && await this.read(file);
      const saved = await super.write(file, data, markdown, now?.revision === existing?.revision ? now : existing);
      if (this.home) await super.read(file); // the version before the next change from outside
      return saved;
    } finally { this.saves = null; }
  }
  // One device keeps the register of the card numbers, the home device: two devices that write one file make a conflict
  // in Sync. Another device gives a new card the next number that it knows, and the home device puts it in the register.
  async ensureTaskIdentities(project, card, options) {
    if (card && !this.home) return this.nextNumber(project);
    if (!card && !this.repairs) return null; // a read changes no file
    try { return await super.ensureTaskIdentities(project, card, options); } catch (error) {
      if (error.status !== 422) throw error;
      await this.newRegister(project);
      return super.ensureTaskIdentities(project, card, options);
    }
  }
  register(project) { return path.join(this.projectDir(project), "identity.md"); }
  // The highest number in the register, also in a damaged one.
  async registered(project) {
    const text = await fs.readFile(this.register(project), "utf8").catch(() => "");
    return [...text.matchAll(/^(next| +[\w-]+): *(\d+) *$/gm)].reduce((most, [, name, number]) => Math.max(most, Number(number) - (name === "next")), 0);
  }
  async nextNumber(project) {
    const { key } = (await this.read(this.file(project, "project"))).data;
    if (!key) return {}; // the home device gives the project its key, and then the card its number
    const { items } = await this.children(project, "tasks", { shared: true });
    const number = 1 + items.reduce((most, card) => Math.max(most, card.number || 0), Math.max(this.given.get(project) || 0, await this.registered(project)));
    this.given.set(project, number);
    return { number, key: `${key}-${number}` };
  }
  // A damaged register: a new one with no card, so each card keeps its number, and no number of a deleted card comes back.
  async newRegister(project) {
    const file = this.register(project), next = 1 + await this.registered(project), old = path.join(this.root, ".pencils", "old");
    await fs.mkdir(old, { recursive: true });
    await this.journal.move(file, path.join(old, `${Date.now()}-${project}-identity.md`));
    this.cache.delete(file);
    await this.write(file, { kind: "task-identities", project, next, tasks: {} }, "Task number registry. Keep this file with the project when moving or backing up the vault.\n");
  }
  // True if a card has no number, or another one than the register says. A card from another device has none there.
  async untidy() {
    if (!this.home) return false;
    for (const { id, key } of (await this.list()).projects) {
      const numbers = (await this.read(this.register(id)).catch(() => null))?.data.tasks, all = Object.values(numbers || {});
      const { items } = await this.children(id, "tasks", { shared: true });
      if (!key || !numbers || new Set(all).size < all.length || items.some((card) => !card.number || numbers[card.id] !== card.number || card.key !== `${key}-${card.number}`)) return true;
    }
    return false;
  }
  // What the server does at its start. It is one save, so a stop leaves all of it or nothing.
  async repair() {
    await this.mutate(async () => {
      this.repairs = true;
      try { await this.upgrade(); } finally { this.repairs = false; }
    });
  }

  // A board can be megabytes, and a list needs only its summary. The index file keeps the summaries between two starts.
  summaries = new Map(); // path of a board -> [times and size, its summary]
  async summary(project, file) {
    const { mtimeMs, ctimeMs, size } = await fs.stat(file), key = `${mtimeMs}:${ctimeMs}:${size}`;
    let one = this.summaries.get(file);
    if (one?.[0] !== key) {
      const record = await this.read(file);
      this.validateBoard(record.data);
      this.summaries.set(file, one = [key, this.boardSummary(record, file)]);
    }
    if (one[1].project !== project) throw new Error("Project ID does not match the folder.");
    return structuredClone(one[1]);
  }
  // Gives a summary, or the warning of the store, for each board of a project. The store finds a board by its ID after this.
  async migrateBoards(project) {
    const folder = path.join(this.projectDir(project), "boards"), names = await fs.readdir(folder).catch(() => []);
    this.canvasFiles ||= new Map();
    return Promise.all(names.filter((name) => name.endsWith(".canvas")).map(async (name) => {
      const file = path.join(folder, name);
      try {
        const item = await this.summary(project, file);
        this.canvasFiles.set(`${project}/${item.id}`, file);
        return { file, item };
      } catch ({ message }) { return { file, warning: `boards/${name}: ${message}` }; }
    }));
  }
  async readChildren(project, kind, options = {}) {
    if (kind !== "boards" || !options.summaries) return super.readChildren(project, kind, options);
    const all = await this.migrateBoards(project), good = all.filter(({ item }) => item);
    const items = good.map(async ({ file, item }) => (item.id === options.board ? this.public(await this.read(file), file) : item));
    return { items: await Promise.all(items), warnings: all.flatMap(({ warning }) => warning || []) };
  }
}

export function makeStore({ adapter, vault = null }, folder, { home = false } = {}) {
  const calls = {}; // the settings show them, because each call costs time on a phone
  useAdapter(Object.fromEntries(FILES.map((name) => [name, (...values) => { calls[name] = (calls[name] || 0) + 1; return adapter[name](...values); }])), vault);
  return Object.assign(new VaultStore("/" + folder, { adapter: true }), { calls, home });
}
