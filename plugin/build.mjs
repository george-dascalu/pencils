// Usage: npm run build:plugin
// Makes dist/main.js and dist/manifest.json from the plugin, the real page and the real store, and prints each size.
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";

const here = new URL(".", import.meta.url).pathname, repo = path.resolve(here, "..");
process.chdir(repo);
await fs.mkdir(here + "dist/page", { recursive: true });

// The vendor table of scripts/build.mjs.
const vendor = {
  "/vendor/editor/deps.js": "public/document-editor-deps.js",
  "/vendor/editor/diagrams.js": "public/document-diagrams.js",
  "/vendor/sheets/deps.js": "public/document-sheet-deps.js",
  "/vendor/marked.js": "node_modules/marked/lib/marked.esm.js",
  "/vendor/purify.js": "node_modules/dompurify/dist/purify.es.mjs",
  "/vendor/idiomorph.js": "node_modules/idiomorph/dist/idiomorph.esm.js",
  "/vendor/turndown.js": "node_modules/turndown/lib/turndown.browser.es.js",
  "/vendor/turndown-gfm.js": "node_modules/turndown-plugin-gfm/lib/turndown-plugin-gfm.es.js",
};
// The first plugin has no document editor, diagrams, formulas or spreadsheets (the plan). A module
// that needs one of them stops with this message.
const leftOut = new Set(["/vendor/editor/deps.js", "/vendor/editor/diagrams.js", "/vendor/sheets/deps.js"]);
// A closed frame has no IndexedDB, and files on the device need no copies of drawings.
const NO_COPIES = "export const drawingCheckpoint = async () => true, localDrawings = async () => [], removeDrawingCheckpoint = async () => {}, localDrawing = async () => null;";
const page = {
  bundle: true, format: "iife", splitting: false, minify: true, metafile: true, write: false,
  target: ["chrome110", "safari16.4"], outdir: here + "dist/page", logLevel: "error",
  plugins: [{
    name: "local-vendor",
    setup(builder) {
      builder.onResolve({ filter: /^\/vendor\// }, ({ path: name }) =>
        leftOut.has(name) ? { path: name, namespace: "left-out" } : { path: path.resolve(vendor[name]) });
      builder.onLoad({ filter: /\/public\/drawing-store\.js$/ }, () => ({ contents: NO_COPIES }));
      builder.onLoad({ filter: /.*/, namespace: "left-out" }, ({ path: name }) => ({
        contents: `module.exports = new Proxy({}, { get: (_, key) => { if (key === "__esModule") return true; throw new Error("Not in this plugin: ${name} (" + String(key) + ")"); } });`,
      }));
    },
  }],
};
const sizes = {};
const [app, appearance] = await Promise.all([
  build({ entryPoints: ["public/app.js"], ...page }),
  build({ entryPoints: ["public/appearance.js"], ...page }),
]);
sizes["page script"] = app.outputFiles[0].contents.length;
sizes["appearance script"] = appearance.outputFiles[0].contents.length;

const html = await fs.readFile("public/index.html", "utf8");
const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" \/>/g)].map(([, file]) => file).filter((file) => file !== "/fonts.css");
const css = await build({
  stdin: { contents: (await Promise.all(sheets.map((file) => fs.readFile(`public${file}`, "utf8")))).join("\n"), loader: "css", resolveDir: path.resolve("public") },
  bundle: true, external: ["/fonts/*"], minify: true, write: false,
});
sizes[`styles, ${sheets.length} files, no fonts`] = css.outputFiles[0].contents.length;

// The frame loads no picture from an address, so the icon of Pencils is in the page.
const icon = `data:image/svg+xml;base64,${(await fs.readFile("public/icon.svg")).toString("base64")}`;
const withIcon = (text) => text.replaceAll("/icon.svg", icon);
await fs.writeFile(here + "dist/page/app.txt", withIcon(app.outputFiles[0].text));
await fs.writeFile(here + "dist/page/appearance.txt", appearance.outputFiles[0].text);
// The frame has the insets of the device even where the page does not reach the edge of the screen, so the host
// gives the inset that the page needs (sendInset in main.js). The host keeps the other three sides free.
await fs.writeFile(here + "dist/page/styles.txt", css.outputFiles[0].text.replace(/env\(safe-area-inset-(\w+)[^)]*\)/g, "var(--inset-$1, 0px)"));
await fs.writeFile(here + "dist/page/body.txt", withIcon(/<body>([\s\S]*)<\/body>/.exec(html)[1]));

const shims = Object.fromEntries(["path", "crypto", "events", "os", "child_process", "async_hooks", "fs"].map((name) => [`node:${name}`, `${here}src/shims/${name}.js`]));
const host = {
  alias: { ...shims, "node:fs/promises": shims["node:fs"] },
  inject: [here + "src/shims/globals.js"],
};
const result = await build({
  ...host,
  entryPoints: [here + "src/main.js"],
  outfile: here + "dist/main.js",
  bundle: true, format: "cjs", platform: "browser", target: "es2022", minify: true, metafile: true,
  external: ["obsidian"],
  loader: { ".html": "text", ".txt": "text" },
  logLevel: "warning",
});
// The plugin has the version of the app whose code is in it (the owner's choice, 30 December 2026).
const json = async (file) => JSON.parse(await fs.readFile(file, "utf8")), { id, name, ...rest } = await json(here + "manifest.json"), { version } = await json("package.json");
await fs.writeFile(here + "dist/manifest.json", JSON.stringify({ id, name, version, ...rest }, null, 2) + "\n");
sizes["main.js"] = (await fs.stat(here + "dist/main.js")).size;
for (const [name, bytes] of Object.entries(sizes)) console.log(`${String(bytes).padStart(9)} bytes  ${name}`);

// Obsidian Sync Standard carries files up to 5 MB, and this leaves room.
const LIMIT = 4_000_000;
if (sizes["main.js"] > LIMIT) throw new Error(`main.js has ${sizes["main.js"]} bytes. The limit is ${LIMIT}.`);
