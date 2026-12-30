// The boards of the store in a vault: one file that Obsidian's Canvas can open too, small enough for Sync.
// Sync cannot merge a board. The last writer wins, and the file of the other device is gone. So each save counts itself
// in the file (`saves`: device -> number of its saves), and this device keeps its own last version and its changes in a
// folder that Sync does not carry. A file that comes from outside with a lower count lost some changes of this device.
import fs from "node:fs/promises";
import path from "node:path";
import { TRASH_DAYS } from "../../server/recovery.js";
import { Problem } from "../../server/problem.js";
import { Store } from "../../server/store.js";
import { hash } from "../../server/values.js";
import { applyBoardDelta, boardDifference, equalValue } from "../../public/board-delta.js";
import { decodeCanvas } from "../../public/canvas-format.js";
import { formatDateTime } from "../../public/format-date.js";

const OURS = /^(?:.*\/)?(?=Projects\/p-[\w-]+\/(?:tasks|documents|boards|attachments)\/)/; // what stands before a path of the store
const BOARD = /\/Projects\/([\w-]+)\/boards\/([^/]+)\.canvas$/;
const SHOWN = 200; // changes that the app can undo
const line = (one) => `\n${JSON.stringify(one)}`; // the line end comes first, so half a line from a stop spoils no other line
const most = (a, b = {}) => { const all = { ...a }; for (const [device, save] of Object.entries(b)) all[device] = Math.max(all[device] || 0, save); return all; };
const later = (a, b) => Object.entries(a).some(([device, save]) => save > (b[device] || 0)); // a has a save that b does not know

// A file of this device that is always whole: a stop leaves the old one, or the new one under its second name.
async function replace(file, text) {
  const next = `${file}.new`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(next, text);
  await fs.rm(file, { force: true });
  await fs.rename(next, file);
}
const kept = (file) => fs.readFile(file, "utf8").catch(() => fs.readFile(`${file}.new`, "utf8")).catch(() => null);

export class BoardStore extends Store {
  device = "device"; // the ID of this device
  person = "This device"; // its name
  undoBytes = 4_000_000; // an app on a phone reads and counts this at each save
  // Obsidian finds a card, a document or a picture by its path from the root of the vault. The store's own paths start at its folder.
  // A board from a server has those, and a board from before a new name of the folder has the old name. All are right here.
  get prefix() { return `${this.root.slice(1)}/`; }
  canvasSource(text) {
    const source = JSON.parse(text);
    for (const node of Array.isArray(source?.nodes) ? source.nodes : []) if (typeof node?.file === "string") node.file = node.file.replace(OURS, "");
    return source;
  }
  // One object on each line and no spaces: a drawing with a line for each number would be five times as large.
  canvasText({ nodes, edges, ...rest }) {
    const list = (all) => `[\n${all.map((one) => JSON.stringify(one)).join(",\n")}\n]`;
    const { operations, ...pencils } = rest.pencils;
    const whole = nodes.map((node) => (OURS.test(node.file) ? { ...node, file: this.prefix + node.file } : node));
    return this.text = `{\n"nodes":${list(whole)},\n"edges":${list(edges)}${Object.entries({ ...rest, pencils }).map(([key, value]) => `,\n${JSON.stringify(key)}:${JSON.stringify(value)}`).join("")}\n}\n`;
  }

