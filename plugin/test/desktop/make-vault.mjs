// Usage: node plugin/test/desktop/make-vault.mjs <empty folder>
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";

const given = process.argv[2];
if (!given) throw new Error("Give an empty folder.");
const root = path.resolve(given);
if (/[\\/]pencils[\\/]vault([\\/]|$)/.test(root)) throw new Error("Never the live vault.");
await fs.mkdir(root, { recursive: true });
if ((await fs.readdir(root)).length) throw new Error(`${root} is not empty.`);
const store = new Store(path.join(root, "Pencils")); // Pencils lives in a folder of the vault
await store.init();
await store.mutate(() => store.demo({}), { user: "Tester" });
const plugin = path.join(root, ".obsidian", "plugins", "pencils");
await fs.mkdir(plugin, { recursive: true });
for (const name of ["main.js", "manifest.json"]) await fs.copyFile(new URL(`../../dist/${name}`, import.meta.url), path.join(plugin, name));
await fs.writeFile(path.join(root, ".obsidian", "community-plugins.json"), JSON.stringify(["pencils"]));
console.log("Vault:", root);
process.exit(0); // the store keeps a file watcher open
