// The boards of the store in a vault: one file that Obsidian's Canvas can open too, small enough for Sync.
// Sync cannot merge a board. The last writer wins, and the file of the other device is gone. So each save counts itself
// in the file (`saves`: device -> number of its saves), and this device keeps its own last version and its changes in a
// folder that Sync does not carry. A file that comes from outside with a lower count lost some changes of this device.
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../server/store.js";
import { formatDateTime } from "../../public/format-date.js";

const OURS = /^Projects\/[\w-]+\/(tasks|documents|boards|attachments)\//;
const BOARD = /\/Projects\/([\w-]+)\/boards\/([^/]+)\.canvas$/;
const LINES = 400, KEPT = 200; // of the undo log; the app shows 200 changes
const line = (one) => `${JSON.stringify(one)}\n`;

export class BoardStore extends Store {
  device = "device"; // the ID of this device
  person = "This device"; // its name
  undoBytes = 4_000_000; // an app on a phone reads and counts this at each save
  // Obsidian finds a card, a document or a picture by its path from the root of the vault. The store's own paths start at its folder.
  // A board from a server has those, and both are right here.
  get prefix() { return `${this.root.slice(1)}/`; }
  canvasSource(text) {
    const source = JSON.parse(text), { prefix } = this;
    for (const node of Array.isArray(source?.nodes) ? source.nodes : [])
      if (typeof node?.file === "string" && node.file.startsWith(prefix) && OURS.test(node.file.slice(prefix.length))) node.file = node.file.slice(prefix.length);
    return source;
  }
  // One object on each line and no spaces: a drawing with a line for each number would be five times as large.
  canvasText({ nodes, edges, ...rest }) {
    const list = (all) => `[\n${all.map((one) => JSON.stringify(one)).join(",\n")}\n]`;
    const { operations, ...pencils } = rest.pencils;
    const whole = nodes.map((node) => (OURS.test(node.file) ? { ...node, file: this.prefix + node.file } : node));
    return `{\n"nodes":${list(whole)},\n"edges":${list(edges)}${Object.entries({ ...rest, pencils }).map(([key, value]) => `,\n${JSON.stringify(key)}:${JSON.stringify(value)}`).join("")}\n}\n`;
  }

