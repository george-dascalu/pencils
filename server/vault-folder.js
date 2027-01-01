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
const OWN = ["auditRecord", "backupBytes", "backups", "close", "createBackup", "createProject", "getOrganisation", "init", "keyOwners", "list", "listOrganisations", "mutate", "of", "organisationFile", "overview", "public", "purgeTrash", "pruneHistory", "ready", "restoreBackup", "restoreTrash", "trash", "updateOrganisation", "verifyBackup", "watch"];
export const RULES = new Set([...FIRST, ...SERVER, ...OWN]);

const SHARED = ["title", "color", "people", "teams"]; // of an organisation that is in both places
const exists = (file) => fs.access(file).then(() => true, () => false);
const byTitle = (list) => list.sort((a, b) => String(a.title).localeCompare(String(b.title)));

// `root` is the folder on this disk, and `place` is its path in the vault, which Obsidian needs in a board.
export function withFolder(main, root, place) {
  const kept = path.join(main.root, ".pencils", "vault-folder"), ids = path.join(kept, "projects.json");
  const texts = {
    away: `The folder "${place}" of your Obsidian vault is not there, so its projects do not show. Connect its disk, and then restart the Pencils app if they do not come back.`,
    newer: `The folder "${place}" of your Obsidian vault has files of a newer version of Pencils. You can look at its projects here. To change them, update the Pencils app.`,
    old: `Update the Pencils plugin in Obsidian on this computer, and open Obsidian one time. Until then you can look at the projects of the folder "${place}" here, but not change them.`,
  };
  let folder = null, away = true, problem = texts.away, known = null, looking = null, watching = false;

  const open = async () => {
    await fs.mkdir(kept, { recursive: true });
    const own = path.join(kept, "device"), device = (await fs.readFile(own, "utf8").catch(() => "")) || randomUUID().slice(0, 8);
    await fs.writeFile(own, device);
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
    const joins = store.outside.bind(store), today = () => new Date().toISOString().slice(0, 10);
    store.outside = async (file) => {
      await joins(file);
      if (store.readOnly) return;
      if (store.lastBackupDay !== today()) await store.mutate(() => {}).catch(report); // the day's backup, also on a day with changes only in Obsidian
      if (!file || file.startsWith(path.join(root, "Organisations") + path.sep)) await main.mutate(mirror).catch(report);
    };
    await store.init();
    folder = store;
    if (watching) folder.watch();
    main.mutate(mirror).then(() => !folder.readOnly && folder.settleAll()).catch(report);
  };
  const report = (error) => { if (!(error.status < 500)) console.error(`The folder in Obsidian: ${error.message}`); };

  // At each request and each save, because the disk, the form of the files and the plugin can change at any time.
  const look = () => (looking ||= (async () => {
    known ||= new Set(await fs.readFile(ids, "utf8").then(JSON.parse).catch(() => []));
    const note = await fs.readFile(path.join(root, HOME), "utf8").catch(() => null), back = away;
    away = note === null || !(await exists(path.join(root, "Projects")));
    problem = away ? texts.away : (homeOf(note)?.format ?? 0) > FORMAT ? texts.newer : !(await exists(path.join(root, ".pencils", "saving.last"))) ? texts.old : null;
    if (folder) folder.readOnly = problem || false;
    if (away) return;
    try {
      if (!folder) await open();
      else if (back) { folder.rewatch(); folder.changed(); }
      if (folder.stale) await folder.init();
      await remember();
    } catch (error) { report(error); away = true; problem = `Pencils cannot open the folder "${place}" of your Obsidian vault: ${error.message}`; }
  })().finally(() => { looking = null; }));
  // The projects of the folder, for the time when it is away: an old copy on the server must not show then.
  const remember = async () => {
    const now = folder.found.projects || [];
    if (now.length === known.size && now.every((id) => known.has(id))) return;
    known = new Set(now);
    await fs.writeFile(ids, JSON.stringify(now));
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
    return !has(main, keyOf(main, key)) && has(folder, keyOf(folder, key)) ? folder : main; // a path with names
  };
  const organisation = (store, id) => Boolean(store) && has(store, `Organisations/${id}`);
  const organisationOf = (id) => (!organisation(main, id) && !away && organisation(folder, id) ? folder : main);

  // An organisation in both places is one. Obsidian can change its note at any time, so the note in the folder counts.
  // The data sources stay apart, because each program reads its own.
  const mirror = async () => {
    if (!folder || away) return;
    for (const one of (await folder.listOrganisations()).organisations) {
      if (!organisation(main, one.id)) continue;
      const pick = (data) => JSON.stringify(SHARED.map((name) => data[name]));
      if (pick(await main.getOrganisation(one.id)) === pick(one)) continue;
      const file = main.organisationFile(one.id), old = await main.read(file);
      await main.write(file, { ...old.data, ...Object.fromEntries(SHARED.map((name) => [name, one[name]])), updated: new Date().toISOString() }, old.body, old);
    }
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
      return folder?.readOnly === false ? main.mutate(() => folder.mutate(work, options), options) : main.mutate(work, options);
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
      if (folder.readOnly) throw new Problem(403, folder.readOnly);
      await mirror(); // then an old page gets the message that the organisation changed
      const now = await main.updateOrganisation(id, input), { revision } = await folder.read(folder.organisationFile(id));
      await folder.updateOrganisation(id, { revision, ...Object.fromEntries(SHARED.filter((name) => name in now && name in input).map((name) => [name, now[name]])) });
      return now;
    },
    createProject: (input, ...more) => organisationOf(input.organisation || DEFAULT_ORGANISATION).createProject(input, ...more),
    keyOwners: () => main.keyOwners(),
    public: (record, file) => of(file).public(record, file),
    auditRecord: (before, after, ...more) => of((after || before)?.data.project).auditRecord(before, after, ...more),
    overview: (allowed) => main.overview.call(all, allowed),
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
