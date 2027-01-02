import { boardsMethods } from "./services/boards.js";
import { tasksMethods } from "./services/tasks.js";
import { documentsMethods } from "./services/documents.js";
import { WriteJournal } from "./journal.js";
import { ledgerFrontmatter, parseLedger } from "./identity-ledger.js";
import { changedFields } from "./audit.js";
import { documentFolders, documentFolder } from "./document-folders.js";
import { hierarchyError } from "../public/hierarchy-model.js";
import { hasStatus, initialStatus } from "../public/workflow-model.js";
import { directory, projectPeople, membersForProject } from "./teams.js";
import { installIdentity } from "./identity.js";
import { KINDS, OWN, boardID, installNames, keyOf } from "./names.js";
import { sourceList, sourcesOf } from "./source-join.js";
import { dataSourceID, outsideSources, publicSource, withoutPlans } from "./data-sources.js";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import YAML from "yaml";
import { EventEmitter } from "node:events";
import { watch, readdirSync, statSync } from "node:fs";
import { Problem } from "./problem.js";
import { schema, upgradeDefaultTaskTypes, validateViews, progress } from "./model.js";
import { installRecovery } from "./recovery.js";
import { decodeCanvas, encodeCanvas } from "../public/canvas-format.js";
import { installCanvas } from "./canvas.js";
import { installWorkspace } from "./workspace.js";
import { DEFAULT_ORGANISATION, idPattern, now, hash, validId, title, body, choice, tags, color, personalOrganisation, isPersonalOrganisation } from "./values.js";
export { STATUSES, TYPES, PRIORITIES, DEFAULT_ORGANISATION } from "./values.js";
export { Problem } from "./problem.js";

function parse(text, file, store) {
  // Some editors start files with a byte order mark; it isn't part of the frontmatter or JSON.
  text = text.replace(/^\uFEFF/, "");
  if (file.endsWith(".canvas") || /^\s*\{/.test(text)) {
    try {
      const address = store.address(file), [base, project] = address.split("/"),
        source = JSON.parse(text), named = store.addressed(source, base === "Projects" ? project : undefined), said = source.pencils?.id;
      const name = path.basename(file, ".canvas");
      const defaults =
        base === "Projects"
          ? {
              project,
              id: boardID(path.basename(address, ".canvas")),
              title: name,
            }
          : {};
      const data = decodeCanvas(source, defaults);
      return {
        data,
        canvas: true,
        said, // its ID, as the file says it
        body: source.pencils?.body || "",
        revision: named ? store.boardRevision(source) : hash(text),
        raw: text,
      };
    } catch (error) {
      throw new Problem(
        422,
        `The canvas in ${path.basename(file)} is not valid: ${error.message}`,
      );
    }
  }
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match) {
    if (text.startsWith("---"))
      throw new Problem(
        422,
        `The YAML frontmatter in ${path.basename(file)} is not valid.`,
      );
    const [base, project] = store.address(file).split("/");
    return {
      data: {
        id: path.basename(file, ".md"),
        kind: "note",
        project: base === "Projects" ? project : undefined,
        title: path.basename(file, ".md"),
      },
      plain: true,
      body: text,
      raw: text,
      revision: hash(text),
    };
  }
  // The card number register in its usual form skips the YAML parser (F0.22-51).
  const ledger = path.basename(file) === "identity.md" && parseLedger(match[1]);
  if (ledger) return { data: ledger, ledger: true, body: match[2], revision: hash(text), raw: text };
  const doc = YAML.parseDocument(match[1]);
  if (doc.errors.length)
    throw new Problem(
      422,
      `The YAML in ${path.basename(file)} is not valid: ${doc.errors[0].message}`,
    );
  const data = doc.toJS({ maxAliasCount: 50 });
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Problem(422, "Frontmatter must be a YAML mapping.");
  return { data, doc, body: match[2], revision: hash(text), raw: text };
}

const readOnly = (reason) => new Problem(403, typeof reason === "string" ? reason : "This copy is read-only.");