  // The changes that this device made on a board, for Undo and for the merge. One line for each save.
  // shortcut: the line comes after the save. A stop between the two loses only the Undo of that change.
  logs = new Map(); // file of a board -> its lines, or null
  mine(file, folder, end) { const [, project, name] = BOARD.exec(file); return path.join(this.root, ".pencils", folder, `${project}.${encodeURIComponent(name)}.${this.device}${end}`); }
  async log(file) {
    if (!this.logs.has(file)) {
      const text = await fs.readFile(this.mine(file, "undo", ".jsonl"), "utf8").catch(() => null);
      this.logs.set(file, text === null ? null : text.split("\n").flatMap((line) => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } })); // half a line, from a stop
    }
    return this.logs.get(file);
  }
  async keep(file, save, op, from, before = []) {
    const old = await this.log(file), log = [...(old || before.map((op) => ({ save: 0, op }))), { save, from, op }], place = this.mine(file, "undo", ".jsonl"); // a board from a server has its changes in its file
    const size = old && (await fs.stat(place).catch(() => null))?.size;
    this.logs.set(file, log);
    if (size && size < this.undoBytes * 2 && log.length <= LINES) return fs.appendFile(place, line(log.at(-1)));
    let bytes = 0;
    const lines = log.slice(-KEPT).map(line), first = lines.findLastIndex((text) => (bytes += text.length) > this.undoBytes), kept = lines.slice(Math.min(first + 1, lines.length - 1));
    this.logs.set(file, log.slice(-kept.length));
    await fs.mkdir(path.dirname(place), { recursive: true });
    await fs.writeFile(place, kept.join(""));
  }

  async read(file) {
    const record = await super.read(file);
    if (record.canvas && BOARD.test(file)) {
      const log = await this.log(file);
      const seen = record.data.saves?.[this.device] || 0; // a save that a stop, or another device, took out of the file is not done
      if (log) record.data.operations = log.flatMap(({ save, op }) => (save <= seen && op) || []).slice(-KEPT);
    }
    return record;
  }
  async write(file, data, markdown, existing) {
    if (!BOARD.test(file)) return super.write(file, data, markdown, existing);
    const { operations = [], ...board } = data, before = existing?.data.operations, op = operations.at(-1);
    const save = Math.max(existing?.data.saves?.[this.device] || 0, (await this.counts(file))[this.device] || 0) + 1, saves = { ...existing?.data.saves, [this.device]: save };
    await super.write(file, { ...board, saves }, markdown, existing);
    await this.keep(file, save, op && op.id !== before?.at(-1)?.id ? op : undefined, existing?.revision, before);
    const copy = this.mine(file, "boards", ".canvas");
    await fs.mkdir(path.dirname(copy), { recursive: true });
    await fs.rm(copy, { force: true });
    await fs.copyFile(file, copy);
    this.known.set(file, saves);
    return this.public(await this.read(file), file);
  }
  // The last version of a board that this device wrote, as its file has it, and the counts of that version.
  known = new Map();
  async own(file) { try { return this.canvasSource(await fs.readFile(this.mine(file, "boards", ".canvas"), "utf8")); } catch { return null; } }
  async counts(file) {
    if (!this.known.has(file)) this.known.set(file, (await this.own(file))?.pencils.saves || {});
    return this.known.get(file);
  }

  async updateBoard(project, id, input, actor) {
    await this.settle(this.file(project, "boards", id));
    return super.updateBoard(project, id, input, actor);
  }
  // Puts back what another device replaced: into the board, or into a board of its own if both changed the same thing.
  // `start`: after a stop, the journal took the last save back. This device then has one save more than the file.
  async settle(file, start = false) {
    if (!BOARD.test(file)) return;
    const mine = await this.counts(file), count = mine[this.device], now = count && await this.read(file).catch(() => null), seen = now?.data.saves?.[this.device] || 0;
    if (!now || seen >= count) return;
    const { project, id } = now.data, lost = (await this.log(file) || []).filter(({ save }) => save > seen && save <= count);
    const whole = lost.length === count - seen, others = Object.entries(now.data.saves || {}).some(([device, save]) => device !== this.device && save > (mine[device] || 0));
    const stopped = start && lost.length === 1 && lost[0].from === now.revision;
    // Without a save of another device, an older version came back, and only the person knows why.
    let saved = null;
    if (whole && (others || stopped)) saved = await super.updateBoard(project, id, { revision: now.revision, changes: lost.flatMap(({ op }) => op?.changes || []), summary: `Merged the changes of ${this.person}` }, this.person).catch((error) => { if (!(error.status < 500)) throw error; });
    const own = saved ? null : await this.own(file);
    if (own) {
      const name = `(${this.person}, ${formatDateTime(own.pencils.updated)})`, { title } = own.pencils;
      const { title: copy } = await this.createBoard(project, { title: `${title.slice(0, 299 - name.length)} ${name}`, folder: now.data.folder, canvas: own });
      this.events.emit("board-copy", { board: now.data.title, copy });
    }
    const last = await this.read(file);
    if ((last.data.saves?.[this.device] || 0) <= count) await this.write(file, last.data, last.body, last); // this version has them all, or the copy has them
  }
  // At the start: the boards that this device changed.
  async settleAll() {
    const names = await fs.readdir(path.join(this.root, ".pencils", "boards")).catch(() => []);
    for (const name of names) {
      const [project, board, device] = name.split(".");
      if (device === this.device) await this.mutate(() => this.settle(path.join(this.root, "Projects", project, "boards", `${decodeURIComponent(board)}.canvas`), true)).catch((error) => { if (!(error.status < 500)) console.error(error); });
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
