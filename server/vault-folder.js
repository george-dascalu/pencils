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
import { VaultStore } from "./vault-store.js";
import { DEFAULT_ORGANISATION } from "./values.js";

// The first value of these calls is a project, an address or a path, and says which place the call goes to.
const FIRST = ["address", "attach", "attachment", "boardDependency", "canvasBacklinks", "canvasNote", "canvasNoteChoices", "children", "createBoard", "createDocument", "createTask", "deleteTask", "delta", "editCanvasNote", "ensureTaskIdentities", "file", "getDocument", "history", "historyPage", "historyVersion", "importNotes", "projectDir", "projectTrash", "read", "removeRecord", "resolveFile", "restoreProjectTrash", "restoreTask", "restoreVersion", "safe", "sketch", "snapshot", "temporary", "undoBoard", "updateBoard", "updateDocument", "updateProject", "updateTask", "write"];
// These need no place, or are only for the vault of the server.
const SERVER = ["announce", "checkRevision", "createOrganisation", "demo", "importBackup", "importBackupBytes", "personalSpace", "validateBoard", "validateTask"];
const OWN = ["auditRecord", "backupBytes", "backups", "close", "createBackup", "createProject", "getOrganisation", "init", "issues", "keyOwners", "list", "listOrganisations", "mutate", "of", "organisationFile", "overview", "public", "purgeTrash", "pruneHistory", "ready", "restoreBackup", "restoreTrash", "trash", "updateOrganisation", "verifyBackup", "watch"];
export const RULES = new Set([...FIRST, ...SERVER, ...OWN]);

const exists = (file, mode) => fs.access(file, mode).then(() => true, () => false);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// An organisation in both places is one. `old` is what both notes had before; at the first start, that is a new
// organisation. A change on one side goes to the other one. If both sides changed one value, the newer note counts.
const NEW = { title: "Our organisation", color: "#66856f", people: [], teams: [] };
const shared = (data) => Object.fromEntries(Object.entries(NEW).map(([name, value]) => [name, data[name] ?? value]));
function joinOrganisation(old, app, folder) {
  const pick = (old, a, b) => (same(a, b) || same(b, old) || b === undefined ? a : same(a, old) || a === undefined || folder.updated > app.updated ? b : a);
  const gone = (old, a, b) => old && (!a && same(b, old) || !b && same(a, old)); // one side took it out
  const list = (name) => {
    const [before, mine, theirs] = [old, app, folder].map((one) => new Map((one[name] ?? []).map((item) => [item.id, item])));
    return [...new Set([...mine.keys(), ...theirs.keys()])].flatMap((id) => { const all = [before, mine, theirs].map((one) => one.get(id)); return gone(...all) ? [] : [pick(...all)]; });
  };
  const used = new Set(), named = (one) => { // two people with one name can be two people, and the projects have their IDs
    let { name } = one;
    for (let n = 1; used.has(name.trim().toLowerCase()); n++) name = `${one.name.trim().slice(0, 85)} (Obsidian${n > 1 ? ` ${n}` : ""})`;
    used.add(name.trim().toLowerCase());
    return { ...one, name };
  };
  const people = list("people").map(named), known = new Set(people.map(({ id }) => id));
  used.clear();
  const teams = list("teams").map(named).map((team) => ({ ...team, members: (team.members ?? []).filter((id) => known.has(id)) }));
  return { title: pick(old.title, app.title, folder.title), color: pick(old.color, app.color, folder.color), people, teams };
}
const byTitle = (list) => list.sort((a, b) => String(a.title).localeCompare(String(b.title)));

