// The real store on Obsidian's file adapter. Each save goes through the write journal, so a stop leaves whole notes.
import { VaultStore } from "../../server/vault-store.js";
import { useAdapter } from "./shims/fs.js";

const FILES = ["exists", "stat", "list", "read", "readBinary", "write", "writeBinary", "append", "process", "mkdir", "remove", "rmdir", "rename", "copy"];

export function makeStore({ adapter, vault = null }, folder, { home = false, device = "device", person = "This device", readOnly = false, form } = {}) {
  const calls = {}; // the settings show them, because each call costs time on a phone
  useAdapter(Object.fromEntries(FILES.map((name) => [name, (...values) => { calls[name] = (calls[name] || 0) + 1; return adapter[name](...values); }])), vault);
  return Object.assign(new VaultStore("/" + folder, { adapter: true, readOnly }), { calls, home, device, person, ...(form && { form }) });
}
