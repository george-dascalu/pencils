import { schema } from "./model.js";
import { canTransition, transitionError } from "../public/workflow-model.js";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { zip, unzip } from "fflate";
import { Problem } from "./problem.js";
import { gone, KINDS } from "./names.js";
import { withoutPlans } from "./data-sources.js";
import { readDocumentTable } from "./document-sheets.js";
import {
  BACKUP_BYTES,
  BACKUP_EXPANDED_BYTES,
  BACKUP_FILES,
} from "../public/backup-limits.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const summary = record => ({ revision: record.revision, updated: record.data.updated, title: record.data.title,
  data: { kind: record.data.kind, version: record.data.version, organisation: record.data.organisation, title: record.data.title } });
// Deleted cards, documents and boards stay in Trash for 30 days (owner request T92); those deleted
// before Trash arrived get their 30 days from then.
export const TRASH_DAYS = 30;
export const HISTORY_DAYS = 90;
// Automatic backups: the newest of each of the last 7 days that have one stays, then the newest of
// each of the 4 weeks (Monday to Sunday) before them. A backup that a person made, or that a
// restore or an upload made, always stays.
export const BACKUP_DAYS = 7;
export const BACKUP_WEEKS = 4;
const weekOf = (created) => {
  const date = new Date(created);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};
export function backupsToPrune(backups, now = Date.now()) {
  const days = new Set(), weeks = new Set(), prune = [], named = new Map();
  for (const backup of backups) named.set(backup.id, (named.get(backup.id) ?? 0) + 1);
  // Only an id that one record names can go: a copied or edited metadata file must not send away
  // today's backup or a person's. A date in the future (a wrong clock) uses no day and no week.
  const automatic = backups
    .filter((backup) => named.get(backup.id) === 1 && /^automatic/.test(backup.reason) && /^[\w-]+$/.test(backup.id) && Date.parse(backup.created) <= now + DAY)
    .sort((a, b) => b.created.localeCompare(a.created));
  for (const backup of automatic) {
    const day = new Date(backup.created).toISOString().slice(0, 10), week = weekOf(backup.created);
    if (days.has(day) || weeks.has(week)) prune.push(backup.id);
    else if (days.size < BACKUP_DAYS) days.add(day);
    else if (weeks.size < BACKUP_WEEKS) weeks.add(week);
    else prune.push(backup.id);
  }
  return prune;
}
const TRASH_KINDS = ["task", "document", "board"],
  HOUR = 3_600_000,
  DAY = 86_400_000,
  TRASH_ARRIVED = Date.UTC(2026, 10, 1),
  expires = (item) => Math.max(item.deleted, TRASH_ARRIVED) + TRASH_DAYS * DAY;
const pack = (files) =>
  new Promise((resolve, reject) =>
    zip(files, { level: 6 }, (error, data) =>
      error ? reject(error) : resolve(data),
    ),
  );
const unpack = (data) =>
  new Promise((resolve, reject) => {
    let size = 0,
      count = 0;
    unzip(
      data,
      {
        filter: (file) => {
          size += file.originalSize;
          count++;
          if (size > BACKUP_EXPANDED_BYTES || count > BACKUP_FILES)
            return false;
          return true;
        },
      },
      (error, files) =>
        error
          ? reject(new Problem(400, "The ZIP archive is not valid."))
          : size > BACKUP_EXPANDED_BYTES || count > BACKUP_FILES
            ? reject(
                new Problem(
                  413,
                  "The backup is more than the restore limit of 200 MB or 30,000 files.",
                ),
              )
            : resolve(files),
    );
  });