// `root` is the folder on this disk, and `place` is its path in the vault, which Obsidian needs in a board.
export function withFolder(main, root, place) {
  const kept = path.join(main.root, ".pencils", "vault-folder"), ids = path.join(kept, "projects.json"), notes = path.join(kept, "organisations.json");
  const texts = {
    away: `The folder "${place}" of your Obsidian vault is not there, so its projects do not show. Connect its disk, and then restart the Pencils app if they do not come back.`,
    newer: `The folder "${place}" of your Obsidian vault has files of a newer version of Pencils. You can look at its projects here. To change them, update the Pencils app.`,
    closed: `Pencils cannot write in the folder "${place}" of your Obsidian vault. You can look at its projects here, but not change them.`,
    old: `Update the Pencils plugin in Obsidian on this computer, and open Obsidian one time. Until then you can look at the projects of the folder "${place}" here, but not change them.`,
  };
  let folder = null, away = true, problem = texts.away, known = null, agreed = null, joined = false, looking = null, watching = false;

  const open = async () => {
    await fs.mkdir(kept, { recursive: true });
    const name = path.join(kept, "device"), device = (await fs.readFile(name, "utf8").catch(() => "")) || randomUUID().slice(0, 8);
    await fs.writeFile(name, device);
    const store = new VaultStore(root, { hidden: ".pencils-server", kept, readOnly: problem || false });
    Object.assign(store, { place, device, home: false, person: "Pencils app", saving: new SavingLock(fs, root, "server"), audit: main.audit, automations: main.automations });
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
      if (!file || file.startsWith(path.join(root, "Organisations") + path.sep)) await own.mutate(mirror).catch(report);
    };
    await store.init();
    folder = store;
    if (watching) folder.watch();
    if (!folder.readOnly) folder.settleAll().catch(report);
  };
  const report = (error) => { if (!(error.status < 500)) console.error(`The folder in Obsidian: ${error.message}`); };

  // At each request and each save, because the disk, the form of the files and the plugin can change at any time.
  const look = () => (looking ||= (async () => {
    known ||= new Map(await fs.readFile(ids, "utf8").then(JSON.parse).catch(() => []));
    const note = await fs.readFile(path.join(root, HOME), "utf8").catch(() => null), back = away, closed = problem;
    away = note === null || !(await exists(path.join(root, "Projects")));
    problem = away ? texts.away : (homeOf(note)?.format ?? 0) > FORMAT ? texts.newer : !(await exists(path.join(root, ".pencils", "saving.last"))) ? texts.old : !(await exists(path.join(root, ".pencils"), fs.constants.W_OK)) ? texts.closed : null;
    if (folder) folder.readOnly = problem || false;
    if (away) return;
    try {
      if (!folder) await open();
      else if (back) { folder.rewatch(); folder.changed(); }
      if (closed && !problem) own.mutate(mirror).catch(report); // what changed on one side in that time
      if (folder.stale) await folder.init();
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

  // The organisations that are in both places. The data sources stay apart, because each program reads its own.
  const inBoth = async () => (!folder || folder.readOnly ? [] : (await folder.listOrganisations()).organisations.filter(({ id }) => organisation(main, id)));
  const mirror = async () => {
    joined = true;
    agreed ||= new Map(await fs.readFile(notes, "utf8").then(JSON.parse).catch(() => []));
    for (const one of await inBoth()) {
      const mine = await main.getOrganisation(one.id), now = joinOrganisation(agreed.get(one.id) ?? NEW, mine, one);
      for (const [store, old] of [[main, mine], [folder, one]]) if (!same(shared(old), now)) await store.updateOrganisation(one.id, { ...now, revision: old.revision });
    }
  };
  // After the save, because only then both notes have it. A stop before this moment joins them again.
  const agree = async () => {
    joined = false;
    const before = JSON.stringify([...agreed]);
    for (const one of await inBoth()) { const now = shared(one); if (same(now, shared(await main.getOrganisation(one.id)))) agreed.set(one.id, now); }
    if (JSON.stringify([...agreed]) !== before) await fs.writeFile(notes, JSON.stringify([...agreed]));
  };

  // No key of a project comes two times.
  const keys = [main, VaultStore.prototype].map((one) => one.keyOwners);
  main.keyOwners = async () => new Map([...(await keys[0].call(main)), ...(folder && !away ? await keys[1].call(folder) : [])]);

  const inFolder = async (id) => Boolean(folder && (await folder.backups()).some((backup) => backup.id === id));
  const own = {
    of,
    async init() { await main.init(); await look(); },
    async ready() { await main.ready(); await look(); },
    watch() { watching = true; main.watch(); folder?.watch(); },
    close() { watching = false; main.close(); folder?.close(); },
    // A save that names its project waits only for the place of that project.
    async mutate(work, { project, ...options } = {}) {
      await look();
      if (project?.startsWith("p-")) return of(project).mutate(work, options); // the address can also name a data source
      if (folder?.readOnly !== false) return main.mutate(work, options);
      let inside = false;
      const result = await main.mutate(async () => {
        try { return await folder.mutate(() => { inside = true; return work(); }, options); } catch (error) {
          if (inside) throw error;
          report(error); // the folder gives no lock, for example on a full disk: a save for the app's own vault does not need it
          return work();
        }
      }, options);
      if (joined) await agree().catch(report);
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
      const now = await main.updateOrganisation(id, input);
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
      if (await inFolder(id)) throw new Problem(409, `Pencils does not put this backup back, because Obsidian uses the folder "${place}" too. Download it, and copy the files that you need.`);
      return main.restoreBackup(id);
    },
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