export class Store {
  // For another host than the server. `readOnly` changes no file. `adapter` is for the files of an app such as Obsidian:
  // they have no symbolic links, no other process writes them, and a stop can leave a part of a file that a save replaces.
  // `hidden` is for the files of this program only: another program that uses the same folder has its own (vault-folder.js).
  // `kept` has the versions and the backups, and can be on another disk.
  constructor(root, { readOnly = false, adapter = false, hidden = ".pencils", kept = root } = {}) {
    this.root = path.resolve(root);
    this.hidden = path.join(this.root, hidden);
    this.kept = path.resolve(kept);
    this.readOnly = readOnly;
    this.adapter = adapter;
    this.queue = Promise.resolve();
    this.initialising = null;
    this.cache = new Map();
    this.snapshots = new Map();
    this.childrenCache = new Map();
    this.childrenReads = new Map();
    // Per project, the cards each creation request or board object made (F0.22-51): from every full
    // card list and this server's own saves since, so a repeated create needn't read every card.
    this.requests = new Map();
    this.ledgers = new Map();
    this.drift = 0;
    this.events = new EventEmitter();
    this.events.setMaxListeners(0);
    // Counts the changes from the time of this start, so a page from before a restart never holds a
    // number that this run gives to another change (F0.24-10).
    this.version = Date.now();
    this.changeLog=[];
    this.recentWrites=new Map();
    this.journal=new WriteJournal(this);
    // The names on the disk (names.js). `stale`: they can be others now.
    Object.assign(this, { places: new Map(), owners: new Map(), twins: new Map(), doubts: new Map(), found: { projects: [], organisations: [], warnings: [] }, names: null, files: new Map(), turn: 0, stale: true, doubt: false, dirty: new Set() });
    // The names that files get at the end of this save, the count of renames, and the folders that got another name a moment ago.
    Object.assign(this, { coming: new Map(), renames: 0, shifts: [], watchFiles: new Set() });
  }
  async init() {
    // A single, restart-safe migration. Project paths, task IDs and canvas links stay stable.
    if (!this.initialising)
      this.initialising = this.initialise().catch((error) => {
        this.initialising = null;
        throw error;
      });
    await this.initialising;
    if (this.stale || this.locating) await this.locate(); // another reader can be in the middle of it
  }
  // Before each request: a folder can have another name now.
  async ready() {
    if (this.stale || this.locating) await this.init();
  }
  async initialise() {
    if (this.readOnly) return;
    await this.prepare();
    await this.locate();
    await this.upgrade();
  }
  // What each device needs before it writes: the repair of a save that stopped, and the folders.
  async prepare() {
    await fs.mkdir(this.root, { recursive: true });
    await this.journal.recover();
    const temporary = path.dirname(this.temporary(path.join(this.root, "x")));
    if (temporary !== this.root) {
      await fs.rm(temporary, { recursive: true, force: true }); // a stop can leave a file there
      await fs.mkdir(temporary, { recursive: true });
    }
    for (const name of ["Projects", "Organisations"]) {
      const dir = path.join(this.root, name);
      await this.safe(dir);
      await fs.mkdir(dir, { recursive: true });
    }
  }
  // The first organisation, the present form of older projects, and the card numbers.
  async defaultOrganisation() {
    if (this.places.has(`Organisations/${DEFAULT_ORGANISATION}`)) return; // also with two notes of it
    const defaultFile = this.organisationFile(DEFAULT_ORGANISATION);
    await this.safe(defaultFile);
    try {
      await fs.access(defaultFile);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await this.write(
        defaultFile,
        {
          id: DEFAULT_ORGANISATION,
          kind: "organisation",
          title: "Our organisation",
          color: "#66856f",
          created: now(),
          updated: now(),
        },
        "A shared space for our projects.\n",
      );
    }
  }
  async upgrade() {
    await this.defaultOrganisation();
    for (const id of this.found.projects) {
      let file, record;
      try {
        file = this.file(id, "project");
        record = await this.read(file);
      } catch {
        continue;
      } // Unreadable notes remain untouched and are reported by list().
      const upgradedSchema = upgradeDefaultTaskTypes(record.data.schema);
      if (!Object.hasOwn(record.data, "organisation") || upgradedSchema !== record.data.schema) {
        await this.write(
          file,
          { ...record.data,
            organisation: record.data.organisation ?? DEFAULT_ORGANISATION,
            ...(upgradedSchema ? { schema: upgradedSchema } : {}),
          },
          record.body,
          record,
        );
      }
      await this.ensureTaskIdentities(id);
      await this.migrateBoards(id);
    }
  }
  // Serialize app writers; file revisions also detect edits from Obsidian/other clients.
  mutate(fn, { user = "System", action } = {}) {
    if (this.readOnly) return Promise.reject(readOnly(this.readOnly));
    const next = this.queue.then(async () => {
      await this.init();
      await this.relocate();
      await this.journal.start({ scoped: true });
      this.auditPending = new Map(); this.auditUser = user; this.auditAction = action;
      const version=this.version;
      let tx;
      try {const result=await this.journal.run(async()=>{tx=this.journal.active;if(this.journal.other){this.journal.other=false;await this.lookAgain();}await this.autoBackup();const result=await fn();await this.settleNames();return result;});await this.journal.finish(true);await this.pruneAfterWrite();
        const changes=this.changeLog.filter(c=>c.version>version);
        if(changes.length){const projects=new Set(changes.map(c=>c.record?.kind!=="project"?c.record?.project:null));if(projects.has(null)||projects.has(undefined))this.events.emit("change",this.version,{});else for(const project of projects)this.events.emit("change",this.version,{project});}
        if (this.audit) for (const entry of this.auditPending.values()) {
          const { project, ...record } = entry;
          await this.audit.record(project, { at: Date.now(), user: this.auditUser, ...record });
        }
        return result;}
      catch(error){const touched=!tx||tx.files.length||tx.moves.length;try{await this.journal.finish(false);}finally{if(touched)this.changed();}throw error;}
      finally { this.coming.clear(); this.renaming = false; this.auditPending = null; this.auditUser = null; this.auditAction = null; }
    });
    this.queue = next.catch(() => {});
    return next;
  }
  auditRecord(before, after, action = this.auditAction) {
    if (!this.auditPending) return;
    const data = after?.data || before?.data;
    const kind = { task: "card", document: "document", board: "board", link: "link" }[data?.kind];
    if (!kind) return;
    const key = `${data.project}/${kind}/${data.id}`, previous = this.auditPending.get(key);
    const fields = changedFields(before, after && { ...after.data, body: after.body });
    if (!action && before && after && !fields.length && data.kind !== "board") return;
    this.auditPending.set(key, { project: data.project, kind, id: data.id, title: data.title || "", ...(data.key ? { key: data.key } : {}),
      action: previous?.action === "created" ? "created" : action || (before ? "edited" : "created"), fields: [...new Set([...(previous?.fields || []), ...fields])].sort() });
  }
  changed(file=null, value=null) {
    this.version++;
    if (value?.kind === "task") this.noteRequests(value.project, [value]);
    else if (value?.kind === "project" || value?.kind === "organisation") {
      const base = value.kind === "project" ? "Projects" : "Organisations";
      if (!this.places.has(`${base}/${value.id}`)) this.know(`${base}/${value.id}`, `${base}/${value.kind === "project" ? path.basename(path.dirname(file)) : path.basename(file, ".md")}`);
    }
    if (!value) {
      if (!file) this.stale = this.doubt = true;
      else if (this.unsure(file)) file = null;
    }
    const relative=file?this.address(file):"";
    if (!value) {
      // Not this store's own write (another app, a restore, a rollback): read the project's cards afresh.
      const owner = file ? /^Projects\/([\w-]+)\/(?:tasks\/|identity\.md$)/.exec(relative)?.[1] : null;
      if (!file || owner) this.distrust(owner);
    }
    const match=file && /^Projects\/([\w-]+)\/(?:(tasks|boards|documents)\/([\w-]+)\.(md|canvas)|project\.md)$/.exec(relative);
    const identity=file && /^Projects\/([\w-]+)\/identity\.md$/.exec(relative);
    const record=match?{project:match[1],kind:match[2] || "project",id:match[3] || match[1]}:identity?{project:identity[1],kind:"identity",id:"identity"}:null;
    // A changed workflow can turn files that weren't cards into cards.
    if (record?.kind === "project") this.distrust(record.project);
    if (!record) this.childrenCache.clear();
    else if (record.kind === "project") {
      for (const key of this.childrenCache.keys())
        if (key.startsWith(record.project + "/")) this.childrenCache.delete(key);
    } else {
      const key = `${record.project}/${record.kind}`, cached = this.childrenCache.get(key);
      if (value && cached && !cached.value.warnings.length) {
        // Maintain the short-lived projection from our own confirmed writes.
        const items = [...cached.value.items];
        const index = items.findIndex(item => item.id === value.id);
        const shown = cached.config ? this.shownTask(value, cached.config) : value;
        if (index < 0) items.push(shown); else items[index] = shown;
        cached.value = { items, warnings: [] };
      } else this.childrenCache.delete(key);
    }
    this.addChange(record);
  }
  addChange(record) {
    this.changeLog.push({version:this.version,record});if(this.changeLog.length>1000)this.changeLog.shift();
    if(!this.journal.active)this.events.emit("change",this.version,{project:record?.kind!=="project"?record?.project:null});
  }
  // A change that is in no file, such as a new copy of a data source (data-sources.js).
  announce(record) {
    this.version++;
    this.addChange(record);
    return this.version;
  }
  // Card numbers and create requests are trusted from this store's own writes only while nothing
  // else has changed the cards (F0.22-51); `drift` tells a listing begun before a change about it.
  distrust(project = null) {
    this.drift++;
    for (const [id, entry] of this.requests) if (!project || id === project) entry.complete = false;
    if (project) this.ledgers.delete(project); else this.ledgers.clear();
  }
  async delta(project,since,options = {}){
    const version=this.version;if(!Number.isInteger(since) || since<0 || since>version || since<(this.changeLog[0]?.version ?? version+1)-1)return {full:true,version};
    const changes=this.changeLog.filter(c=>c.version>since);if(changes.some(c=>!c.record))return {full:true,version};
    const records=new Map();for(const {record:r} of changes)if(r.project===project && r.kind!=="identity")records.set(`${r.kind}/${r.id}`,r);
    const result=[];for(const r of records.values()){try{const file=this.file(project,r.kind,r.id),record=await this.read(file);const config=r.kind==="tasks"&&schema((await this.read(this.file(project,"project"))).data.schema);if(config)this.validateTask(record.data,config);if(r.kind==="boards")this.validateBoard(record.data);if(r.kind==="documents")this.validateDocument(record.data);result.push({kind:r.kind,value:r.kind === "boards" && options.summaries && options.board !== r.id ? this.boardSummary(record,file) : config ? this.shownTask(this.public(record,file),config) : this.public(record,file)});}catch{return {full:true,version};}}
    return {full:false,version,records:result};
  }
  watch() {
    if (this.watcher || this.watchFallback) return;
    const handles = [];
    const fallback = () => {
      for (const handle of handles) handle.close();
      this.watcher = null;
      if (!this.watchFallback) {
        this.watchFallback = setInterval(() => this.changed(), 5000);
        this.watchFallback.unref();
      }
    };
    const changed = (file) => {
      if(file?.endsWith(".tmp"))return;
      this.watchFiles.add(file);
      clearTimeout(this.watchTimer);
      this.watchTimer=setTimeout(async()=>{
        const files=[...this.watchFiles];this.watchFiles.clear();
        for(const file of files)if(!(await this.ownWrite(file))){this.changed(file);await this.outside(file);}
      },100);this.watchTimer.unref();
    };
    // One watcher per directory: Linux recursive watchers stop reporting a file once it has
    // been replaced by a rename, which is how Pencils saves, so later in-place edits (Obsidian)
    // went unseen. New directories get a watcher as they appear.
    const directories = new Map();
    const watchDirectory = (dir) => {
      if (directories.has(dir)) return;
      const handle = watch(dir, (event, name) => {
        const file = name ? path.join(dir, String(name)) : null;
        if (file && event === "rename") {
          let folder = false;
          try { folder = statSync(file).isDirectory(); } catch {}
          // Files may land in a new folder before its watcher starts: report what it holds.
          // The folder can vanish again meanwhile; then there is nothing to report.
          if (folder && !directories.has(file)) {
            try {
              watchDirectory(file);
              for (const entry of readdirSync(file, { recursive: true, withFileTypes: true }))
                if (entry.isFile()) changed(path.join(entry.parentPath, entry.name));
            } catch {}
            return;
          }
          // A removed folder may have held anything: forget it and its subfolders, refresh once.
          if (!folder && directories.has(file)) {
            for (const [dir, watcher] of directories)
              if (dir === file || dir.startsWith(file + path.sep)) { watcher.close(); directories.delete(dir); }
            return changed(null);
          }
        }
        // A watched folder's own watcher reports its files; this event says nothing new.
        if (file && directories.has(file)) return;
        changed(file);
      });
      handle.on("error", fallback);
      handle.unref();
      handles.push(handle);
      directories.set(dir, handle);
      for (const entry of readdirSync(dir, { withFileTypes: true }))
        if (entry.isDirectory()) watchDirectory(path.join(dir, entry.name));
    };
    try {
      // Recovery/history files can outnumber live notes. Watch only public content.
      for (const name of ["Projects", "Organisations"]) watchDirectory(path.join(this.root, name));
      this.watcher = {
        close: () => handles.forEach((handle) => handle.close()),
        handles,
      };
      // What changed before the watcher started went unseen.
      this.distrust();
      for (const file of [...this.watchFiles]) changed(file);
    } catch {
      fallback();
    }
  }
  // What a host does after another program changed this file (vault-store.js).
  async outside() {}
  issues() { return this.journal.issues(); }
  // The place of a project or a file, if there are two (vault-folder.js).
  of() { return this; }
  // Another program saved here a moment ago, and the watcher can be late: each file can have another name and other text.
  async lookAgain() {
    this.distrust();
    this.childrenCache.clear();
    this.stale = this.doubt = true;
    await this.locate();
  }
  // The watchers of a folder that moved still give its old path.
  rewatch(follow = (file) => file) {
    this.watchFiles = new Set([...this.watchFiles].map((file) => (file && follow(file)) || file));
    if (!this.watcher && !this.watchFallback) return;
    this.watcher?.close();
    this.watcher = null;
    clearInterval(this.watchFallback);
    this.watchFallback = null;
    this.watch();
  }
  close() {
    this.watcher?.close();
    this.watcher = null;
    clearTimeout(this.watchTimer);
    clearInterval(this.watchFallback);
    this.watchFallback = null;
  }
  // Where a save writes its new text first. In an app such as Obsidian a file beside the note would show in the list of
  // files, and a sync program would carry it.
  temporary(file) {
    const name = `${randomUUID()}.tmp`;
    if (this.adapter) return path.join(this.hidden, "tmp", name);
    return Buffer.byteLength(path.basename(file)) > 200 ? path.join(path.dirname(file), name) : `${file}.${name}`; // a name has 255 bytes
  }
  // True for a file that still holds what this store wrote. Each write is told one time.
  async ownWrite(file) {
    const expected = this.recentWrites.get(file);
    if (!expected) return this.ownMove(file);
    if (expected.gone) {
      this.recentWrites.delete(file);
      return !(await fs.stat(file).catch(() => null));
    }
    try {
      await this.safe(file);
      if (hash(await fs.readFile(file, "utf8")) !== expected.hash) return false;
    } catch { return false; }
    this.recentWrites.delete(file);
    return true;
  }
  // An app such as Obsidian tells of each file in a folder that gets another name.
  async ownMove(file) {
    const inside = (folder) => file === folder || file?.startsWith(folder + path.sep), shift = this.shifts.find(({ from, to, at }) => Date.now() - at < 10_000 && (inside(from) || inside(to)));
    if (!shift) return false;
    const stat = await fs.stat(file, { bigint: true }).catch(() => null);
    if (!stat || inside(shift.from)) return !stat && inside(shift.from);
    const known = this.cache.get(file)?.key;
    return known ? known === keyOf(stat) : Number(stat.mtimeMs) <= shift.at;
  }
  projectDir(id) {
    return this.spot("Projects", id);
  }
  organisationFile(id) {
    return `${this.spot("Organisations", id)}.md`;
  }
  file(project, kind, id) {
    const dir = this.projectDir(project);
    return kind === "project"
      ? path.join(dir, "project.md")
      : kind === "boards"
        ? path.join(dir, kind, `${this.nameOf(project, kind, id)}.canvas`)
        : path.join(dir, kind, `${this.nameOf(project, kind, id)}.md`);
  }
  async safe(file) {
    // Never follow a vault symlink outside the mounted vault.
    const root = file.startsWith(this.kept + path.sep) ? this.kept : this.root, relative = path.relative(root, file);
    if (
      relative === ".." ||
      relative.startsWith(".." + path.sep) ||
      path.isAbsolute(relative)
    )
      throw new Problem(400, "The path is outside the vault.");
    if (this.adapter) return;
    let current = await fs.realpath(root);
    for (const part of relative.split(path.sep)) {
      current = path.join(current, part);
      try {
        if ((await fs.lstat(current)).isSymbolicLink())
          throw new Problem(
            400,
            "Pencils does not support symlinks in project folders.",
          );
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  }
  async read(file) {
    await this.safe(file);
    try {
      const stat = await fs.stat(file, { bigint: true });
      const key = keyOf(stat);
      const cached = this.cache.get(file);
      if (cached?.key === key) return cached.record;
      const record = parse(await fs.readFile(file, "utf8"), file, this);
      this.cache.set(file, { key, record });
      if (this.cache.size > 20000)
        this.cache.delete(this.cache.keys().next().value);
      return record;
    } catch (error) {
      if (error.code === "ENOENT")
        throw new Problem(
          404,
          "This file no longer exists. Refresh the workspace.",
        );
      throw error;
    }
  }
  public(record, file) {
    return {
      ...record.data,
      ...(record.data.kind === "board" && record.data.operations ? { operations: record.data.operations.map(({ changes, ...operation }) => changes.length > 1000 ? operation : { ...operation, changes }) } : {}),
      body: record.body,
      revision: record.revision,
      ...this.whereabouts(file, record.data.kind),
    };
  }
  boardSummary(record, file) {
    const { nodes, edges, operations, native, body, templates, ...value } = this.public(record, file);
    return { ...value, summary: true, nodeCount: nodes.length, strokeCount: nodes.filter(n => n.type === "draw").length };
  }
  // The JSON Canvas document of a board in its file. A host for another app, such as Obsidian, writes it in its own way.
  canvasText(document) { return JSON.stringify(this.placed(document), null, 2) + "\n"; }
  async write(file, data, markdown, existing) {
    if (this.readOnly) throw readOnly(this.readOnly);
    let arrived;
    ({ file, data, arrived } = await this.named(file, data, existing));
    markdown = this.relinked(markdown, this.address(file)); // a link of a document to itself
    await this.safe(file);
    await fs.mkdir(path.dirname(file), { recursive: true });
    // The card number register in its usual form is written without the YAML library (F0.22-51).
    const ledger = path.basename(file) === "identity.md" && (!existing || existing.ledger) ? ledgerFrontmatter(data) : null;
    const doc = ledger || file.endsWith(".canvas") ? null : existing?.doc?.clone() ?? new YAML.Document();
    if (doc) for (const [key, value] of Object.entries(data)) {
      // An undefined value removes the key (a document property taken away). Without a document
      // of its own (a register read in its usual form) every key is written.
      if (value === undefined) doc.delete(key);
      else if (
        !existing?.doc ||
        JSON.stringify(existing.data[key]) !== JSON.stringify(value)
      )
        doc.set(key, value);
    }
    if (doc && existing && "saved_as" in data) { if (data.saved_as === undefined) doc.delete("saved_as"); else doc.set("saved_as", data.saved_as); } // the template can be an older version
    const canvasDocument = file.endsWith(".canvas") ? encodeCanvas(data) : null;
    // This file can be the new name of a board whose old file is still there. So it keeps the ID of the board for some
    // minutes, with a mark that tells a start which file is the copy.
    const copy = canvasDocument && existing && this.copies().find((one) => one.file === file && !one.rested);
    if (canvasDocument) Object.assign(canvasDocument.pencils, copy ? { id: copy.said, copy: true } : { copy: undefined });
    const text = canvasDocument
      ? this.canvasText({
          ...canvasDocument,
          pencils: { ...canvasDocument.pencils, body: markdown },
        })
      : existing?.plain
        ? markdown
        : `---\n${ledger ?? doc.toString({ lineWidth: 0 })}---\n${markdown}`;
    let written;
    const temporary = this.temporary(file);
    try {
      const handle = await fs.open(temporary, "wx");
      try {
        await handle.writeFile(text);
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (existing) {
        const latest = await this.read(file);
        if (latest.revision !== existing.revision)
          throw new Problem(
            409,
            "This file changed in another window or in Obsidian. Refresh before you save again.",
          );
        await this.recordHistory(file, latest);
      } else {
        try {
          await fs.access(file);
          throw new Problem(409, "The file already exists.");
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
      await this.journal.stage(file,text,temporary);
      const last=existing&&await this.read(file).catch((error)=>{this.journal.missed(file);throw error;});
      if(last)this.still(file,last.revision,existing.revision);
      this.recentWrites.set(file,{hash:hash(text)});if(this.recentWrites.size>2000)this.recentWrites.delete(this.recentWrites.keys().next().value);
      if(existing)await this.replace(temporary,file,last.raw);
      else {await this.saving?.touch();await fs.link(temporary,file);await fs.rm(temporary,{force:true});arrived?.();}
      const directory=await fs.open(path.dirname(file),"r");
      try{await directory.sync();}finally{await directory.close();}
      this.cache.delete(file);
      written = parse(text, file, this);
      if (canvasDocument && !copy && this.copied(this.address(file))) { this.stale = true; this.dirty.add(file); } // the file of a copy has its own ID now
      this.auditRecord(existing, written);
      this.changed(file, this.public(written, file));
    } catch (error) {
      if (!existing) this.stale = true; // nobody has the name of a file that is not there
      throw error;
    } finally {
      await this.journal.drop(temporary);
    }
    return this.public(written, file);
  }
  checkRevision(record, expected) {
    if (!expected)
      throw new Problem(
        428,
        "The file revision is necessary. Refresh and try again.",
      );
    if (record.revision !== expected)
      throw new Problem(
        409,
        "This file changed in another window or in Obsidian. Your changes are not saved. Refresh before you save again.",
      );
  }
  async getOrganisation(id) {
    await this.init();
    const file = `${this.spot("Organisations", id, true)}.md`,
      record = await this.read(file);
    if (record.data.id !== id || record.data.kind !== "organisation")
      throw new Problem(422, "Organisation ID and kind must match its file.");
    title(record.data.title);
    color(record.data.color);
    const members = directory(record.data.people, record.data.teams);
    return { ...this.public(record, file), ...members, ...(record.data.data_sources && { data_sources: outsideSources(record.data).map(publicSource) }) };
  }
  async listOrganisations() {
    await this.init();
    await this.relocate();
    const organisations = [],
      warnings = this.found.warnings.filter((text) => text.startsWith("Organisations"));
    for (const id of this.found.organisations) {
      try {
        organisations.push(await this.getOrganisation(id));
      } catch (error) {
        warnings.push(`${this.placeOf(`Organisations/${id}.md`)}: ${error.message}`);
      }
    }
    organisations.sort((a, b) => a.title.localeCompare(b.title));
    return { organisations, warnings };
  }
  async createOrganisation(input) {
    await this.init();
    const id = `o-${randomUUID().slice(0, 8)}`;
    return this.write(
      this.organisationFile(id),
      {
        id,
        kind: "organisation",
        ...directory(input.people, input.teams),
        title: title(input.title),
        color: color(input.color || "#66856f"),
        created: now(),
        updated: now(),
      },
      body(input.body ?? ""),
    );
  }
  async updateOrganisation(id, input) {
    await this.getOrganisation(id);
    const file = this.organisationFile(id),
      current = await this.read(file);
    this.checkRevision(current, input.revision);
    const data = { ...current.data, updated: now() };
    if ("title" in input) data.title = title(input.title);
    if ("color" in input) data.color = color(input.color);
    if ("people" in input || "teams" in input) {
      Object.assign(data, directory(input.people ?? data.people, input.teams ?? data.teams));
      // Projects saved before they had people (F0.21-72) keep their teams' members from before this change.
      const before = directory(current.data.people, current.data.teams);
      for (const project of (await this.list(id)).projects.filter((p) => !Array.isArray(p.people))) {
        const file = this.file(project.id, "project"), record = await this.read(file);
        await this.write(file, { ...record.data, people: membersForProject(record.data, before).map((p) => p.id), teams: [] }, record.body, record);
      }
    }
    return withoutPlans(await this.write(
      file,
      data,
      "body" in input ? body(input.body) : current.body,
      current,
    ));
  }
  async list(organisation = null) {
    await this.init();
    if (organisation !== null) await this.getOrganisation(organisation);
    const { organisations, warnings: organisationWarnings } =
      await this.listOrganisations();
    const organisationIds = new Set(organisations.map((o) => o.id));
    const projects = [],
      warnings = [...organisationWarnings, ...this.found.warnings.filter((text) => !text.startsWith("Organisations"))];
    for (const id of this.found.projects) {
      try {
        const file = this.file(id, "project");
        const record = await this.read(file);
        if (!organisationIds.has(record.data.organisation))
          throw new Problem(
            422,
            "The organisation of this project is not there or is not correct. Set its organisation property to the ID of an organisation that exists.",
          );
        if (organisation === null || record.data.organisation === organisation)
          projects.push(this.public(record, file));
      } catch (error) {
        warnings.push(`${this.placeOf(`Projects/${id}`).slice(9)}: ${error.message}`);
      }
    }
    projects.sort((a, b) => String(a.title).localeCompare(String(b.title)));
    return { projects, warnings };
  }
  async children(project, kind, options = {}) {
    if (kind === "boards" && options.summaries) return this.readChildren(project, kind, options);
    const key = `${project}/${kind}`;
    const cached = this.childrenCache.get(key);
    // Watcher events invalidate external edits; the bounded TTL also covers
    // missed platform events. Revision checks always read/stat the actual file.
    // `shared` hands read-only checks the cached list itself: copying thousands of cards for each
    // check made every new card slower in a big project (F0.22-51). Callers must not change it.
    const copy = (value) => (options.shared ? value : structuredClone(value));
    if (this.watcher && cached && Date.now() - cached.at < 1000)
      return copy(cached.value);
    const active = this.childrenReads.get(key);
    if (active?.version === this.version) return copy(await active.work);
    const entry = { version: this.version, drift: this.drift, work: this.readChildren(project, kind) };
    this.childrenReads.set(key, entry);
    try {
      const value = await entry.work;
      if (kind === "tasks") this.noteRequests(project, value.items, entry.drift === this.drift);
      const config = kind === "tasks" && this.watcher ? schema((await this.read(this.file(project, "project"))).data.schema) : null;
      if (entry.version === this.version && this.watcher) {
        this.childrenCache.set(key, { value, config, at: Date.now() });
        if (this.childrenCache.size > 100) this.childrenCache.delete(this.childrenCache.keys().next().value);
      }
      return copy(value);
    } finally { if (this.childrenReads.get(key) === entry) this.childrenReads.delete(key); }
  }
  // Entries are only added: a list read before a save finishes mustn't drop that save's request.
  // A stale entry (a card deleted since) is checked against the card's file when looked up.
  noteRequests(project, items, complete = false) {
    const entry = this.requests.get(project) ?? { complete: false, cards: new Map() };
    for (const item of items)
      for (const field of ["creation_request", "canvas_source"])
        if (typeof item[field] === "string") entry.cards.set(`${field}:${item[field]}`, item.id);
    entry.complete ||= complete;
    this.requests.set(project, entry);
  }
  // The card a creation request (or board object) already made, as the card list would show it.
  async requestedTask(project, field, value) {
    if (!this.watcher || !this.requests.get(project)?.complete) await this.children(project, "tasks", { shared: true });
    const id = this.requests.get(project)?.cards.get(`${field}:${value}`);
    const card = id ? await this.listedTask(project, id) : null;
    return card?.[field] === value ? card : null;
  }
  // One card read as the card list reads it, or null where the list would leave it out.
  async listedTask(project, id, config = null) {
    if (typeof id !== "string" || !idPattern.test(id)) return null;
    const file = this.file(project, "tasks", id);
    try {
      const record = await this.read(file);
      if (record.data.id !== id || record.data.project !== project) return null;
      config ??= schema((await this.read(this.file(project, "project"))).data.schema);
      this.validateTask(record.data, config);
      return structuredClone(this.shownTask(this.public(record, file), config));
    } catch {
      return null;
    }
  }
  async readChildren(project, kind, options = {}) {
    if (kind === "boards") await this.migrateBoards(project);
    const dir = path.join(this.projectDir(project), kind);
    await this.safe(dir);
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      // Another program can have given the folder of the project a new name. That project is not empty.
      await this.read(path.join(path.dirname(dir), "project.md"));
      return { items: [], warnings: [] };
    }
    const items = [],
      warnings = [];
    const config =
      kind === "tasks"
        ? schema((await this.read(this.file(project, "project"))).data.schema)
        : null;
    const [end] = KINDS[kind], files = entries.filter(entry => entry.isFile() && !entry.name.startsWith(".") && entry.name.endsWith(end));
    const names = () => this.files.get(`${project}/${kind}`), nameIn = (entry) => entry.name.slice(0, -end.length);
    if (files.some((entry) => !OWN.test(nameIn(entry)) && !names()?.all.has(nameIn(entry)))) { this.stale = true; await this.locate(); }
    const { all, twins } = names() || { all: new Map(), twins: new Map() };
    for (const entry of entries) if (entry.isDirectory() && !entry.name.startsWith(".") && (await this.entries(path.relative(this.root, dir), entry.name)).some(({ name }) => name.endsWith(end))) warnings.push(`${kind}/${entry.name}: Pencils does not read a folder in this folder. Move its files up.`);
    // Bounded parallel reads avoid serial stat/realpath round trips for every file.
    for (let start = 0; start < files.length; start += 16) {
      const results = await Promise.all(files.slice(start, start + 16).map(async entry => {
      const name = nameIn(entry), id = all.get(name)?.id ?? name;
      if (twins.has(id)) return {};
      try {
        const file = path.join(dir, entry.name),
          record = await this.read(file);
        if (kind !== "boards" && record.data.id !== id)
          throw Object.assign(new Problem(422, "The ID must match the file name."), { moved: !OWN.test(name) && idPattern.test(record.data.id ?? "") });
        if (record.data.project !== project)
          throw new Problem(422, "The project ID does not match the folder.");
        if (kind === "tasks") this.validateTask(record.data, config);
        if (kind === "boards") this.validateBoard(record.data);
        if (kind === "documents") this.validateDocument(record.data);
        if (kind === "tasks") return { item: this.shownTask(this.public(record, file), config) };
        return { item: kind === "boards" && options.summaries && options.board !== record.data.id ? this.boardSummary(record, file) : this.public(record, file) };
      } catch (error) {
        return { warning: `${kind}/${entry.name}: ${error.message}`, gone: error.status === 404 || error.moved };
      }
      }));
      // Another program gave a file its new name after this read the names or the list of the folder.
      if (!options.again && results.some(({ gone }) => gone)) {
        this.stale = this.doubt = true;
        await this.locate();
        return this.readChildren(project, kind, { ...options, again: true });
      }
      for (const result of results) {
        if (result.item) items.push(result.item);
        else if (result.warning) warnings.push(result.warning);
      }
    }
    for (const text of twins.values()) warnings.push(`${kind}: ${text}`);
    return { items, warnings };
  }
  async snapshot(id, options = {}) {
    if (options.summaries || options.cards) return this.readSnapshot(id, options);
    const requiredVersion = this.version;
    const existing = this.snapshots.get(id);
    if (existing) {
      const value = await existing.work;
      if (value.version >= requiredVersion) return structuredClone(value);
      if (this.snapshots.get(id) === existing) this.snapshots.delete(id);
      return this.snapshot(id);
    }
    const entry = { version: this.version, work: this.readSnapshot(id) };
    this.snapshots.set(id, entry);
    try { return structuredClone(await entry.work); }
    finally { if (this.snapshots.get(id) === entry) this.snapshots.delete(id); }
  }
  // A folder or a file can get another name while this reads. Then the answer has no holes, because it reads again.
  // `whole`: also an answer without an error can have holes.
  async steady(read, whole = false) {
    for (;;) {
      const { renames } = this, same = () => renames === this.renames && renames % 2 === 0; // an odd count: a file gets its name now
      try {
        const value = await read();
        if (!whole || same()) return value;
      } catch (error) { if (same()) throw error; }
      await new Promise((done) => setTimeout(done, 1));
    }
  }
  async readSnapshot(id, options = {}) { return this.steady(() => this.readProject(id, options), true); }
  async readProject(id, options) {
    await this.init();
    await this.relocate();
    await this.ensureTaskIdentities(id);
    const snapshotVersion=this.version;
    const file = this.file(id, "project");
    const project = this.public(await this.read(file), file);
    const organisation = await this.getOrganisation(project.organisation);
    const [tasks, boards, documents] = await Promise.all(["tasks", "boards", "documents"].map((kind) =>
      options.cards && kind !== "tasks" ? { items: [], warnings: [] } : this.children(id, kind, kind === "boards" ? options : {})));
    const warnings = [...tasks.warnings, ...boards.warnings, ...documents.warnings];
    for (const task of tasks.items) {
      const person = (organisation.people || []).find(p => p.id === task.assignee_id);
      if (person) task.assignee = person.name;
    }
    const byId = new Map(tasks.items.map((t) => [t.id, t]));
    for (const task of tasks.items) {
      const seen = new Set([task.id]);
      let parent = task.parent;
      while (parent) {
        if (seen.has(parent)) {
          warnings.push(
            `${task.title} is in a hierarchy cycle. Edit its parent to repair it.`,
          );
          break;
        }
        if (!byId.has(parent)) {
          warnings.push(
            `The parent of ${task.title} is not there. Edit its parent to repair it.`,
          );
          break;
        }
        seen.add(parent);
        parent = byId.get(parent).parent;
      }
    }
    // Keep board references useful after deletion without returning deleted
    // tasks as active project tasks or guessing that an unreadable file is gone.
    const taskAvailability = Object.create(null);
    const missing = [...new Set(boards.items.flatMap((b) => (b.nodes || [])
      .filter((n) => n.type === "task" && !byId.has(n.task)).map((n) => n.task)))];
    if (missing.length) {
      const trash = (await this.trash()).filter((t) => t.kind === "task" && t.project === id);
      for (const taskId of missing) {
        taskAvailability[taskId] = { status: "unavailable" };
        if (!idPattern.test(taskId)) continue;
        let absent = false;
        try { await fs.stat(this.file(id, "tasks", taskId)); }
        catch (error) { absent = error.code === "ENOENT"; }
        const deleted = absent && trash.find((t) => t.id === taskId);
        if (deleted) taskAvailability[taskId] = {
          status: "deleted", title: deleted.title, key: deleted.task_key,
        };
      }
    }
    return {
      version:snapshotVersion,
      project,
      tasks: tasks.items,
      taskAvailability,
      boards: boards.items,
      documents: documents.items,
      warnings,
      progress: progress(tasks.items, schema(project.schema)),
    };
  }
  // `personal` (only from personalSpace) makes the account's documents-only space.
  async createProject(input, { personal } = {}) {
    const organisation = await this.getOrganisation(
      input.organisation ?? DEFAULT_ORGANISATION,
    );
    if (isPersonalOrganisation(organisation.id) !== !!personal)
      throw new Problem(400, "You cannot make a project in a personal space.");
    const id = `p-${randomUUID().slice(0, 8)}`;
    const project = await this.write(
      this.file(id, "project"),
      {
        id,
        kind: "project",
        key: await this.projectKey(input.key, input.title),
        organisation: organisation.id,
        people: projectPeople(input.people, organisation, input.teams),
        teams: [],
        title: title(input.title),
        color: color(input.color || "#587563"),
        created: now(),
        updated: now(),
        default_view: personal ? "documents" : "list",
        schema: schema(input.schema),
        ...(!personal && input.data_sources?.length && { data_sources: sourceList(input.data_sources, id) }),
        views: [],
        templates: [],
        ...(personal ? { personal } : {}),
      },
      body(input.body ?? ""),
    );
    if (!personal) await this.createBoard(id, { title: "Project canvas" });
    return project;
  }
  // The account's personal space (an organisation from personalOrganisation and one
  // documents-only project in it), made on first use.
  async personalSpace(username) {
    const id = personalOrganisation(username), file = this.organisationFile(id);
    if (!(await fs.stat(file).catch(() => null)))
      await this.write(file, { id, kind: "organisation", personal: username, ...directory([], []), title: "Personal", color: "#66856f", created: now(), updated: now() }, "");
    const existing = (await this.list(id)).projects.find((p) => p.personal === username);
    return { project: existing || (await this.createProject({ organisation: id, title: "Personal" }, { personal: username })) };
  }
  async updateProject(id, input) {
    const file = this.file(id, "project"),
      current = await this.read(file);
    this.checkRevision(current, input.revision);
    const data = { ...current.data, updated: now() };
    if ("title" in input) data.title = title(input.title);
    if ("data_sources" in input) {
      if (data.personal) throw new Problem(400, "A personal space has no data sources.");
      data.data_sources = sourceList(input.data_sources, id);
    }
    if ("key" in input) {
      data.key = await this.projectKey(input.key, data.title, id);
      if (data.key !== current.data.key)
        data.previous_keys = [
          ...new Set(
            [...(data.previous_keys || []), current.data.key].filter(Boolean),
          ),
        ];
    }
    if ("color" in input) data.color = color(input.color);
    if ("document_folders" in input) {
      data.document_folders = documentFolders(input.document_folders);
      const { items, warnings } = await this.children(id, "documents");
      if (warnings.length) throw new Problem(409, "Repair the documents that Pencils cannot read before you change folders.");
      for (const document of items) documentFolder(document.folder, data.document_folders);
    }
    if ("board_folders" in input) {
      data.board_folders = documentFolders(input.board_folders, "board");
      const { items, warnings } = await this.children(id, "boards");
      if (warnings.length) throw new Problem(409, "Repair the boards that Pencils cannot read before you change folders.");
      for (const board of items) documentFolder(board.folder, data.board_folders, "board");
    }
    if ("default_view" in input)
      data.default_view = choice(
        input.default_view,
        [
          "overview",
          "documents",
          "list",
          "tree",
          "table",
          "kanban",
          "board",
          "drawing",
          "calendar",
          "timeline",
          "capacity",
        ],
        "view",
      );
    if ("organisation" in input) {
      data.organisation = (await this.getOrganisation(input.organisation)).id;
      if (data.organisation !== current.data.organisation && (current.data.personal || isPersonalOrganisation(data.organisation)))
        throw new Problem(400, "You cannot move a project into or out of a personal space.");
    }
    // People belong to an organisation, so a move starts the list again.
    if ("people" in input || "teams" in input || data.organisation !== current.data.organisation) {
      const organisation = await this.getOrganisation(data.organisation), same = data.organisation === current.data.organisation;
      data.people = projectPeople("people" in input ? input.people : same ? membersForProject(data, organisation).map((p) => p.id) : [], organisation, same ? input.teams : []);
      data.teams = [];
      // A calendar or a query belongs to its organisation too.
      if (!same) data.data_sources = sourceList(sourcesOf(data).filter((one) => !dataSourceID(one.id)), id);
    }
    if (!data.data_sources?.length) data.data_sources = undefined; // takes the property out of the file
    if ("archived" in input) {
      if (typeof input.archived !== "boolean")
        throw new Problem(400, "Archived must be true or false.");
      data.archived = input.archived;
    }
    const again = [];
    if ("schema" in input) {
      data.schema = schema(input.schema);
      const { items, warnings } = await this.children(id, "tasks");
      if (warnings.length)
        throw new Problem(
          409,
          "Repair the cards that Pencils cannot read before you change the workflow.",
        );
      for (const task of items) {
        // A type that gets statuses again: its cards take the old one from the file, or the default one.
        if (!task.status && hasStatus(data.schema, task.type)) {
          const own = this.file(id, "tasks", task.id), record = await this.read(own);
          task.status = data.schema.statuses.includes(record.data.status) ? record.data.status : initialStatus(data.schema);
          if (task.status !== record.data.status) again.push([own, { ...record.data, status: task.status }, record]);
        }
        this.validateTask(task, data.schema);
        const error = hierarchyError(data.schema, task, items.find(t => t.id === task.parent));
        if (error) throw new Problem(400, `${error} Move the cards before you set these rules.`);
      }
    }
    if ("views" in input) data.views = validateViews(input.views);
    if ("templates" in input) {
      if (
        !Array.isArray(input.templates) ||
        input.templates.length > 100 ||
        input.templates.some(
          (t) =>
            typeof t.name !== "string" ||
            !t.name.trim() ||
            t.name.length > 100 ||
            !t.task ||
            JSON.stringify(t).length > 250000,
        )
      )
        throw new Problem(400, "The card templates are not correct.");
      data.templates = input.templates;
    }
    for (const [own, task, record] of again) await this.write(own, task, record.body, record);
    const saved = await this.write(
      file,
      data,
      "body" in input ? body(input.body) : current.body,
      current,
    );
    // The switch of a type gives each of its cards another status, and only the files of some change.
    if (String(data.schema?.types_no_status) !== String(current.data.schema?.types_no_status)) this.announce(null);
    if (data.key !== current.data.key) await this.ensureTaskIdentities(id);
    return saved;
  }
  async demo(input = {}) {
    const project = await this.createProject({
      organisation: input.organisation,
      title: "A little more possibility",
      color: "#66856f",
      body: "A sample project to explore Pencils. Make it yours, or create a fresh project.\n\nEvery card is a real Markdown file. Open the vault in Obsidian to work in your own way.\n",
    });
    const epic = await this.createTask(project.id, {
      title: "Build a calmer workspace",
      type: "epic",
      status: "in-progress",
      priority: "high",
      tags: ["workspace"],
      body: "# A space for good work\n\nBring the big picture and the little details together.\n\n- [x] Keep everything in Markdown\n- [ ] Map the journey\n- [ ] Make room for ideas\n",
    });
    const entries = [
      {
        title: "Collect inspiration & early ideas",
        status: "done",
        type: "task",
        tags: ["discovery"],
        assignee: "Alex",
        parent: epic.id,
      },
      {
        title: "Map the first user journey",
        status: "in-progress",
        type: "story",
        priority: "high",
        tags: ["design"],
        assignee: "George",
        parent: epic.id,
      },
      {
        title: "Sketch the project dashboard",
        status: "todo",
        type: "task",
        priority: "medium",
        tags: ["design"],
        assignee: "Alex",
        parent: epic.id,
      },
      {
        title: "Make the little details accessible",
        status: "review",
        type: "task",
        priority: "medium",
        tags: ["quality"],
      },
      {
        title: "Fix keyboard focus in dialogs",
        status: "backlog",
        type: "bug",
        priority: "low",
        tags: ["quality"],
      },
      {
        title: "Share the first version that works",
        status: "todo",
        type: "milestone",
        priority: "high",
        tags: ["release"],
      },
      {
        title: "A place for the next big idea",
        status: "backlog",
        type: "story",
        tags: ["ideas"],
      },
    ];
    const tasks = [];
    const teamDirectory = await this.getOrganisation(project.organisation);
    for (const input of entries)
      tasks.push(await this.createTask(project.id, {...input, ...((teamDirectory.people || []).length || (teamDirectory.teams || []).length ? {assignee: ""} : {})}));
    const board = (await this.children(project.id, "boards")).items[0];
    await this.updateBoard(project.id, board.id, {
      revision: board.revision,
      nodes: [
        {
          id: "n-heading",
          type: "text",
          x: 80,
          y: 65,
          w: 520,
          h: 70,
          text: "Good things start with a little space.",
        },
        {
          id: "n-note",
          type: "sticky",
          x: 90,
          y: 180,
          w: 220,
          h: 180,
          text: "What if project planning felt a little less like work?",
          color: "#f5e7a2",
        },
        {
          id: "n-task",
          type: "task",
          x: 430,
          y: 200,
          w: 280,
          h: 140,
          task: tasks[1].id,
        },
        {
          id: "n-note2",
          type: "sticky",
          x: 820,
          y: 180,
          w: 220,
          h: 180,
          text: "Keep the big picture close.\nKeep the files yours.",
          color: "#d6e4d3",
        },
      ],
      edges: [
        { id: "e-one", from: "n-note", to: "n-task" },
        { id: "e-two", from: "n-task", to: "n-note2" },
      ],
    });
    return project;
  }
}

Object.assign(Store.prototype, documentsMethods, tasksMethods, boardsMethods);

installRecovery(Store);
installWorkspace(Store);
installCanvas(Store);

installIdentity(Store);
installNames(Store);
