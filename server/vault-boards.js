// The boards of the store in a vault: one file that Obsidian's Canvas can open too, small enough for Sync.
// Sync cannot merge a board. The last writer wins, and the file of the other device is gone. So each save counts itself
// in the file (`saves`: device -> number of its saves), and this device keeps its own last version and its changes in a
// folder that Sync does not carry. A file that comes from outside with a lower count lost some changes of this device.
// `without` has the saves that a person took out with an older version (device -> number), so that device does not put them back.
// `sum` is the checksum of the objects. It is wrong after a change in Obsidian's own Canvas, which counts nothing.
import fs from "node:fs/promises";
import path from "node:path";
import { TRASH_DAYS } from "./recovery.js";
import { Problem } from "./problem.js";
import { boardID, boardSays } from "./names.js";
import { Store } from "./store.js";
import { hash } from "./values.js";
import { applyBoardDelta, boardDifference, equalValue } from "../public/board-delta.js";
import { decodeCanvas } from "../public/canvas-format.js";
import { formatDateTime } from "../public/format-date.js";

const BOARD = /^Projects\/([\w-]+)\/boards\/([^/]+)\.canvas$/; // the address of a board (names.js): what this device keeps of it stays when the file gets another name
const NAMES = "names"; // in `saves`, for the new paths that the home device writes
const SHOWN = 200; // changes that the app can undo
export const line = (one) => `\n${JSON.stringify(one)}`; // the line end comes first, so half a line from a stop spoils no other line
const most = (a, b = {}) => { const all = { ...a }; for (const [device, save] of Object.entries(b)) all[device] = Math.max(all[device] || 0, save); return all; };
export const later = (a, b) => Object.entries(a).some(([device, save]) => save > (b[device] || 0)); // a has a save that b does not know
const drawing = (text) => hash(text.slice(0, text.lastIndexOf('\n"pencils":'))).slice(0, 16);

// The file lacks a save of this device, or has one that this device did not complete.
const apart = (one, device, saves = {}) => one?.count && (saves[device] || 0) !== one.count && !equalValue(one.fine || null, saves);

// Each change of these lines of the log, with the number of its own save: a line can have changes of earlier saves.
const partsOf = (lines) => lines.flatMap((line) => line.parts || [[line.save, line.op?.changes || []]]);

// A file of this device that is always whole: a stop leaves the old one, or the new one under its second name.
export async function replace(file, text) {
  const next = `${file}.new`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(next, text);
  await fs.rm(file, { force: true });
  await fs.rename(next, file);
}
export const kept = (file) => fs.readFile(file, "utf8").catch(() => fs.readFile(`${file}.new`, "utf8")).catch(() => null);

export class BoardStore extends Store {
  device = "device"; // the ID of this device
  person = "This device"; // its name
  undoBytes = 4_000_000; // an app on a phone reads and counts this at each save
  // Obsidian finds a card, a document or a picture by its path from the root of the vault. The store's own paths start at its folder.
  // A board from a server has those, and a board from before a new name of the folder has the old name. All are right here.
  // `place`: the folder as the vault names it, where that is not the root of the store.
  get prefix() { return `${this.place ?? this.root.slice(1)}/`; }
  // One object on each line and no spaces: a drawing with a line for each number would be five times as large.
  canvasText(document) {
    const { nodes, edges = [], pencils: { operations, ...pencils }, ...rest } = this.placed(document);
    const list = (all) => `[\n${all.map((one) => JSON.stringify(one)).join(",\n")}\n]`;
    const objects = `{\n"nodes":${list(nodes)},\n"edges":${list(edges)}${Object.entries(rest).map(([key, value]) => `,\n${JSON.stringify(key)}:${JSON.stringify(value)}`).join("")},\n"pencils":`;
    return this.text = `${objects}${JSON.stringify({ ...pencils, sum: drawing(objects) })}\n}\n`;
  }

