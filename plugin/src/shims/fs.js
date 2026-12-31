// node:fs/promises and node:fs on the adapter that host.js sets.
// shortcut: one adapter at a time, which is what one plugin has.
import { vaultFs } from "../vault-fs.js";
let fs;
export const useAdapter = (adapter, vault) => { fs = vaultFs(adapter, vault); };
export default new Proxy({}, { get(_, name) {
  if (!(name in fs)) throw new Error(`The file shim has no ${String(name)}.`);
  return fs[name];
} });
// Only store.watch() uses these, and the plugin does not call it: Obsidian's vault events replace it.
export const watch = () => ({ on() {}, unref() {}, close() {} });
export const readdirSync = () => [];
export const statSync = () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); };
