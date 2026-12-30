// The real store on Obsidian's file adapter. It changes no file: the store refuses, and the adapter that it gets only reads.
import { Store } from "../../server/store.js";
import { useAdapter } from "./shims/fs.js";

const READS = ["exists", "stat", "list", "read", "readBinary"];

export function makeStore({ adapter, vault = null }, folder) {
  const calls = {}; // the settings show them, because each call costs time on a phone
  useAdapter(Object.fromEntries(READS.map((name) => [name, (path) => { calls[name] = (calls[name] || 0) + 1; return adapter[name](path); }])), vault);
  return Object.assign(new Store("/" + folder, { readOnly: true, adapter: true }), { calls });
}
