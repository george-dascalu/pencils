// The parts that the tests without Obsidian import: the store on the small file module, and the answers on Node's own files.
import { build } from "esbuild";
const here = new URL(".", import.meta.url).pathname;
const shims = Object.fromEntries(["path", "crypto", "events", "os", "child_process", "async_hooks", "fs"].map((name) => [`node:${name}`, `${here}src/shims/${name}.js`]));
await build({ stdin: { contents: 'export { makeStore } from "./src/host.js"; export { indexFile } from "./src/index-file.js"; export { dispatch } from "./src/dispatch.js"; export { memoryVault } from "./test/memory-vault.js"; export { cleanFolder } from "./src/settings.js"; export { places } from "./src/places.js";', resolveDir: here }, outfile: here + "dist/test-host.mjs", bundle: true, format: "esm", platform: "browser", target: "es2022", logLevel: "warning", alias: { ...shims, "node:fs/promises": shims["node:fs"], obsidian: here + "test/obsidian-stub.js" }, inject: [here + "src/shims/globals.js"] });
await build({ entryPoints: [here + "src/dispatch.js"], outfile: here + "dist/dispatch.mjs", bundle: true, format: "esm", platform: "node", logLevel: "warning" });