  // Two files of this device for each board. The copy is its last version, and the journal saves it together with the board: both or
  // none. The log has the changes for Undo and for the merge. It grows after the save, so the copy also has the last lines of it.
  side(file, folder, end) { const [, project, name] = BOARD.exec(file); return path.join(this.root, ".pencils", folder, `${hash(`${project}/${name}`).slice(0, 24)}.${this.device}${end}`); }
  copy(file) { return this.side(file, "boards", ".board"); }
  journalOf(file) { return this.side(file, "undo", ".jsonl"); }
  async own(file) {
    try {
      const text = await fs.readFile(this.copy(file), "utf8"), end = text.indexOf("\n");
      return { added: JSON.parse(text.slice(0, end)), board: this.canvasSource(text.slice(end)) };
    } catch { return null; }
  }
  // The lines of the log: { save, base, op, folder, gap }. `base` is the save of this device on which the change was made, so a missing line shows.
  logs = new Map(); // file of a board -> its lines, or null
  short = new Set(); // the boards whose log file does not have all lines
  async log(file) {
    if (this.pending?.has(file)) return this.pending.get(file).log;
    if (!this.logs.has(file)) {
      const all = (await kept(this.journalOf(file)))?.split("\n").flatMap((text) => { try { return text ? [JSON.parse(text)] : []; } catch { return []; } });
      const added = (await this.own(file))?.added.filter(({ save }) => !all || save > (all.at(-1)?.save || 0)) || [];
      if (added.length) this.short.add(file);
      this.logs.set(file, added.length ? [...(all || []).filter(({ save }) => save <= added[0].base), ...added] : all ?? null);
    }
    return this.logs.get(file);
  }
  // What this device knows of a board. The index file keeps it, so a start reads no board that did not change.
  // count: its saves. high: the highest counts of all devices that came here. last: those of the file. wrote: the last version
  // that this device wrote. old: the file is an older version that came back, for example because a person restored it.
  known = new Map();
  loading = new Map();
  knows(file) {
    if (!this.loading.has(file)) this.loading.set(file, (async () => {
      const key = await this.stamp(file), before = this.known.get(file);
      let one = before;
      if (one?.key !== key) {
        const saves = (await this.own(file))?.board.pencils.saves || {};
        one = { ...before, key, count: saves[this.device] || 0, high: most(saves, before?.high) };
      }
      this.known.set(file, one);
      return one;
    })());
    return this.loading.get(file);
  }
  stamp(file) { return fs.stat(this.copy(file)).then(({ mtimeMs, size }) => `${mtimeMs}:${size}`, () => ""); }
  async saw(file, saves = {}) {
    if (this.pending?.has(file)) return; // that save can still fail
    const one = await this.knows(file);
    if (one.last && equalValue(one.last, saves)) return;
    Object.assign(one, { old: !later(saves, one.high) && later(one.high, saves), high: most(one.high, saves), last: saves });
  }

  // The boards of a save that is not complete: file -> { log, added, whole, text, saves, revision }.
  pending = null;
  mutate(work, options) {
    const pending = new Map();
    const done = super.mutate(async () => {
      this.pending = pending;
      const result = await work();
      for (const [file, one] of pending) if (one.text) await this.guard(file, one);
      return result;
    }, options).then(async (result) => {
      this.pending = null;
      for (const [file, one] of pending) if (one.text) await this.keep(file, one).catch(console.error); // the board is saved, so this is no error for the person
      return result;
    }, (error) => {
      this.pending = null;
      for (const file of pending.keys()) for (const kept of [this.loading, this.logs]) kept.delete(file);
      throw error;
    });
    this.queue = done.catch(() => {}); // the next save waits for the log too
    return done;
  }
  async guard(file, { added, text }) {
    const copy = this.copy(file), temporary = this.temporary(copy), all = `${JSON.stringify(added)}\n${text}`;
    await fs.mkdir(path.dirname(copy), { recursive: true });
    try {
      await fs.writeFile(temporary, all);
      await this.journal.stage(copy, all, temporary);
      await fs.rename(temporary, copy);
    } finally { await this.journal.drop(temporary); }
  }
  async keep(file, { log, added, whole, saves, revision, said }) {
    const one = await this.knows(file), place = this.journalOf(file), short = this.short.has(file), { size } = await fs.stat(place).catch(() => ({}));
    this.logs.set(file, log);
    this.short.add(file);
    await this.saw(file, saves);
    Object.assign(one, { count: saves[this.device], wrote: { revision, saves }, key: await this.stamp(file) });
    if (said) this.events.emit("board-copy", said);
    if (!whole && !short && size < this.undoBytes * 2) await fs.appendFile(place, added.map(line).join(""));
    else {
      let bytes = 0;
      const all = log.map(line), first = Math.min(all.findLastIndex((text) => (bytes += text.length) > this.undoBytes) + 1, all.length - 1);
      this.logs.set(file, log.slice(first));
      await replace(place, all.slice(first).join(""));
    }
    this.short.delete(file);
  }

