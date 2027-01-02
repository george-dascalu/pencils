// Two places for projects behind one address: the vault of the server, and the folder of Pencils in an Obsidian vault.
// Obsidian and the app then show one project from one set of files.
//
// Each place is a store with its own journal and its own queue. In the folder the server is one more device of the plugin
// (vault-store.js): never the home device, with its private files in a hidden folder of its own, and with a lock that the
// plugin on this computer takes too (saving-lock.js). Versions and backups of the folder are on the disk of the server.
//
// The folder is on a disk that can be away. Then its projects do not show, no call makes a file there, and a message
// says why. The same is true for a change while the plugin is too old for the lock, or the files have a newer form.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { FORMAT, HOME, homeOf } from "./home-note.js";
import { Problem } from "./problem.js";
import { SavingLock } from "./saving-lock.js";
import { directory } from "./teams.js";
import { VaultStore } from "./vault-store.js";
import { DEFAULT_ORGANISATION } from "./values.js";

// The first value of these calls is a project, an address or a path, and says which place the call goes to.
const FIRST = ["address", "attach", "attachment", "boardDependency", "canvasBacklinks", "canvasNote", "canvasNoteChoices", "children", "createBoard", "createDocument", "createTask", "deleteTask", "delta", "editCanvasNote", "ensureTaskIdentities", "file", "getDocument", "history", "historyPage", "historyVersion", "importNotes", "logLine", "logTask", "projectDir", "projectTrash", "read", "removeRecord", "resolveFile", "restoreProjectTrash", "restoreTask", "restoreVersion", "safe", "sketch", "snapshot", "taskOf", "temporary", "undoBoard", "updateBoard", "updateDocument", "updateProject", "updateTask", "write"];
// These need no place, or are only for the vault of the server.
const SERVER = ["announce", "checkRevision", "createOrganisation", "demo", "personalSpace", "validateBoard", "validateTask"];
const OWN = ["auditRecord", "backupBytes", "backups", "close", "createBackup", "createProject", "getOrganisation", "importBackup", "importBackupBytes", "init", "issues", "keyOwners", "list", "listOrganisations", "mutate", "of", "organisationFile", "overview", "public", "purgeTrash", "pruneHistory", "ready", "restoreBackup", "restoreTrash", "steady", "trash", "updateOrganisation", "verifyBackup", "watch"];
export const RULES = new Set([...FIRST, ...SERVER, ...OWN]);

const exists = (file, mode) => fs.access(file, mode).then(() => true, () => false);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pairs = (file) => fs.readFile(file, "utf8").then((text) => new Map(JSON.parse(text))).catch(() => new Map());

// An organisation in both places is one. `old` is what both notes had before; at the first start, that is a new
// organisation. A change on one side goes to the other one. If both sides changed one value, the newer note counts.
const NEW = { title: "Our organisation", color: "#66856f", people: [], teams: [] };
const shared = ({ title, color, people, teams }) => ({ title: title ?? NEW.title, color: color ?? NEW.color, ...JSON.parse(JSON.stringify(directory(people, teams))) });
function joinValue(old, a, b, later) {
  if (same(a, b) || same(b, old)) return a;
  if (same(a, old)) return b;
  if (a === undefined || b === undefined) return a ?? b; // one side took it out, and the other side changed it
  const join = (old, a, b) => [...new Set([...a.keys(), ...b.keys()])].map((key) => [key, joinValue(old.get(key), a.get(key), b.get(key), later)]).filter(([, value]) => value !== undefined);
  if ([a, b].every(Array.isArray)) return join(...[old ?? [], a, b].map((list) => new Map(list.map((one) => [one.id ?? one, one])))).map(([, value]) => value);
  if ([a, b].every((one) => one && typeof one === "object")) return Object.fromEntries(join(...[old ?? {}, a, b].map((one) => new Map(Object.entries(one)))));
  return later(a, b);
}
function joinOrganisation(old, app, folder) {
  const now = joinValue(shared(old), shared(app), shared(folder), (a, b) => (folder.updated > app.updated ? b : a));
  const used = new Set(), named = (one) => { // two people with one name can be two people, and the projects have their IDs
    let { name } = one;
    for (let n = 1; used.has(name.trim().toLowerCase()); n++) name = `${one.name.trim().slice(0, 85)} (Obsidian${n > 1 ? ` ${n}` : ""})`;
    used.add(name.trim().toLowerCase());
    return { ...one, name };
  };
  const people = now.people.map(named), known = new Set(people.map(({ id }) => id));
  used.clear();
  return { ...now, people, teams: now.teams.map(named).map((team) => ({ ...team, members: team.members.filter((id) => known.has(id)) })) };
}
const byTitle = (list) => list.sort((a, b) => String(a.title).localeCompare(String(b.title)));