  // Two files of this device for each board. The copy is its last version, and the journal saves it together with the board: both or
  // none. The log has the changes for Undo and for the merge. It grows after the save, so the copy also has the last lines of it.
  side(file, folder, end) { const [, project, name] = BOARD.exec(this.address(file)); return path.join(this.hidden, folder, `${hash(`${project}/${name}`).slice(0, 24)}.${this.device}${end}`); }
  copy(file) { return this.side(file, "boards", ".board"); }
  journalOf(file) { return this.side(file, "undo", ".jsonl"); }
  async own(file) {
    try {
      const text = await fs.readFile(this.copy(file), "utf8"), end = text.indexOf("\n"), board = JSON.parse(text.slice(end));
      this.addressed(board);
      return { added: JSON.parse(text.slice(0, end)), board };
    } catch { return null; }
  }
  // The lines of the log: { save, base, op, folder, gap }. `base` is the save of this device on which the change was made, so a missing line shows.
  logs = new Map(); // address of a board -> its lines, or null
  short = new Set(); // the boards whose log file does not have all lines
  async log(file) {
    file = this.address(file);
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
  // count: its last save. fine: the saves of a file that lacks it and still has all changes. high: the last saves of all devices that came here. last: those of the file.
  // old: the file is an older version that came back, for example because a person restored it.
  known = new Map();
  loading = new Map();
  knows(file) {
    file = this.address(file);
    if (!this.loading.has(file)) this.loading.set(file, (async () => {
      const key = await this.stamp(file), before = this.known.get(file);
      let one = before;
      if (one?.key !== key) {
        const own = await this.own(file), saves = own?.board.pencils.saves || {}, count = saves[this.device] || 0;
        one = { ...before, key, count, high: most(saves, before?.high), ...(count > (before?.high[this.device] || 0) && { old: false, last: saves, fine: null }) }; // a save that the index file does not know
      }
      this.known.set(file, one);
      return one;
    })());
    return this.loading.get(file);
  }
  stamp(file) { return fs.stat(this.copy(file)).then(({ mtimeMs, size }) => `${mtimeMs}:${size}`, () => ""); }
  async saw(file, saves = {}) {
    if (this.pending?.has(this.address(file))) return; // that save can still fail
    const one = await this.knows(file);
    if (one.last && equalValue(one.last, saves)) return;
    Object.assign(one, { old: !later(saves, one.high) && later(one.high, saves), high: most(one.high, saves), last: saves });
  }

  // The boards of a save that is not complete: address -> { log, added, whole, text, saves }.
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
      const sure = async () => this.saving?.touch(); // as in `replace` of names.js
      await sure();
      await fs.rename(temporary, copy, sure);
    } finally { await this.journal.drop(temporary); }
  }
  async keep(file, { log, added, whole, saves, said }) {
    const one = await this.knows(file), place = this.journalOf(file), short = this.short.has(file), { size } = await fs.stat(place).catch(() => ({}));
    this.logs.set(file, log);
    this.short.add(file);
    await this.saw(file, saves);
    Object.assign(one, { count: saves[this.device], fine: null, key: await this.stamp(file) });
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
    if (record.canvas && BOARD.test(this.address(file))) {
      const { saves } = record.data, log = await this.log(file), seen = saves?.[this.device] || 0; // a save that another device took out of the file is not done
      await this.saw(file, saves);
      if (log) record.data.operations = log.flatMap(({ save, op }) => (save <= seen && op) || []).slice(-SHOWN);
    }
    return record;
  }
  async write(file, data, markdown, existing) {
    const at = this.address(file);
    if (!BOARD.test(at)) return super.write(file, data, markdown, existing);
    if (!this.pending) return this.mutate(() => this.write(file, data, markdown, existing));
    const one = await this.knows(file), earlier = this.pending.get(at), old = await this.log(file), base = existing?.data.saves?.[this.device] || 0;
    // Sync brought another version after settle() looked.
    if (existing && !earlier && this.settling !== at && apart(one, this.device, existing.data.saves)) throw Object.assign(new Problem(409, "Another device changed this board now. Try again."), { again: true });
    const { operations = [], ...board } = data, before = existing?.data.operations || [], op = operations.at(-1), folder = data.folder ?? null;
    // The time is in the number, so no number comes two times: Sync can send a save that the repair after a stop takes back.
    const save = Math.max(base, one.count, one.high[this.device] || 0, Date.now()) + 1, back = one.old && !earlier; // back: this save is on an older version that came back
    const saves = { ...existing?.data.saves, [this.device]: save }, out = Object.entries(most(existing?.data.without, back ? one.high : {})).filter(([device, save]) => save > (saves[device] || 0));
    const added = { save, base, ...(op && op.id !== before.at(-1)?.id && { op }), ...(existing && folder !== (existing.data.folder ?? null) && { folder }) };
    // Three things are not in the log: the return of an older version, and what Obsidian's own Canvas changed. With no checksum yet, the form shows it: a server writes two spaces.
    if (existing && (back || (existing.data.sum ? existing.data.sum !== drawing(existing.raw) : existing.raw.trimEnd() !== JSON.stringify(JSON.parse(existing.raw), null, 2)))) added.gap = true;
    if (existing && !added.op && boardDifference(existing.data, data).length) added.gap = true; // an earlier version that a person puts back has no list of changes
    const start = old || before.map((op) => ({ save: 0, base: 0, op }));
    if (this.parts) added.parts = this.parts;
    else if (one.fine && equalValue(one.fine, existing?.data.saves)) added.parts = partsOf([...start.filter(({ save }) => save > base), added]); // this file needs none of them, and the next one can
    const log = start.filter(({ save }) => save <= base); // a board from a server has its changes in its file
    this.pending.set(at, { ...earlier, log: start }); // a reader must not take this save for a complete one
    await super.write(file, { ...board, saves, without: out.length ? Object.fromEntries(out) : undefined }, markdown, existing);
    file = path.join(this.root, this.placeOf(at)); // a new board has its name now
    const fresh = earlier?.added || (old ? [] : log); // with no log yet, the changes that a server wrote are new lines too
    this.pending.set(at, { ...earlier, log: [...log, added], added: [...fresh.filter(({ save }) => save <= base), added], whole: earlier?.whole || log.length !== old?.length, text: this.text, saves });
    return this.public(await this.read(file), file);
  }

  async updateBoard(project, id, input, actor) {
    for (let turn = 1; ; turn++) {
      await this.settle(this.file(project, "boards", id));
      try { return await super.updateBoard(project, id, input, actor); } catch (error) { if (!error.again || turn > 1) throw error; }
    }
  }
  // Puts back what another device replaced: into the board, or into a board of its own if both changed the same thing.
  async settle(file) {
    const lost = await this.behind(file);
    if (!lost) return;
    this.settling = this.address(file);
    try { await this.putBack(file, lost); } finally { this.settling = null; }
  }
  async behind(file) {
    const [, project, id] = BOARD.exec(this.address(file)) || [];
    if (this.files.get(`${project}/boards`)?.twins.has(id) || this.twins.has(`Projects/${project}`)) return null; // Sync brought it back under an old name: first the home device joins the two
    const one = BOARD.test(this.address(file)) && !this.readOnly && await this.knows(file), now = one?.count ? await this.read(file).catch(() => null) : null;
    return now && apart(one, this.device, now.data.saves) ? { one, now, seen: now.data.saves?.[this.device] || 0 } : null;
  }
  // For each change from outside. It starts a save only if it needs one, so a device that only reads writes nothing.
  async returned(file) {
    await this.init(); // the repair after a stop can change what this device knows
    for (let turn = 1; await this.behind(file); turn++) {
      try { return await this.mutate(() => this.settle(file)); } catch (error) { if (!error.again || turn > 1) throw error; }
    }
  }
  async putBack(file, { one, now, seen }) {
    const { project, id } = now.data, own = (await this.own(file))?.board, lost = (await this.log(file) || []).filter(({ save }) => save > seen);
    const { board_folders: folders = [] } = (await this.read(this.file(project, "project"))).data, here = (folder) => (folders.some(({ id }) => id === folder) ? folder : null);
    const refused = async (error) => {
      if (!(error.status < 500)) throw error;
      if ((await this.read(file)).revision !== now.revision) throw Object.assign(error, { again: true }); // no conflict: Sync brought another version now
    };
    // A merge has one new number. Each change keeps its own, because the next version can have some of them, or none.
    const parts = partsOf(lost).filter(([save]) => save > seen), old = one.old || parts.some(([save]) => save <= (now.data.without?.[this.device] || 0));
    // Each change since that save is here, and another device really worked on: an older version that came back is the wish of a person.
    if (own && !old && lost.at(-1)?.save === one.count && lost.every(({ base, gap }, at) => !gap && base <= (at ? lost[at - 1].save : seen))) {
      const merge = async () => {
        const mine = decodeCanvas(own), before = applyBoardDelta(mine, parts.flatMap(([, changes]) => changes).reverse(), { guard: false, reverse: true }), moved = lost.findLast((line) => "folder" in line);
        this.parts = parts;
        return super.updateBoard(project, id, { revision: now.revision, changes: boardDifference(before, mine), ...(moved && { folder: here(moved.folder) }), summary: `Merged the changes of ${this.person}` }, this.person);
      };
      const merged = await merge().catch(refused).finally(() => { this.parts = null; });
      if (merged?.revision === now.revision) one.fine = now.data.saves; // the other device has them all
      if (merged) return;
    }
    // A save that this device did not complete, because the app stopped after Sync sent it: its number does not prove that the file has all.
    const gone = new Set((await this.log(file) || []).flatMap(({ op }) => op?.changes || []).flatMap(({ kind, id, key, after }) => (kind && !key && after === null ? id : [])));
    const whole = own && seen > one.count && boardDifference(decodeCanvas(own), now.data).every(({ before, id, key }) => before === null && (key || !gone.has(id)));
    if (own && !whole) {
      const name = `(${this.person.slice(0, 60)}, ${formatDateTime(own.pencils.updated)})`, { title } = own.pencils;
      const made = await this.createBoard(project, { title: `${title.slice(0, 299 - name.length)} ${name}`, folder: here(now.data.folder), canvas: own });
      this.said = { board: now.data.title, copy: made.title, old };
    }
    const last = await this.read(file);
    await this.write(file, last.data, last.body, last); // counts one more, so this happens once
    if (own && !whole) this.pending.get(this.address(file)).said = this.said;
  }
  // A board that Sync brings back under its old name (strays.js) is the version of another device. Each device then puts
  // its own changes back. Gives the saves of that version, or null if it has nothing new. What a person wrote in Obsidian's
  // Canvas on this device is in no log, so that text goes into .pencils/old, and a message says so.
  async takeBoard(file, text, said) {
    const before = await fs.readFile(file, "utf8"), now = await this.read(file), source = JSON.parse(text), { saves = {}, sum } = source.pencils || {};
    if (!later(saves, now.data.saves || {}) && (!sum || sum === drawing(text))) {
      // Without a `sum`, no plugin saved that version, and nobody knows what the other device changed in it.
      const objects = (canvas) => { this.addressed(canvas, now.data.project); return JSON.stringify(canvas.nodes?.map(({ id, text, file }) => [id, text, file]).sort()); };
      if (!sum && objects(source) !== objects(JSON.parse(before))) said.push({ title: now.data.title, copy: null });
      return null;
    }
    // With the same saves, it can also be a copy that a person made and changed. Then no device puts anything back.
    if ((now.data.sum && now.data.sum !== drawing(before)) || !later(now.data.saves || {}, saves)) { await this.old(file, before); said.push({ title: now.data.title, copy: null }); }
    this.addressed(source, now.data.project);
    Object.assign(source.pencils, { title: now.data.title, saved_as: now.data.saved_as, saves: most(saves, { [NAMES]: now.data.saves?.[NAMES] || 0 }) });
    await this.swap(file, this.repathed(source, text), before);
    return (await super.read(file)).data.saves;
  }
  // This device looked at both files before, so that version would look like an old one here.
  async news(file, saves) {
    const one = await this.knows(file);
    Object.assign(one, { old: false, high: most(one.high, saves), last: saves });
    await this.returned(file);
  }
  // At the start, and when another device is the home device: the boards that this device changed.
  async settleAll() {
    await this.init(); // the repair after a stop can take a file away
    const folder = path.join(this.hidden, "boards"), left = new Set((await fs.readdir(folder).catch(() => [])).filter((name) => name.includes(`.${this.device}.`)));
    if (!left.size) return;
    const report = (error) => { if (!(error.status < 500)) console.error(error); };
    const { projects, warnings } = await this.list();
    for (const { id } of projects) for (const { file, item } of await this.migrateBoards(id)) {
      if (!left.delete(path.basename(this.copy(file))) || !item) continue;
      if (apart(await this.knows(file), this.device, item.saves)) await this.returned(file).catch(report);
    }
    if (!warnings.length) for (const name of left) { // of a board that is not here now, and not of a project that nobody can read now
      const file = path.join(folder, name), { mtimeMs } = await fs.stat(file);
      if (mtimeMs < Date.now() - TRASH_DAYS * 86_400_000) for (const one of [file, path.join(this.hidden, "undo", name.replace(".board", ".jsonl"))]) await fs.rm(one, { force: true });
    }
  }

  // A board can be megabytes, and a list needs only its summary. The index file keeps the summaries between two starts.
  summaries = new Map(); // path of a board -> [times and size, its summary, the ID that the file says]: a copy has another ID
  async summary(project, file) {
    const { mtimeMs, ctimeMs, size } = await fs.stat(file), key = `${mtimeMs}:${ctimeMs}:${size}`;
    const id = boardID(path.basename(this.address(file), ".canvas")); // a copy can become the board, with no change of its file
    let one = this.summaries.get(file);
    if (one?.[0] !== key || one[1].id !== id) {
      const record = await super.read(file); // without the undo log, which is a file of its own
      this.validateBoard(record.data);
      await this.saw(file, record.data.saves);
      this.summaries.set(file, one = [key, this.boardSummary(record, file), record.said]);
    }
    if (one[1].project !== project) throw new Error("The project ID does not match the folder.");
    return structuredClone(one[1]);
  }
  // The ID of a board that did not change is with its summary, so a start does not read the board for it.
  async identify(file) {
    const [key, item, said] = this.summaries.get(file) || [];
    if (!key) return super.identify(file);
    const { mtimeMs, ctimeMs, size } = await fs.stat(file);
    return key === `${mtimeMs}:${ctimeMs}:${size}` ? { ...boardSays(said, path.basename(file, ".canvas")), title: item.title, saved: item.saved_as, updated: item.updated, marked: item.copy } : super.identify(file);
  }
  // A new path of a file is no change of the board: what the Canvas changed must still show, and the undo log of a server stays.
  repathed(source, text, project) {
    const { sum, operations } = source.pencils || {};
    if (!sum || operations) return super.repathed(source, text, project);
    const write = () => { const now = this.canvasText(structuredClone(source)); return sum === drawing(text) ? now : now.replace(/"sum":"\w+"(?=\}\n\}\n$)/, '"sum":"canvas"'); };
    if (write() === text) return text;
    const { saves } = source.pencils;
    // The new paths count as a save of nobody, or another device takes this version for an older one that came back.
    if (saves) source.pencils.saves = { ...saves, [NAMES]: Math.max((saves[NAMES] || 0) + 1, Date.now()) };
    return write();
  }
  boardRevision({ pencils: { saves: { [NAMES]: count, ...saves } = {}, ...pencils } = {}, ...source }) { return super.boardRevision({ ...source, pencils: { ...pencils, saves } }); }
  // Gives a summary, or the warning of the store, for each board of a project.
  async migrateBoards(project) {
    const folder = path.join(this.projectDir(project), "boards"), names = await fs.readdir(folder).catch(() => []);
    return Promise.all(names.filter((name) => name.endsWith(".canvas")).map(async (name) => {
      const file = path.join(folder, name);
      try {
        return { file, item: await this.summary(project, file) };
      } catch ({ message, code, status }) { return { file, warning: `boards/${name}: ${message}`, gone: code === "ENOENT" || status === 404 }; }
    }));
  }
  async readChildren(project, kind, options = {}) {
    if (kind !== "boards") return super.readChildren(project, kind, options);
    const dir = this.projectDir(project), all = await this.migrateBoards(project);
    // As in the store: another program can have given the project or a board a new name.
    if (!all.length) await this.read(path.join(dir, "project.md"));
    if (!options.again && all.some(({ gone }) => gone)) {
      this.stale = this.doubt = true;
      await this.locate();
      return this.readChildren(project, kind, { ...options, again: true });
    }
    const { twins = new Map() } = this.files.get(`${project}/boards`) || {}, good = all.filter(({ item }) => item && !twins.has(item.id));
    const items = good.map(async ({ file, item }) => (!options.summaries || item.id === options.board ? this.public(await this.read(file), file) : item));
    return { items: await Promise.all(items), warnings: [...all.flatMap(({ warning }) => warning || []), ...[...twins.values()].map((text) => `boards: ${text}`)] };
  }
}