  async read(file) {
    const record = await super.read(file);
    if (record.canvas && BOARD.test(file)) {
      const { saves } = record.data, log = await this.log(file), seen = saves?.[this.device] || 0; // a save that another device took out of the file is not done
      await this.saw(file, saves);
      if (log) record.data.operations = log.flatMap(({ save, op }) => (save <= seen && op) || []).slice(-SHOWN);
    }
    return record;
  }
  async write(file, data, markdown, existing) {
    if (!BOARD.test(file)) return super.write(file, data, markdown, existing);
    if (!this.pending) return this.mutate(() => this.write(file, data, markdown, existing));
    const one = await this.knows(file), earlier = this.pending.get(file), old = await this.log(file), base = existing?.data.saves?.[this.device] || 0;
    // Sync brought another version after settle() looked.
    if (existing && base < one.count && this.settling !== file) throw Object.assign(new Problem(409, "Another device changed this board now. Try again."), { again: true });
    const { operations = [], ...board } = data, before = existing?.data.operations || [], op = operations.at(-1), folder = data.folder ?? null;
    const save = Math.max(base, one.count, one.high[this.device] || 0) + 1;
    const saves = { ...most(existing?.data.saves, one.old && !earlier ? one.high : {}), [this.device]: save }; // an older version came back: the later saves are out on purpose
    const added = { save, base, ...(op && op.id !== before.at(-1)?.id && { op }), ...(existing && folder !== (existing.data.folder ?? null) && { folder }) };
    // Obsidian's own Canvas changed the board after the last save here, and it counts nothing. This change is not in the log.
    if (existing && one.wrote && existing.revision !== one.wrote.revision && equalValue(existing.data.saves, one.wrote.saves)) added.gap = true;
    const start = old || before.map((op) => ({ save: 0, base: 0, op })), log = start.filter(({ save }) => save <= base); // a board from a server has its changes in its file
    this.pending.set(file, { ...earlier, log: start }); // a reader must not take this save for a complete one
    const { revision } = await super.write(file, { ...board, saves }, markdown, existing);
    const fresh = earlier?.added || (old ? [] : log); // with no log yet, the changes that a server wrote are new lines too
    this.pending.set(file, { ...earlier, log: [...log, added], added: [...fresh.filter(({ save }) => save <= base), added], whole: earlier?.whole || log.length !== old?.length, text: this.text, saves, revision });
    return this.public(await this.read(file), file);
  }