// `root` is the folder on this disk, and `place` is its path in the vault, which Obsidian needs in a board.
export function withFolder(main, root, place) {
  const kept = path.join(main.root, ".pencils", "vault-folder"), ids = path.join(kept, "projects.json"), notes = path.join(kept, "organisations.json");
  const texts = {
    away: `The folder "${place}" of your Obsidian vault is not there, so its projects do not show. Connect its disk. If the projects do not come back, restart the Pencils app.`,
    newer: `The folder "${place}" of your Obsidian vault has files of a newer version of Pencils. You can look at its projects here. To change them, update the Pencils app.`,
    closed: `Pencils cannot write in the folder "${place}" of your Obsidian vault. You can look at its projects here, but not change them.`,
    old: `Update the Pencils plugin in Obsidian on this computer. Then open Obsidian one time. Until then you can look at the projects of the folder "${place}" here, but not change them.`,
  };
  let folder = null, away = true, problem = texts.away, known = null, agreed = null, joined = null, owed = 0, looking = null, watching = false, form = 0;

  const open = async () => {
    await fs.mkdir(kept, { recursive: true });
    const name = path.join(kept, "device"), device = (await fs.readFile(name, "utf8").catch(() => "")) || randomUUID().slice(0, 8);
    await fs.writeFile(name, device);
    const store = new VaultStore(root, { hidden: ".pencils-server", kept, readOnly: problem || false });
    Object.assign(store, { place, device, home: false, person: "Pencils app", saving: new SavingLock(fs, root, "server"), form: () => form, audit: main.audit, automations: main.automations });
    // A page follows one count of changes.
    Object.assign(store, { events: main.events, changeLog: main.changeLog });
    Object.defineProperty(store, "version", { get: () => main.version, set: (value) => { main.version = value; } });
    // A save outside the transaction of this place has no lock and no journal, so it must not reach a file.
    const { journal } = store;
    for (const name of ["stage", "move"]) {
      const run = journal[name].bind(journal);
      journal[name] = async (...values) => {
        if (!journal.active || journal.foreign(journal.active)) throw new Problem(store.readOnly ? 403 : 500, store.readOnly || "This save did not take the lock of the folder in Obsidian.");
        return run(...values);
      };
    }
    // The folder can go at any time, and nothing makes an empty one in its place.
    const prepare = store.prepare.bind(store);
    store.prepare = async () => { if (!(await exists(path.join(root, HOME)))) throw new Problem(503, texts.away); return prepare(); };
    const joins = store.outside.bind(store), today = () => new Date().toISOString().slice(0, 10);
    store.outside = async (file) => {
      await joins(file);
      if (store.readOnly) return;
      if (store.lastBackupDay !== today()) await store.mutate(() => {}).catch(report); // the day's backup, also on a day with changes only in Obsidian
      if (!file || file.startsWith(path.join(root, "Organisations") + path.sep)) await join();
    };
    await store.init();
    folder = store;
    if (watching) folder.watch();
    if (!folder.readOnly) folder.settleAll().catch(report);
  };
  const report = (error) => { if (!(error.status < 500)) console.error(`The folder in Obsidian: ${error.message}`); };

  // At each request and each save, because the disk, the form of the files and the plugin can change at any time.
  const look = () => (looking ||= (async () => {
    known ||= await pairs(ids);
    const note = await fs.readFile(path.join(root, HOME), "utf8").catch(() => null), back = away, closed = problem;
    away = note === null || !(await exists(path.join(root, "Projects")));
    const home = homeOf(note);
    if (home) form = home.format ?? 0; // an empty note: a program writes it now
    problem = away ? texts.away : form > FORMAT ? texts.newer : !(await exists(path.join(root, ".pencils", "saving.last"))) ? texts.old : !(await exists(path.join(root, ".pencils"), fs.constants.W_OK)) ? texts.closed : null;
    if (folder) folder.readOnly = problem || false;
    if (away) return;
    try {
      if (!folder) await open();
      else if (back) { folder.rewatch(); folder.changed(); }
      if (!problem && (closed || (owed && Date.now() > owed))) join(); // what changed on one side in that time
      await folder.init();
      await remember();
    } catch (error) { report(error); away = true; problem = `Pencils cannot open the folder "${place}" of your Obsidian vault: ${error.message}`; }
  })().finally(() => { looking = null; }));
  // The projects of the folder, for the time when it is away: an old copy on the server must not show then.
  const remember = async () => {
    const now = new Map(folder.found.projects.map((id) => [id, folder.places.get(`Projects/${id}`)])), used = new Set(folder.places.values());
    // A project.md that nobody can read for a moment: its folder is still there.
    for (const [id, at] of known) if (!now.has(id) && !used.has(at) && await exists(path.join(root, at))) now.set(id, at);
    if (same([...now], [...known])) return;
    known = now;
    await fs.writeFile(ids, JSON.stringify([...now]));
  };

  const keyOf = (store, value) => store.address(value).split("/").slice(0, 2).join("/").replace(/^(Organisations\/.*)\.md$/, "$1");
  const has = (store, key) => store.places.has(key) || store.twins.has(key);
  const of = (value) => {
    if (typeof value !== "string" || (path.isAbsolute(value) && !value.startsWith(root + path.sep) && !value.startsWith(kept + path.sep))) return main;
    if (path.isAbsolute(value)) return folder || main;
    const key = value.includes("/") ? value : `Projects/${value}`, [base, id] = key.split("/");
    if (base === "Projects" && away && known?.has(id)) throw new Problem(503, problem);
    if (!folder || away) return main;
    if (base === "Organisations") return has(main, keyOf(main, key)) ? main : folder;
    if (has(folder, `${base}/${id}`)) return folder;
    if (known?.has(id)) throw new Problem(503, `Pencils cannot read this project in the folder "${place}" now. Try again in a moment.`); // never its old copy
    return !has(main, keyOf(main, key)) && has(folder, keyOf(folder, key)) ? folder : main; // a path with names
  };
  const organisation = (store, id) => Boolean(store) && has(store, `Organisations/${id}`);
  const organisationOf = (id) => (!organisation(main, id) && !away && organisation(folder, id) ? folder : main);

  // `joined`: what the join of this save wrote. There is none in a save without the lock of the folder, and such a change waits in the app.
  // The organisations that are in both places. The data sources stay apart, because each program reads its own.
  const inBoth = async () => (!joined ? [] : (await folder.listOrganisations()).organisations.filter(({ id }) => organisation(main, id)));
  const mirror = async () => {
    agreed ||= await pairs(notes);
    for (const one of await inBoth()) {
      const mine = await main.getOrganisation(one.id), before = agreed.get(one.id), made = [mine.created, one.created];
      let now;
      // Another note with this ID knows nothing of the people that were in the one before it: the folder is a new one, or a person removed a note.
      try { now = joinOrganisation(joined.get(one.id) ?? (same(before?.made, made) ? before : NEW), mine, one); } catch (error) { report(new Error(`${one.title}: ${error.message}`)); continue; } // a person wrote something into the note that Pencils cannot use
      for (const [store, old] of [[main, mine], [folder, one]]) if (!same(shared(old), now)) await store.updateOrganisation(one.id, { ...now, revision: old.revision });
      joined.set(one.id, { made, ...now });
    }
  };
  // After the save, because only then both notes have it. A stop before this moment joins them again.
  const agree = async (now) => {
    const before = JSON.stringify([...agreed]);
    for (const [id, one] of now) agreed.set(id, one);
    if (JSON.stringify([...agreed]) !== before) await fs.writeFile(notes, JSON.stringify([...agreed]));
  };
  // A backup can be from before the two notes joined, so a person who is not in it did not go out. The next request joins them again.
  const forget = async () => { agreed = new Map(); await fs.rm(notes, { force: true }); owed = 1; };
  const again = () => { owed = Date.now() + 2 * folder.saving.patience; };
  const join = () => { owed = 0; return own.mutate(mirror).catch((error) => { again(); report(error); }); };

  // No key of a project comes two times.
  const keys = [main, VaultStore.prototype].map((one) => one.keyOwners);
  main.keyOwners = async () => new Map([...(await keys[0].call(main)), ...(folder && !away ? await keys[1].call(folder) : [])]);

  const inFolder = async (id) => Boolean(folder && (await folder.backups()).some((backup) => backup.id === id));
  const own = {
    of,
    async init() { await main.init(); await look(); },
    async ready() { await main.ready(); await look(); },
    missed: async () => Boolean(folder && !away && (await folder.missed())), // for a page that reads all projects
    steady: (read, whole) => main.steady(() => (folder && !away ? folder.steady(read, whole) : read()), whole),
    watch() { watching = true; main.watch(); folder?.watch(); },
    close() { watching = false; main.close(); folder?.close(); },
    // A save that names its project waits only for the place of that project.
    async mutate(work, { project, ...options } = {}) {
      await look();
      if (project?.startsWith("p-")) return of(project).mutate(work, options); // the address can also name a data source
      if (folder?.readOnly !== false) return main.mutate(work, options);
      let inside = false, now;
      const all = async () => { joined = now = new Map(); try { return await work(); } finally { joined = null; } };
      const result = await main.mutate(async () => {
        try { return await folder.mutate(() => { inside = true; return all(); }, options); } catch (error) {
          if (inside) throw error;
          report(error); // the folder gives no lock, for example on a full disk: a save for the app's own vault does not need it
          again();
          return work();
        }
      }, options);
      if (now?.size) await agree(now).catch(report);
      return result;
    },
    async list(id = null) {
      const [a, b] = await Promise.all([main.list(), folder && !away ? folder.list() : { projects: [], warnings: [] }]);
      if (id !== null) await own.getOrganisation(id);
      const projects = [...a.projects.filter((one) => !known?.has(one.id)), ...b.projects]; // an old copy does not show
      return { projects: byTitle(projects.filter((one) => id === null || one.organisation === id)), warnings: [...a.warnings, ...b.warnings, ...(problem ? [problem] : [])] };
    },
    async listOrganisations() {
      const [a, b] = await Promise.all([main.listOrganisations(), folder && !away ? folder.listOrganisations() : { organisations: [], warnings: [] }]);
      return { organisations: byTitle([...a.organisations, ...b.organisations.filter((one) => !organisation(main, one.id))]), warnings: [...a.warnings, ...b.warnings] };
    },
    organisationFile: (id) => organisationOf(id).organisationFile(id),
    getOrganisation: (id) => organisationOf(id).getOrganisation(id),
    async updateOrganisation(id, input) {
      const both = organisation(main, id) && !away && organisation(folder, id);
      if (!both) return organisationOf(id).updateOrganisation(id, input);
      await mirror(); // then an old page gets the message that the organisation changed
      // A page that is behind gets the new one with its next request, also if the watcher of the disk does not work.
      const now = await main.updateOrganisation(id, input).catch((error) => { if (error.status === 409) owed = 1; throw error; });
      await mirror();
      return now;
    },
    createProject: (input, ...more) => organisationOf(input.organisation || DEFAULT_ORGANISATION).createProject(input, ...more),
    keyOwners: () => main.keyOwners(),
    public: (record, file) => of(file).public(record, file),
    auditRecord: (before, after, ...more) => of((after || before)?.data.project).auditRecord(before, after, ...more),
    overview: (allowed) => main.overview.call(all, allowed),
    async issues() { return [...(await main.issues()), ...(folder && !away ? await folder.issues() : [])]; },
    async trash() { return [...(await main.trash()), ...(folder && !away ? await folder.trash() : [])]; },
    async restoreTrash(key) { return (folder && !away && (await folder.trash()).some((one) => one.key === key) ? folder : main).restoreTrash(key); },
    async purgeTrash(...now) { return (await main.purgeTrash(...now)) + (folder?.readOnly === false ? await folder.purgeTrash(...now) : 0); },
    async pruneHistory(...now) { return (await main.pruneHistory(...now)) + (folder ? await folder.pruneHistory(...now) : 0); },
    async backups() {
      const more = folder ? await folder.backups() : [];
      return [...(await main.backups()), ...more.map((one) => ({ ...one, reason: `${one.reason} (the folder in Obsidian)` }))].sort((a, b) => b.created.localeCompare(a.created));
    },
    async createBackup(...values) { const now = await main.createBackup(...values); if (folder && !away) await folder.createBackup(...values); return now; },
    async backupBytes(id) { return (await inFolder(id) ? folder : main).backupBytes(id); },
    async verifyBackup(id) { return (await inFolder(id) ? folder : main).verifyBackup(id); },
    async restoreBackup(id) {
      if (await inFolder(id)) throw new Problem(409, `Pencils does not put this backup back, because Obsidian uses the folder "${place}" too. Download it. Then copy the files that you need.`);
      await forget();
      return main.restoreBackup(id);
    },
    async importBackup(input) { await forget(); return main.importBackup(input); },
    async importBackupBytes(bytes) { await forget(); return main.importBackupBytes(bytes); },
  };
  const both = ["audit", "automations", "auditUser"]; // what the server gives to its store
  const all = new Proxy(main, {
    get(_, name) {
      if (Object.hasOwn(own, name)) return own[name];
      if (name === "queue") return Promise.all([main.queue, folder?.queue]);
      const value = main[name];
      if (typeof value !== "function" || name === "constructor") return value;
      if (FIRST.includes(name)) return (...values) => { const store = of(values[0]); return store[name](...values); };
      if (SERVER.includes(name)) return value.bind(main);
      throw new Error(`The call "${String(name)}" has no rule for two places (vault-folder.js).`);
    },
    set(_, name, value) { main[name] = value; if (folder && both.includes(name)) folder[name] = value; return true; },
  });
  return all;
}