export async function collect(
  root,
  prefix = "",
  result = {},
  budget = {
    bytes: Object.values(result).reduce((sum, value) => sum + value.length, 0),
    count: Object.keys(result).length,
  },
) {
  for (const entry of await fs.readdir(path.join(root, prefix), {
    withFileTypes: true,
  })) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const relative = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) await collect(root, relative, result, budget);
    else if (entry.isFile() && !entry.name.endsWith(".tmp")) {
      const file = path.join(root, relative),
        stat = await fs.stat(file);
      if (
        ++budget.count > BACKUP_FILES ||
        budget.bytes + stat.size > BACKUP_EXPANDED_BYTES
      )
        throw new Problem(
          413,
          "The project backup is more than 200 MB or 30,000 files. Use a complete installation backup. See the recovery guide in README.",
        );
      const data = new Uint8Array(await fs.readFile(file));
      budget.bytes += data.length;
      if (budget.bytes > BACKUP_EXPANDED_BYTES)
        throw new Problem(
          413,
          "The project files became larger than the backup limit while Pencils collected them. Pause external changes and try again.",
        );
      result[relative] = data;
    }
  }
  return result;
}
// A board file holds its undo log: its last 200 operations, up to 16 MB. A version is the board,
// not its log, so its copy leaves the log out (F0.23-69): 19 copies of one log were 336 MB.
function withoutUndoLog(record) {
  if (!record.canvas || !record.data.operations?.length) return record.raw;
  const source = JSON.parse(record.raw);
  delete source.pencils.operations;
  return JSON.stringify(source, null, 2) + "\n";
}
// The name in Trash has the ID, so that it is the only one, and the name that the file had: a person can have given it.
export function trashName(id, file) {
  const end = path.extname(file) in { ".md": 1, ".canvas": 1 } ? path.extname(file) : "", name = path.basename(file, end), whole = `${Date.now()}-${id} ${name}${end}`;
  return name === id || Buffer.byteLength(whole) > 255 ? `${Date.now()}-${id}${end}` : whole;
}
export function installRecovery(Store) {
  Object.assign(Store.prototype, {
    // The path of a file in a backup: its names are not those of the vault now.
    vaultPath(relative) {
      if (
        typeof relative !== "string" ||
        relative.includes("\\") ||
        relative.includes("\0") ||
        relative.split("/").some((p) => p === ".." || p.startsWith(".")) ||
        !/^(Projects|Organisations)\//.test(relative) ||
        !path.resolve(this.root, relative).startsWith(this.root + path.sep)
      )
        throw new Problem(400, "The vault path is not correct.");
    },
    resolveFile(relative) {
      this.vaultPath(relative);
      const address = this.address(relative);
      if (address !== relative) throw gone(); // a page has addresses. Another answer would tell that a hidden project has this name
      const [, project, kind = "boards", id, board] = /^Projects\/([\w-]+)\/(?:(tasks|documents)\/([\w-]+)\.md|boards\/([\w-]+)\.canvas)$/.exec(address) || [];
      const file = project ? this.file(project, kind, id ?? board) : path.resolve(this.root, this.placeOf(address));
      if (!file.startsWith(this.root + path.sep))
        throw new Problem(400, "The vault path is not correct.");
      return file;
    },
    // The versions of a file stay together while it gets other names. `relative` is its address, or its path.
    historyFolder(relative) {
      this.resolveFile(relative);
      return path.join(this.kept, ".history", digest(this.address(relative)));
    },
    async recordHistory(file, record) {
      const relative = this.address(file);
      const folder = path.join(this.kept, ".history", digest(relative));
      await this.safe(folder);
      await fs.mkdir(folder, { recursive: true });
      const target = path.join(folder, `${record.revision}.md`);
      try {
        await fs.writeFile(target, withoutUndoLog(record), { flag: "wx" });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        // Replaced again now: pruneHistory dates a version by its file's time.
        const now = new Date();
        await fs.utimes(target, now, now);
      }
      await fs.writeFile(
        path.join(folder, "file.json"),
        JSON.stringify({ file: relative }),
      );
      await fs.writeFile(path.join(folder, `${record.revision}.json`), JSON.stringify(summary(record)));
    },
    async historyVersion(relative, revision) {
      if (!/^[a-f0-9]{64}$/.test(revision)) throw new Problem(400, "The version is not correct.");
      const record = await this.read(path.join(this.historyFolder(relative), `${revision}.md`));
      return { ...summary(record), revision, body: record.body, data: withoutPlans(record.data) };
    },
    async historyPage(relative, { limit = 20, cursor = "" } = {}) {
      limit = Math.max(1, Math.min(50, Number(limit) || 20));
      const folder = this.historyFolder(relative);
      await this.safe(folder);
      const names = await fs.readdir(folder).catch(error => { if (error.code === "ENOENT") return []; throw error; });
      const rows = [];
      for (const name of names.filter(name => /^[a-f0-9]{64}\.md$/.test(name))) {
        const metadata = path.join(folder, name.replace(/\.md$/, ".json"));
        await this.safe(metadata);
        let row;
        try { row = JSON.parse(await fs.readFile(metadata, "utf8")); }
        catch (error) {
          if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
          row = summary(await this.read(path.join(folder, name)));
          // Rebuildable summaries also cover versions saved before pagination existed.
          if (!this.readOnly) await fs.writeFile(metadata, JSON.stringify(row));
        }
        rows.push({ ...row, revision: name.slice(0, -3) });
      }
      rows.sort((a, b) => String(b.updated).localeCompare(String(a.updated)) || b.revision.localeCompare(a.revision));
      const start = cursor ? rows.findIndex(row => row.revision === cursor) + 1 : 0;
      if (cursor && !start) throw new Problem(400, "This history page changed. Open the version history again.");
      const versions = rows.slice(start, start + limit).map((row, i) => ({ ...row, previous: rows[start + i + 1]?.revision || null }));
      return { versions, next: start + limit < rows.length ? versions.at(-1).revision : null };
    },
    async history(relative) {
      const folder = this.historyFolder(relative);
      await this.safe(folder);
      let entries;
      try {
        entries = await fs.readdir(folder);
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
      const versions = await Promise.all(
        entries
          .filter((v) => /^[a-f0-9]{64}\.md$/.test(v))
          .map(async (name) => {
            const file = path.join(folder, name),
              record = await this.read(file);
            return {
              // The file's name: a board's copy has no undo log, so its own hash differs.
              revision: name.slice(0, -3),
              updated: record.data.updated,
              title: record.data.title,
              body: record.body,
              data: record.data,
            };
          }),
      );
      return versions.sort((a, b) =>
        String(b.updated).localeCompare(String(a.updated)),
      );
    },
    async restoreVersion(relative, version, revision) {
      const file = this.resolveFile(relative),
        current = await this.read(file);
      this.checkRevision(current, revision);
      if (!/^[a-f0-9]{64}$/.test(version))
        throw new Problem(400, "The version is not correct.");
      const old = await this.read(
        path.join(this.historyFolder(relative), `${version}.md`),
      );
      if (
        (!old.plain && old.data.id !== current.data.id) ||
        old.data.kind !== current.data.kind
      )
        throw new Problem(400, "The version belongs to another record.");
      if (current.data.kind === "document") {
        // A restore is a new save; version numbers must never go backwards.
        // Keep the document's current folder so reorganising it isn't undone.
        return this.updateDocument(current.data.project, current.data.id, {
          revision, title: old.data.title, body: old.body,
          ...(old.data.document_type === 'table' ? { table: await readDocumentTable(this, old.data) } : {}),
        });
      }
      if (current.data.kind === "task") {
        const config = schema(
          (await this.read(this.file(current.data.project, "project"))).data
            .schema,
        );
        this.validateTask(old.data, config);
        await this.validateParent(
          current.data.project,
          old.data.id,
          old.data.parent,
        );
        await this.validateHierarchy(current.data.project, old.data, config);
        const [now, then] = [current, old].map(({ data }) => this.shownTask(data, config).status);
        if (now && then && !canTransition(config, now, then))
          throw new Problem(400, transitionError(config, now, then));
      }
      // Use the old document as the template so removed properties are restored exactly.
      // The card number register has no updated time: one would keep it out of its quick-to-read
      // form for good. A card keeps the number and key it has now, which an older version's could
      // name another card by (F0.22-51).
      const list = (value) => (Array.isArray(value) ? value : []);
      const kept = current.data.kind === "task" ? { number: current.data.number, key: current.data.key, aliases: [...new Set([...list(current.data.aliases), ...list(old.data.aliases)])].slice(0, 20) } : {};
      // Saving compares with the current card, so values it already has are set on the old text here.
      const doc = old.doc?.clone();
      // A data source reads with the token of one person or the notes that an administrator chose, so an older one never comes back.
      // Those of a project stay too, or a person takes one out that they cannot see.
      if (["organisation", "project"].includes(current.data.kind)) kept.data_sources = current.data.data_sources;
      for (const [key, value] of Object.entries(kept)) if (value === undefined) doc?.delete(key); else doc?.set(key, value);
      return withoutPlans(await this.write(
        file,
        { ...old.data, ...kept, ...(current.data.kind === "task-identities" ? {} : { updated: new Date().toISOString() }) },
        old.body,
        { ...current, doc: doc ?? old.doc, plain: old.plain },
      ));
    },
    // Does not wait for `init()`: the start itself makes the day's backup when it numbers cards, and
    // would wait for its own end (F0.24-11).
    async createBackup(reason = "manual") {
      const folder = path.join(this.kept, ".backups");
      await this.safe(folder);
      await fs.mkdir(folder, { recursive: true });
      let files;
      try {
        files = await collect(this.root, "Projects");
        await collect(this.root, "Organisations", files);
      } catch (error) {
        if (error.status !== 413) throw error;
        return this.createDirectoryBackup(reason);
      }
      const totalBytes = Object.values(files).reduce(
        (sum, bytes) => sum + bytes.length,
        0,
      );
      if (
        totalBytes > BACKUP_EXPANDED_BYTES ||
        Object.keys(files).length > BACKUP_FILES
      )
        throw new Problem(
          413,
          "The project backup is more than 200 MB or 30,000 files. Use a complete installation backup. See the recovery guide.",
        );
      const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
      const bytes = await pack(files);
      if (bytes.length > BACKUP_BYTES)
        throw new Problem(
          413,
          "The backup is more than the archive limit of 220 MB.",
        );
      await fs.writeFile(path.join(folder, `${id}.zip`), bytes, { flag: "wx" });
      await fs.writeFile(
        path.join(folder, `${id}.json`),
        JSON.stringify({
          id,
          created: new Date().toISOString(),
          reason,
          files: Object.keys(files).length,
          size: bytes.length,
        }),
      );
      this.lastBackupDay = new Date().toISOString().slice(0, 10);
      return { id, size: bytes.length, files: Object.keys(files).length };
    },
    async createDirectoryBackup(reason) {
      const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
      const folder = path.join(this.kept, ".backups"), target = path.join(folder, `${id}.files`);
      const metadata = { id, created: new Date().toISOString(), reason, format: "directory", files: 0, size: 0 };
      try {
        for (const name of ["Projects", "Organisations"]) await fs.cp(path.join(this.root, name), path.join(target, name), {
          recursive: true, mode: fs.constants.COPYFILE_FICLONE,
          filter: async file => {
            const stat = await fs.lstat(file);
            if (path.basename(file).startsWith(".") || file.endsWith(".tmp") || stat.isSymbolicLink()) return false;
            if (stat.isFile()) { metadata.files++; metadata.size += stat.size; }
            return true;
          },
        });
        await fs.writeFile(path.join(folder, `${id}.json`), JSON.stringify(metadata), { flag: "wx" });
      } catch (error) { await fs.rm(target, { recursive: true, force: true }); throw error; }
      this.lastBackupDay = new Date().toISOString().slice(0, 10);
      return metadata;
    },
    async backupDirectory(id) {
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{10,100}$/.test(id)) throw new Problem(400, "The backup is not correct.");
      const dir = path.join(this.kept, ".backups", `${id}.files`);
      await this.safe(dir);
      return (await fs.stat(dir).catch(error => { if (error.code !== "ENOENT") throw error; }))?.isDirectory() ? dir : null;
    },
    async importBackup(input) {
      if (
        typeof input.data !== "string" ||
        input.data.length > 14_000_000 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)
      )
        throw new Problem(400, "Upload a backup ZIP up to 10 MB.");
      const bytes = Buffer.from(input.data, "base64");
      if (bytes.length > 10_000_000)
        throw new Problem(413, "Upload a backup ZIP up to 10 MB.");
      return this.importBackupBytes(bytes);
    },
    async importBackupBytes(bytes) {
      if (bytes.length > BACKUP_BYTES)
        throw new Problem(413, "Upload a backup ZIP up to 220 MB.");
      const files = await unpack(bytes);
      for (const name of Object.keys(files)) this.vaultPath(name);
      if (
        !Object.keys(files).some((name) =>
          /^Organisations\/[^/]+\.md$/.test(name),
        )
      )
        throw new Problem(400, "This is not a Pencils vault backup.");
      const folder = path.join(this.kept, ".backups");
      await this.safe(folder);
      await fs.mkdir(folder, { recursive: true });
      const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
      const metadata = {
        id,
        created: new Date().toISOString(),
        reason: "uploaded backup",
        files: Object.keys(files).length,
        size: bytes.length,
      };
      await fs.writeFile(path.join(folder, `${id}.zip`), bytes, { flag: "wx" });
      await fs.writeFile(
        path.join(folder, `${id}.json`),
        JSON.stringify(metadata),
      );
      return metadata;
    },
    async verifyBackup(id) {
      const dir = await this.backupDirectory(id);
      if (dir) {
        let files = 0, bytes = 0, organisations = 0;
        for (const entry of await fs.readdir(dir, { recursive: true, withFileTypes: true })) {
          const file = path.join(entry.parentPath, entry.name);
          await this.safe(file);
          const relative = path.relative(dir, file).split(path.sep).join("/");
          if (entry.isFile()) {
            this.vaultPath(relative); files++; bytes += (await fs.stat(file)).size;
            if (/^Organisations\/[^/]+\.md$/.test(relative)) organisations++;
          }
        }
        if (!organisations) throw new Problem(400, "The backup has no organisations.");
        return { ok: true, files, bytes };
      }
      const entries = await unpack(await this.backupBytes(id));
      for (const name of Object.keys(entries)) this.vaultPath(name);
      if (
        !Object.keys(entries).some((name) =>
          /^Organisations\/[^/]+\.md$/.test(name),
        )
      )
        throw new Problem(400, "The backup has no organisations.");
      return {
        ok: true,
        files: Object.keys(entries).length,
        bytes: Object.values(entries).reduce(
          (sum, data) => sum + data.length,
          0,
        ),
      };
    },
    async autoBackup() {
      const today = new Date().toISOString().slice(0, 10);
      if (this.lastBackupDay === today) return;
      const backups = await this.backups();
      if (backups.some((b) => b.created.startsWith(today))) {
        this.lastBackupDay = today;
        return;
      }
      await this.createBackup("automatic before first edit of the day");
      this.pruneDue = true;
    },
    // Old backups go after the write that made the day's backup has worked and is committed
    // (`mutate` in `store.js`), never before it: that write can be the restore of one of them.
    // The edit must not fail because an old archive stays.
    async pruneAfterWrite() {
      if (!this.pruneDue) return;
      this.pruneDue = false;
      await this.pruneBackups().catch((error) => console.error(`Backups: old backups stay: ${error.message}`));
    },
    async pruneBackups() {
      const folder = path.join(this.kept, ".backups");
      await this.safe(folder);
      for (const id of backupsToPrune(await this.backups())) {
        try {
          // An archive goes only if the metadata file of its own name still says that it is automatic.
          const own = await fs.readFile(path.join(folder, `${id}.json`), "utf8").then(JSON.parse).catch(() => null);
          if (own?.id !== id || !/^automatic/.test(own.reason)) continue;
          // The metadata goes last: a removal that stops half-way is listed, and removed, the next day.
          await fs.rm(path.join(folder, `${id}.zip`), { force: true });
          await fs.rm(path.join(folder, `${id}.files`), { recursive: true, force: true });
          await fs.rm(path.join(folder, `${id}.json`), { force: true });
        } catch (error) {
          console.error(`Backups: ${id} stays: ${error.message}`);
        }
      }
    },
    async backups() {
      const folder = path.join(this.kept, ".backups");
      await this.safe(folder);
      let entries;
      try {
        entries = await fs.readdir(folder);
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
      const result = [];
      for (const entry of entries.filter((e) => e.endsWith(".json"))) {
        try {
          result.push(
            JSON.parse(await fs.readFile(path.join(folder, entry), "utf8")),
          );
        } catch {
          /* A partial backup is not restorable. */
        }
      }
      return result.sort((a, b) => b.created.localeCompare(a.created));
    },
    async backupBytes(id) {
      if (await this.backupDirectory(id)) throw new Problem(413, "The server keeps this large backup as files. Copy its .backups folder to keep a backup on another device.");
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{10,100}$/.test(id))
        throw new Problem(400, "The backup is not correct.");
      const file = path.join(this.kept, ".backups", `${id}.zip`);
      await this.safe(file);
      try {
        return await fs.readFile(file);
      } catch (error) {
        if (error.code === "ENOENT")
          throw new Problem(404, "Pencils cannot find the backup.");
        throw error;
      }
    },
    async restoreBackup(id) {
      // Outside a transaction, or beside another write's, the restore runs in one of its own.
      if (!this.journal.active || this.journal.foreign(this.journal.active)) return this.mutate(() => this.restoreBackup(id));
      // No backup goes after a write that is a restore: the person may need another one.
      this.pruneDue = false;
      const directory = await this.backupDirectory(id);
      if (directory) await this.verifyBackup(id);
      const entries = directory ? null : await unpack(await this.backupBytes(id));
      if (
        entries && !Object.keys(entries).some((name) =>
          /^Organisations\/[^/]+\.md$/.test(name),
        )
      )
        throw new Problem(400, "The backup has no organisations.");
      for (const name of Object.keys(entries || {})) this.vaultPath(name);
      const backup = await this.createBackup("before restore");
      const staging = path.join(this.journal.root, this.journal.active.id, "restore"),
        old = path.join(staging, "old");
      await fs.mkdir(old, { recursive: true });
      if (directory) await fs.cp(directory, path.join(staging, "new"), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
      for (const [name, bytes] of Object.entries(entries || {})) {
        if (name.endsWith("/")) continue;
        const file = path.join(staging, "new", name);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, bytes);
      }
      for (const name of ["Projects", "Organisations"]) {
          await this.safe(path.join(this.root, name));
          await fs.mkdir(path.join(staging, "new", name), { recursive: true });
          await this.journal.move(path.join(this.root, name), path.join(old, name));
          await this.journal.move(
            path.join(staging, "new", name),
            path.join(this.root, name),
          );
      }
      this.cache.clear();
      this.rewatch(); // the watcher followed the folders it watched into the staging area
      this.changed();
      await this.locate();
      return { ok: true, backup: backup.id };
    },
    async trash() {
      const dir = path.join(this.root, ".trash");
      await this.safe(dir);
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
      const result = [];
      for (const entry of entries) {
        try {
          if (entry.isFile() && /\.(md|canvas)$/.test(entry.name)) {
            const record = await this.read(path.join(dir, entry.name));
            result.push({
              key: entry.name,
              title: record.data.title,
              task_key:
                record.data.kind === "task" ? record.data.key : undefined,
              kind: record.data.kind,
              project: record.data.project,
              organisation: record.data.organisation,
              id: record.data.id,
              deleted: Number(entry.name.split("-")[0]),
            });
          } else if (entry.isDirectory()) {
            const file = path.join(dir, entry.name, "project.md"),
              record = await this.read(file);
            result.push({
              key: entry.name,
              title: record.data.title,
              kind: "project",
              id: record.data.id,
              organisation: record.data.organisation,
              deleted: Number(entry.name.split("-")[0]),
            });
          }
        } catch {
          /* Keep damaged trash untouched. */
        }
      }
      return result.sort((a, b) => b.deleted - a.deleted);
    },
    // A project's deleted cards, documents and boards, newest first, with when each goes for good.
    async projectTrash(project, now = Date.now()) {
      return (await this.trash())
        .filter((t) => t.project === project && TRASH_KINDS.includes(t.kind) && expires(t) > now)
        .map((t) => ({ ...t, expires: expires(t) }));
    },
    async restoreProjectTrash(project, key) {
      const item = (await this.projectTrash(project)).find((t) => t.key === key);
      if (!item) throw new Problem(404, "This item is not in Trash now.");
      await this.restoreTrash(key);
      return item;
    },
    // Deletes for good the cards, documents and boards deleted more than 30 days ago.
    // Queued with the writes, so a restore can't race it, without a backup or journal entry.
    purgeTrash(now = Date.now()) {
      if (this.readOnly) return Promise.resolve(0);
      const run = this.queue.then(async () => {
        let count = 0;
        for (const item of await this.trash())
          if (TRASH_KINDS.includes(item.kind) && expires(item) <= now) {
            await fs.rm(path.join(this.root, ".trash", item.key), { force: true });
            count++;
          }
        return count;
      });
      this.queue = run.catch(() => {});
      return run;
    },
    // Keeps every earlier version from the last day, then the newest of each hour for a week and of
    // each day up to 90 days (F0.22-38). A version's time is when it was replaced (its file's mtime),
    // so a copied vault keeps more, not less. Only versions over a day old go, so this needn't wait
    // for the write queue.
    async pruneHistory(now = Date.now()) {
      const root = path.join(this.kept, ".history");
      let removed = 0;
      const entries = await fs.readdir(root, { withFileTypes: true }).catch((error) => { if (error.code === "ENOENT") return []; throw error; });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const folder = path.join(root, entry.name);
        // One unreadable folder is logged and skipped, so it can't hold up the rest every hour.
        try {
          await this.safe(folder);
          const names = (await fs.readdir(folder)).filter((name) => /^[a-f0-9]{64}\.md$/.test(name));
          const versions = await Promise.all(names.map(async (name) => ({ name, time: (await fs.stat(path.join(folder, name))).mtimeMs })));
          const kept = new Set();
          for (const { name, time } of versions.sort((a, b) => b.time - a.time)) {
            const age = now - time,
              slot = age < DAY ? name : age < 7 * DAY ? `h${Math.floor(time / HOUR)}` : age < HISTORY_DAYS * DAY ? `d${Math.floor(time / DAY)}` : null;
            if (slot && !kept.has(slot)) { kept.add(slot); continue; }
            await fs.rm(path.join(folder, name), { force: true });
            await fs.rm(path.join(folder, name.replace(/\.md$/, ".json")), { force: true });
            removed++;
          }
          // rmdir leaves the folder if a save added a version meanwhile.
          if (names.length && !kept.size) {
            await fs.rm(path.join(folder, "file.json"), { force: true });
            await fs.rmdir(folder).catch(() => {});
          }
        } catch (error) {
          console.error(`History: ${entry.name}: ${error.message}`);
        }
      }
      return removed;
    },
    async removeRecord(project, kind, id, revision) {
      const file = this.file(project, kind, id),
        current = await this.read(file);
      this.checkRevision(current, revision);
      const folder = path.join(this.root, ".trash");
      await this.safe(folder);
      await fs.mkdir(folder, { recursive: true });
      if (kind === "boards") await this.ownIDs(this.address(file));
      await this.journal.move(kind === "project" ? this.projectDir(project) : file, path.join(folder, trashName(kind === "project" ? project : id, kind === "project" ? path.dirname(file) : file)));
      this.auditRecord(current, null, "deleted");
      this.changed();
      if (kind === "project") await this.locate();
      return { ok: true };
    },
    async restoreTask(project, id) {
      // Resolve only within the authorised project; never accept a global trash key.
      await this.read(this.file(project, "project"));
      this.file(project, "tasks", id);
      const item = (await this.trash()).find(
        (entry) =>
          entry.kind === "task" && entry.project === project && entry.id === id,
      );
      if (!item) throw new Problem(404, "This card is not in the trash now.");
      return this.restoreTrash(item.key);
    },
    async restoreTrash(key) {
      const item = (await this.trash()).find((t) => t.key === key);
      if (!item) throw new Problem(404, "Pencils cannot find this item in Trash.");
      const source = path.join(this.root, ".trash", key), whole = item.kind === "project", note = whole ? path.join(source, "project.md") : source;
      const kind = { task: "tasks", document: "documents", board: "boards" }[item.kind], [, name] = key.slice(0, whole ? undefined : -path.extname(key).length).split(`-${item.id} `);
      if (whole) await this.getOrganisation(item.organisation); else await this.read(this.file(item.project, "project"));
      let target = whole ? this.projectDir(item.id) : this.file(item.project, kind, item.id);
      // It gets its name back, or this name with a number. An old file has its ID as the name again.
      // Only the home device gives names to files, but a folder that has the ID as its name would keep it.
      if (name && (whole || this.givesNames) && !(await fs.stat(target).catch(() => null))) {
        target = await this.freePlace(whole ? `Projects/${item.id}` : `Projects/${item.project}/${kind}/${item.id}${path.extname(key)}`, name);
        const now = path.basename(target, whole ? "" : path.extname(key));
        if (now !== name && (await this.read(note)).data.saved_as === name) await this.resave(note, now);
        // Obsidian opens what is on a board by its path. The journal permits no write after the move, so this is before it.
        if (whole) for (const kind of Object.keys(KINDS)) this.files.set(`${item.id}/${kind}`, await this.fileNames(item.id, kind, undefined, new Set(), false, source));
        if (kind === "boards") await this.repath(source);
        else await this.repathAll(whole ? path.relative(this.root, source) : this.placeOf(`Projects/${item.project}`), undefined, whole ? { project: item.id, old: `${this.prefix}Projects/${name}` } : undefined);
      }
      await this.safe(target);
      try {
        await fs.access(target);
        throw new Problem(409, "A record with this identifier already exists.");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await this.journal.move(source, target);
      if (item.kind !== "project") this.auditRecord(null, await this.read(target), "restored");
      this.changed();
      await this.locate();
      return { ok: true };
    },
  });
}
