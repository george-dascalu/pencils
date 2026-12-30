// What the store read and the names of the boards, kept between two starts of Obsidian: one file of this device, in the folder of the plugin.
// shortcut: such a record has no `doc` and no `raw`, which only a save needs. Phase 2 must read a note again before it saves it.
// A note that did not change since then (the store's key: its times and its size) is not read and not parsed again.
import { version } from "../../package.json";

export function indexFile(store, adapter, file) {
  let saved = "";
  const boards = new Map(); // see places.js
  const notes = () => [...store.cache].filter(([name, { record }]) => name.endsWith(".md") && !record.plain && !record.ledger)
    .map(([name, { key, record: { data, body, revision } }]) => [name, key, data, body, revision]);
  return {
    boards,
    async load() {
      try {
        const { app, root, notes, boards: names } = JSON.parse(await adapter.read(file));
        if (app !== version || root !== store.root) return 0; // a new version can read a note in another way, and the owner can choose another folder
        for (const [name, key, data, body, revision] of notes) store.cache.set(name, { key, record: { data, body, revision } });
        for (const [path, one] of names) boards.set(path, one);
        return notes.length;
      } catch { return 0; } // no index yet, or half a one: the notes are read
    },
    async save() {
      const text = JSON.stringify({ app: version, root: store.root, notes: notes(), boards: [...boards] });
      if (text === saved) return;
      await adapter.write(file, text);
      saved = text;
    },
  };
}
