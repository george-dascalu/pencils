// What the store read and the summaries of the boards, kept between two starts of Obsidian: one file of this device, in the folder of the plugin.
// Such a record has no `doc` and no `raw`, which only a save needs. So a save reads the note again.
// A note that did not change since then (the store's key: its times and its size) is not read and not parsed again.
// shortcut: a file that the store refuses is read at each start, keep its warning too if a vault has many of them.
import { version } from "../../package.json";

export function indexFile(store, adapter, file) {
  let saved = ""; // without a new read and without a deleted file, there is nothing new to keep
  const state = () => [store.calls.read, store.cache.size, store.summaries.size].join();
  const notes = () => [
    ...[...store.cache].filter(([name, { record }]) => name.endsWith(".md") && !record.plain && !record.ledger && !store.before.has(name)).map(([name, { key, record }]) => [name, key, record]),
    ...[...store.before].map(([name, record]) => [name, "", record]), // the home device still has to look at this change: the next start reads the note again
  ].map(([name, key, { data, body, revision }]) => [name, key, data, body, revision]);
  return {
    async load() {
      try {
        const { app, root, home, names = [], notes, summaries, boards = [] } = JSON.parse(await adapter.read(file));
        if (root !== store.root) return 0; // the owner can choose another folder
        store.namesSeen = new Map(names);
        for (const [name, key, data, body, revision] of notes) store.cache.set(name, { key: app === version ? key : "", record: { data, body, revision } }); // a new version can read a note in another way, so it reads all
        store.complete = Boolean(home && store.home);
        if (app !== version) return 0;
        for (const [name, one] of summaries) store.summaries.set(name, one);
        for (const [name, one] of boards) store.known.set(name, one);
        saved = state();
        return notes.length;
      } catch { return 0; } // no index yet, or half a one: the notes are read
    },
    async save() {
      const now = state();
      if (now === saved) return;
      await adapter.write(file, JSON.stringify({ app: version, root: store.root, home: store.complete, names: [...store.namesSeen], notes: notes(), summaries: [...store.summaries], boards: [...store.known] }));
      saved = now;
    },
  };
}
