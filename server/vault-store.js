// The store for a folder in an Obsidian vault, which more than one device and program change. The plugin uses it on the
// files of Obsidian (plugin/src/host.js), and the server on the disk, as one more device that is never the home device
// (vault-folder.js). Each save goes through the write journal, so a stop leaves whole notes.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Problem } from "./problem.js";
import { FORMAT } from "./home-note.js";
import { oneTime, schema } from "./model.js";
import { hasStatus, isDone } from "../public/workflow-model.js";
import { DEFAULT_ORGANISATION, color, hash, title } from "./values.js";
import { KEY_FORMAT, validProjectKey } from "./identity.js";
import { directory } from "./teams.js";
import { BoardStore } from "./vault-boards.js";
import { mend, opened } from "./mend.js";
import { keepSaves, overwritten, redo, safeTime } from "./overwritten.js";
import { failed, join, keepVersions, notice, recordOfText, remember, reserved } from "./strays.js";

const NOTE = /^(?:Projects\/([\w-]+)\/(?:(tasks|documents)\/[\w-]+|project)|Organisations\/[\w-]+)\.md$/;

export class VaultStore extends BoardStore {
  // Obsidian tells of each change of a file, as the watcher of the server does. The caches of the store need one.
  watcher = this.adapter ? { close() {} } : null;
  given = new Map(); // project -> the last card number that this device gave
  // Two devices that give one file two names would make two files in Sync, so the home device gives them. It gives none
  // while it corrects a note, because another device can write that note now: nameRested() does it later.
  get givesNames() { return this.home && !this.correcting; }
  earlier = new Map(); // address of a note -> its text before this save
  recent = new Map(); // address of a note -> the saves of this device in the last seconds: Sync can write over them (overwritten.js)
  seen = new Map(); // address of a note -> the texts that it had here in the last minutes, as hashes
  undone = new Map(); // address of a note -> the saves that it must get again
  writing = [];
  repairing = 0; // how many times this change is a repair
  // A save that fails clears the cache of the store. Here each record stays as the last correct version of its note, and the next read reads the file again.
  cache = Object.assign(new Map(), { clear: () => {
    for (const [file, { record }] of [...this.cache]) {
      const text = this.earlier.get(this.address(file)), old = text === undefined ? record : opened(text);
      if (this.home && old && file.endsWith(".md")) this.cache.set(file, { key: "", record: text === undefined ? old : { ...old, revision: hash(text) } }); else this.cache.delete(file);
    }
  } });
  // With files of a newer version, also the repair of a stopped save waits for that version.
  async init() {
    if (!this.readOnly) return super.init();
    if (this.stale || this.locating) await this.locate();
  }
  // A device that only reads makes no folder.
  async initialise() {
    if (!this.writes && !(await fs.stat(this.hidden).catch(() => null))) return;
    // The server has this folder while it writes, and its journal is not ours to repair.
    if (this.adapter && await fs.stat(this.journal.lock).catch(() => null)) throw new Problem(423, "A Pencils server uses this folder. Stop the server, or give the plugin a folder of its own.");
    this.writes = true;
    await this.prepare();
  }
  async mutate(work, options) {
    await this.flush?.(); // the text that a person types in an open note is on the disk before Pencils changes that note
    await this.init();
    if (!this.writes) { this.writes = true; this.initialising = null; }
    const saves = []; // of this change: the next one can start before this one is told of its end
    const done = super.mutate(() => { this.earlier.clear(); this.writing = saves; return work(); }, options).then(async (result) => {
      if (await keepSaves(this, saves).catch(console.error)) void redo(this).catch(console.error);
      if (this.adapter) await notice(this).catch(console.error); // the save is complete, so this is no error for the person
      return result;
    }, async (error) => {
      if (this.adapter) await failed(this).catch(console.error);
      throw error;
    });
    this.queue = done.catch(() => {});
    return done;
  }
  // What join() needs when a file comes back: the names that each record had, and the versions of the notes before each change.
  // The server needs none of it, because it is never the home device.
  namesSeen = new Map(); // key -> the names that this device saw last
  soon = new Map(); // key -> [from, to]: the names of a save that is perhaps not complete
  unlogged = []; // lines of the log that are not on the disk yet
  versioned = new Map(); // address -> the last version that is in the log
  complete = false; // the log has each version since the last gap: only the home device looks at each change
  #home = false;
  get home() { return this.#home; }
  set home(here) { this.#home = here; if (!here) this.complete = false; }
  async look() {
    await super.look();
    if (this.adapter && !this.journal.active) await notice(this);
  }
  correct(work) {
    return this.mutate(async () => {
      this.correcting = true;
      try { return await work(); } finally { this.correcting = false; }
    });
  }
  async settleNames() {
    if (this.coming.size) await remember(this);
    await super.settleNames();
    // Before the save is complete: with a version that is not in the log, join() can take a wrong one.
    // Also on the server: the plugin looks at a note some seconds later, and does not see each version.
    await keepVersions(this, [...this.earlier].filter(([address]) => NOTE.test(address)).map(([address, text]) => [address, recordOfText(text)]));
  }
  async taken(key, name) { return await super.taken(key, name) || reserved(this, key, name); }
  moved(from, to) {
    for (const kept of [this.before, this.waits]) for (const [file, value] of [...kept]) if (file === from || file.startsWith(`${from}/`)) { kept.delete(file); kept.set(to + file.slice(from.length), value); }
    const note = path.extname(from) ? to : path.join(to, "project.md"), old = this.before.get(note);
    if (old) this.before.set(note, { ...old, data: { ...old.data, saved_as: path.basename(to, path.extname(to)) } });
    for (const file of [...this.summaries.keys()]) if (file === from || file.startsWith(`${from}/`)) this.summaries.delete(file); // it has the old path in it
    super.moved(from, to);
  }
  // The names of the files that another device made, or whose title it changed. A new name while that device writes the
  // note makes two files in Sync, so a file first rests. True: look again later.
  async nameRested() {
    let wait = false;
    const quiet = async (file) => { const { mtimeMs } = await fs.stat(file); return mtimeMs <= Date.now() - this.patience * 5; };
    const all = async (folder) => (await Promise.all((await fs.readdir(folder, { withFileTypes: true })).map((entry) => (entry.isDirectory() ? all : quiet)(path.join(folder, entry.name))))).every(Boolean);
    await this.giveNames({ only: async (key) => {
      const file = path.join(this.root, this.placeOf(this.baseFile(key))), rests = await (path.extname(key) || file.endsWith(".md") ? quiet : all)(file);
      wait ||= !rests;
      return rests;
    } });
    return wait;
  }
  // Obsidian keeps versions of the notes itself, in its file recovery and in Sync. The server keeps its own.
  async recordHistory(...values) { if (!this.adapter) return super.recordHistory(...values); }
  async autoBackup() { if (!this.adapter) return super.autoBackup(); }
  // A board that another device or program wrote can need the changes of this one again.
  // The same is true for a note, if Sync wrote over a save.
  async outside(file) {
    if (file?.endsWith(".canvas")) await this.returned(file).catch(console.error);
    else if (file?.endsWith(".md")) await overwritten(this, file).catch((error) => error.status < 500 || console.error(error)); // Sync wrote it again: its next change comes here too
  }
  // The list of files in Obsidian shows each file beside the notes, and Sync carries it.
  temporary() { return path.join(this.hidden, "tmp", `${randomUUID()}.tmp`); }
  // A record from the index has no document of its own, and Obsidian can be late with its list of the files. So a save
  // reads the note itself, each time that it looks at it.
  async read(file) {
    const held = this.held.get(file);
    if (held && await fs.readFile(file, "utf8") === held.raw) return held;
    const old = this.cache.get(file)?.record;
    if (this.saves && this.address(file) === this.saves) this.cache.delete(file);
    const keep = () => { if (this.home && old && NOTE.test(this.address(file)) && !this.before.has(file)) this.before.set(file, old); };
    try {
      const now = await super.read(file);
      if (now.revision !== old?.revision) keep();
      return now;
    } catch (error) {
      if (error.status !== 404) keep();
      throw error;
    }
  }
  // For the server: a file is not there. The plugin can have given it another name, and the watcher is not that fast.
  async missed() {
    if (this.adapter) return false;
    const next = this.queue.then(() => this.lookAgain());
    this.queue = next.catch(() => {});
    await next;
    return true;
  }
  // The home device corrects what another program, or a merge of Sync, left in a note.
  before = new Map(); // a note that changed from outside -> its last version here
  get copyRest() { return this.adapter ? this.patience * 5 : super.copyRest; }
  patience = 0; // Sync brings the notes one by one: how long a card can wait for its status in the settings, or a project for its organisation
  waits = new Map(); // a note that waits -> the time of the first look at it
  held = new Map(); // a file -> the record that a save must find there, while the text of the file is the same
  async holding(file, record, work) {
    this.held.set(file, record);
    try { return await work(); } finally { this.held.delete(file); }
  }
  // True: another device writes now, so look again later.
  async tidy(always = false) {
    if (!this.home || !(await fs.stat(path.join(this.root, "Projects")).catch(() => null))) return; // a wrong name in the settings makes no folder
    await keepVersions(this, []); // the first line, if the log has a gap now
    const adopt = async () => { for (const [file, old] of [...this.before]) await this.adopt(file, old).catch((error) => error.status < 500 || console.error(error)); };
    await this.relocate();
    await adopt(); // the files that came back need a project that Pencils can read
    const { wait, boards } = await join(this).catch((error) => { console.error(error); return { wait: true, boards: [] }; });
    await this.list(); // reads the projects and the organisations
    await adopt();
    for (const { id } of (await this.list()).projects) for (const kind of ["tasks", "documents"]) await this.children(id, kind, { shared: true });
    await adopt();
    await redo(this);
    const copies = wait ? [] : this.copies();
    if (copies.some(({ rested }) => rested)) await this.correct(() => this.ownIDs());
    if (always || await this.untidy()) await this.repair();
    for (const [file, saves] of boards) await this.news(file, saves).catch(console.error); // the next start tries again
    return await this.nameRested() || wait || copies.some(({ rested }) => !rested);
  }
  // The text of a file before a correction. A value that the correction takes out stays there.
  async old(file, text) {
    const folder = path.join(this.hidden, "old"), address = this.address(file), [, project] = /^Projects\/([\w-]+)\//.exec(address) || [];
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, [Date.now(), project, path.basename(address)].filter(Boolean).join("-")), text);
  }
  // The rules of the store for the properties of this note: a function that throws for data that the store refuses.
  async checks(address, rules) {
    const [, project, kind = "project"] = NOTE.exec(address) || [], task = kind === "tasks";
    const config = task && schema((rules || (await this.read(this.file(project, "project"))).data).schema), organisations = new Set((await this.listOrganisations()).organisations.map(({ id }) => id));
    return Object.assign((data) => {
      if (task) return this.validateTask(data, config);
      if (kind === "documents") return this.validateDocument(data);
      title(data.title);
      color(data.color);
      if (!project) return void directory(data.people, data.teams);
      schema(data.schema);
      if (data.key && !validProjectKey(data.key)) throw new Problem(422, KEY_FORMAT);
      if (!organisations.has(data.organisation)) throw new Problem(422, "This organisation is not there");
    }, { config, organisations });
  }
  async adopt(file, old) {
    const none = () => void (this.before.get(file) === old && this.before.delete(file));
    if (!(await fs.stat(file).catch(() => null))) return none();
    const address = this.address(file), [, project, kind = "project"] = NOTE.exec(address) || [], task = kind === "tasks";
    const owner = project && kind === "project" ? project : path.posix.basename(address, ".md");
    if (owner !== old.data.id && !file.split(/[/\\]/).some((part) => part === owner || part === `${owner}.md`)) return none(); // another record has this name now
    if (this.twins.has(`Projects/${project}`) || this.files.get(`${project}/${kind}`)?.twins.has(owner)) return; // join() says first which file is the right one
    const now = await this.correct(async () => {
      // While this waited for its turn, a save gave the file another name, and Sync brought the old one back. That one is for
      // join(), which takes only a text that is not in the log of the versions yet.
      if (this.before.get(file) !== old) return;
      this.before.delete(file);
      await keepVersions(this, [[address, old]]);
      const check = await this.checks(address).catch(() => null);
      if (!check) return void this.before.set(file, old); // its project is damaged too, or is there two times
      const { config, organisations } = check;
      const valid = (data) => {
        for (const key of ["id", "kind", "project"]) if (data[key] !== old.data[key]) throw new Problem(422, `Another ${key}`);
        check(data);
      };
      try { valid(old.data); } catch { return; } // that version was not correct too
      const now = mend(await fs.readFile(file, "utf8"), old.data, valid);
      if (!now) return;
      now.data.saved_as = old.data.saved_as; // only this device gives the names, so another value is an old one or a wrong merge
      const said = opened(now.record.raw)?.data;
      if (!said || Object.keys({ ...said, ...now.data }).some((key) => JSON.stringify(now.data[key]) !== JSON.stringify(said[key]))) {
        const { status, type, organisation } = now.record.data, alone = task ? (hasStatus(config, type) && !config.statuses.includes(status)) || !config.types.includes(type) : kind === "project" && !organisations.has(organisation);
        if (!this.waits.has(file)) this.waits.set(file, Date.now());
        if (alone && Date.now() - this.waits.get(file) < this.patience) return void this.before.set(file, old);
        await this.old(file, now.record.raw);
        now.record.data.saved_as = now.data.saved_as; // a save keeps the name of the record
        await this.holding(file, now.record, () => this.write(file, now.data, now.record.body, now.record));
      }
      this.waits.delete(file);
      return { config };
    }).catch((error) => { if (error.status === 409 && !this.before.has(file)) this.before.set(file, old); throw error; }); // Sync wrote the note now, so the next look corrects it
    if (task && now) await this.correct(() => this.follow(file, old.data, now.config)); // a save of its own: the store can refuse it, for example an unknown person
  }
  // What Pencils itself does with a new title, a new person and a done card: the names for links, the ID of the person,
  // and the next card of a repeat. The store gets the card as it was, and the change as an edit.
  async follow(file, old, config) {
    const record = await this.read(file), { data } = record, done = (card) => hasStatus(config, card.type) && isDone(config, card);
    const renamed = data.title !== old.title && !data.aliases?.includes(data.title);
    const person = (data.assignee || "") !== (old.assignee || "") && (data.assignee_id || null) === (old.assignee_id || null);
    const repeat = data.recurrence && !data.recurrence_next && done(data) && !done(old);
    if (!renamed && !person && !repeat) return;
    const { title, status, assignee = "" } = data;
    const earlier = { ...record, data: { ...data, title: old.title, status: old.status, assignee: old.assignee, assignee_id: old.assignee_id } };
    try { await this.holding(file, earlier, () => this.updateTask(data.project, data.id, { title, status, assignee: assignee || "", revision: record.revision })); }
    catch (error) { this.changed(file); throw error; } // no list keeps the card as it was
  }
  // The form of the files that the home device knows. It is in the note of that device, and another program changes it.
  form = () => FORMAT;
  async write(file, data, markdown, existing) {
    // An older version on the home device gives such a card its last times back, and it does not show the card. A card
    // that has one time already saves its other fields, and its repeat makes the next card.
    const ones = (record) => [record, ...[record?.data_sources ?? []].flat().flatMap((one) => Object.values(one?.plan || {}))].filter(oneTime).length;
    if (this.form() < 3 && (existing || !data.recurrence_source) && ones(data) > ones(existing?.data)) throw new Problem(400, "For a card with one time, the new version of the Pencils plugin is necessary. On the home device, restart Obsidian and open Pencils. Then save again.");
    const address = this.saves = this.address(file); // a new note gets its name in the save
    try {
      const now = existing && await this.read(file);
      if ((this.home || !this.adapter) && now?.raw && !this.earlier.has(address)) this.earlier.set(address, now.raw);
      if (this.correcting && now?.raw && data.updated) data = { ...data, updated: safeTime(now.raw, data.updated) };
      const saved = await super.write(file, data, markdown, now?.revision === existing?.revision ? now : existing);
      if (this.adapter) await super.read(path.join(this.root, this.placeOf(address))); // the version before the next change from outside, also for a device that is the home device later
      return saved;
    } finally { this.saves = null; }
  }
  // write() gives both texts here, before Sync can write the note again.
  auditRecord(before, after, ...more) {
    if (this.saves && before?.raw && after?.raw && NOTE.test(this.saves)) this.writing.push([this.saves, before.raw, after.raw, this.repairing, this.placeOf(this.saves)]);
    return super.auditRecord(before, after, ...more);
  }
  // One device keeps the register of the card numbers, the home device: two devices that write one file make a conflict
  // in Sync. Another device gives a new card the next number that it knows, and the home device puts it in the register.
  async ensureTaskIdentities(project, card, options) {
    if (card && !this.home) return this.nextNumber(project);
    if (!card && !this.repairs) return null; // a read changes no file
    const { key } = (await this.read(this.file(project, "project"))).data, wrong = key && !validProjectKey(key);
    if (wrong && !card) return null; // the other projects get their numbers
    try { return await super.ensureTaskIdentities(project, card, options); } catch (error) {
      if (error.status !== 422 || wrong) throw error;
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
    const file = this.register(project), next = 1 + await this.registered(project), raw = await fs.readFile(file, "utf8"), damaged = { data: {}, body: "", raw, revision: hash(raw) };
    await this.old(file, raw);
    await this.holding(file, damaged, () => this.write(file, { kind: "task-identities", project, next, tasks: {} }, "Task number registry. Keep this file with the project when moving or backing up the vault.\n", damaged));
  }
  // A new project key goes to the cards at once, and the first project of a new folder needs an organisation.
  async updateProject(id, input) {
    this.repairs = this.home;
    try { return await super.updateProject(id, input); } finally { this.repairs = false; }
  }
  async createProject(input, ...more) {
    if ((input.organisation || DEFAULT_ORGANISATION) === DEFAULT_ORGANISATION) await this.defaultOrganisation();
    return super.createProject(input, ...more);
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
    await this.correct(async () => {
      this.repairs = true;
      try { await this.upgrade(); } finally { this.repairs = false; }
    });
  }
}