  async updateBoard(project, id, input, actor) {
    if (!this.canvasFiles?.has(`${project}/${id}`)) await this.migrateBoards(project); // a board can have any file name
    for (let turn = 1; ; turn++) {
      await this.settle(this.file(project, "boards", id));
      try { return await super.updateBoard(project, id, input, actor); } catch (error) { if (!error.again || turn > 1) throw error; }
    }
  }
  // Puts back what another device replaced: into the board, or into a board of its own if both changed the same thing.
  async settle(file) {
    const lost = await this.behind(file);
    if (!lost) return;
    this.settling = file;
    try { await this.putBack(file, lost); } finally { this.settling = null; }
  }
  async behind(file) {
    const one = BOARD.test(file) && !this.readOnly && await this.knows(file), now = one?.count ? await this.read(file).catch(() => null) : null, seen = now?.data.saves?.[this.device] || 0;
    return now && seen < one.count ? { one, now, seen } : null;
  }
  // For each change from outside. It starts a save only if it needs one, so a device that only reads writes nothing.
  async returned(file) { if (await this.behind(file)) await this.mutate(() => this.settle(file)); }
  async putBack(file, { one, now, seen }) {
    const { project, id } = now.data, own = (await this.own(file))?.board, lost = (await this.log(file) || []).filter(({ save }) => save > seen);
    const { board_folders: folders = [] } = (await this.read(this.file(project, "project"))).data, here = (folder) => (folders.some(({ id }) => id === folder) ? folder : null);
    const refused = (error) => { if (!(error.status < 500)) throw error; };
    (this.canvasFiles ||= new Map()).set(`${project}/${id}`, file);
    // Each change since that save is here, and another device really worked on: an older version that came back is the wish of a person.
    if (own && !one.old && lost.at(-1)?.save === one.count && lost.every(({ base, gap }, at) => !gap && base <= (at ? lost[at - 1].save : seen))) {
      const mine = decodeCanvas(own), before = applyBoardDelta(mine, lost.flatMap(({ op }) => op?.changes || []).reverse(), { guard: false, reverse: true }), moved = lost.findLast((line) => "folder" in line);
      const merged = await super.updateBoard(project, id, { revision: now.revision, changes: boardDifference(before, mine), ...(moved && { folder: here(moved.folder) }), summary: `Merged the changes of ${this.person}` }, this.person).catch(refused);
      if (merged?.revision === now.revision) one.count = seen; // the other device has them all
      if (merged) return;
    }
    if (own) {
      const name = `(${this.person.slice(0, 60)}, ${formatDateTime(own.pencils.updated)})`, { title } = own.pencils;
      const made = await this.createBoard(project, { title: `${title.slice(0, 299 - name.length)} ${name}`, folder: here(now.data.folder), canvas: own });
      this.said = { board: now.data.title, copy: made.title, old: one.old };
    }
    const last = await this.read(file);
    await this.write(file, last.data, last.body, last); // counts one more, so this happens once
    if (own) this.pending.get(file).said = this.said;
  }
  // At the start, and when another device is the home device: the boards that this device changed.
  async settleAll() {
    await this.init(); // the repair after a stop can take a file away
    const folder = path.join(this.root, ".pencils", "boards"), left = new Set((await fs.readdir(folder).catch(() => [])).filter((name) => name.includes(`.${this.device}.`)));
    if (!left.size) return;
    const report = (error) => { if (!(error.status < 500)) console.error(error); };
    for (const { id } of (await this.list()).projects) for (const { file, item } of await this.migrateBoards(id)) {
      if (!left.delete(path.basename(this.copy(file))) || !item) continue;
      if ((item.saves?.[this.device] || 0) < (await this.knows(file)).count) await this.returned(file).catch(report);
    }
    for (const name of left) { // of a board that is not here now
      const file = path.join(folder, name), { mtimeMs } = await fs.stat(file);
      if (mtimeMs < Date.now() - TRASH_DAYS * 86_400_000) for (const one of [file, path.join(this.root, ".pencils", "undo", name.replace(".board", ".jsonl"))]) await fs.rm(one, { force: true });
    }
  }

  // A board can be megabytes, and a list needs only its summary. The index file keeps the summaries between two starts.
  summaries = new Map(); // path of a board -> [times and size, its summary]
  async summary(project, file) {
    const { mtimeMs, ctimeMs, size } = await fs.stat(file), key = `${mtimeMs}:${ctimeMs}:${size}`;
    let one = this.summaries.get(file);
    if (one?.[0] !== key) {
      const record = await super.read(file); // without the undo log, which is a file of its own
      this.validateBoard(record.data);
      await this.saw(file, record.data.saves);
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
    if (kind !== "boards") return super.readChildren(project, kind, options);
    const all = await this.migrateBoards(project), good = all.filter(({ item }) => item);
    const items = good.map(async ({ file, item }) => (!options.summaries || item.id === options.board ? this.public(await this.read(file), file) : item));
    return { items: await Promise.all(items), warnings: all.flatMap(({ warning }) => warning || []) };
  }
}
