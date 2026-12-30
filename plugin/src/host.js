// The real store on Obsidian's file adapter. It changes no file: the store refuses, and the adapter that it gets only reads.
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../server/store.js";
import { useAdapter } from "./shims/fs.js";

const READS = ["exists", "stat", "list", "read", "readBinary"];

// A board can be megabytes, and a list needs only its summary. The index file keeps the summaries between two starts.
class VaultStore extends Store {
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

export function makeStore({ adapter, vault = null }, folder) {
  const calls = {}; // the settings show them, because each call costs time on a phone
  useAdapter(Object.fromEntries(READS.map((name) => [name, (path) => { calls[name] = (calls[name] || 0) + 1; return adapter[name](path); }])), vault);
  return Object.assign(new VaultStore("/" + folder, { readOnly: true, adapter: true }), { calls });
}
