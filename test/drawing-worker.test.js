import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

// The offline drawing page runs from the worker's cache, so the worker keeps every module the page
// imports, directly or through another.
test("the offline drawing worker caches every module the offline page imports", () => {
  const dir = path.resolve("public"), seen = new Set();
  (function walk(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    for (const [, spec] of source.matchAll(/^\s*import\s(?:[^;]*?\sfrom\s)?["'](\.\/[^"']+)["']/gm)) walk(path.normalize(path.join(path.dirname(file), spec)));
  })("drawing-offline.js");
  const cached = new Set([...fs.readFileSync(path.join(dir, "drawing-worker.js"), "utf8").matchAll(/"\/([^"]+\.js)"/g)].map((m) => m[1]));
  assert.ok(seen.size > 5, "the import graph was read");
  assert.deepEqual([...seen].filter((file) => !cached.has(file)), []);
});

// The worker is a classic script, so it runs here in a context of its own, with a small Cache Storage.
function startWorker({ userAgent = "Firefox", stored = {}, fetch = async () => { throw new TypeError("Failed to fetch"); } } = {}) {
  const origin = "https://pencils.test", api = new Map(Object.entries(stored));
  const at = (request) => new URL(request.url || request, origin).pathname;
  const cache = {
    match: async (request) => api.get(at(request))?.clone(),
    keys: async () => [...api.keys()].map((key) => ({ url: origin + key })),
    put: async (request, response) => void api.set(at(request), response),
    delete: async (request) => api.delete(at(request)),
    addAll: async () => {},
  };
  const caches = { open: async () => cache, match: async (request) => cache.match(request), keys: async () => [], delete: async () => api.clear() };
  const context = vm.createContext({ URL, Response, Date, Promise, setTimeout, clearTimeout, fetch, caches, navigator: { userAgent }, self: { addEventListener() {}, location: { origin } } });
  vm.runInContext(fs.readFileSync(path.resolve("public/drawing-worker.js"), "utf8"), context);
  return { context, api, origin };
}
const copyFrom = (days) => new Response("{}", { headers: { "X-Pencils-Copy": new Date(Date.now() - days * 864e5).toISOString() } });

test("a starting worker deletes the copies older than seven days", async () => {
  const { api } = startWorker({ stored: { "/api/projects/p-old": copyFrom(7.1), "/api/projects/p-new": copyFrom(6.9) } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual([...api.keys()], ["/api/projects/p-new"]);
});

test("in the desktop app the worker answers only the drawing page's files", () => {
  const { context, origin } = startWorker({ userAgent: "Chrome/140 Electron/38 PencilsItemWindows/1" });
  assert.deepEqual(["/", "/api/projects", "/drawing-offline.html"].map((address) => context.treatment("GET", origin + address)), ["", "", "drawing"]);
});

test("the worker keeps app files and the answers a start needs, and leaves every other request alone", () => {
  const { context: worker, origin } = startWorker();
  const treatment = (address, method = "GET") => worker.treatment(method, new URL(address, origin).href);
  for (const address of ["/drawing-offline.html", "/uuid.js", "/icon.svg"]) assert.equal(treatment(address), "drawing", address);
  for (const address of ["/", "/?window=card", "/app.js", "/assets/app-ABCDEFGH.js", "/fonts/a.woff2"]) assert.equal(treatment(address), "app", address);
  for (const address of ["session", "projects", "projects/p-1", "projects/p-1?boards=summary&board=b-1", "organisations", "overview", "home", "visits?days=7", "bar", "bookmarks", "hotkeys", "search-items"])
    assert.equal(treatment(`/api/${address}`), "api", address);
  for (const address of ["health", "events", "events?project=p-1", "calendar/secret.ics", "diagnostics", "backups", "backups/b/download", "accounts", "capture-tokens", "history", "trash", "home/embed?url=x",
    "projects/p-1/delta?since=1", "projects/p-1/calendar-feed", "projects/p-1/attachments/a.png", "projects/p-1/documents/d-1", "projects/p-1/tasks/t-1", "projects/p-1/audit"])
    assert.equal(treatment(`/api/${address}`), "", address);
  assert.equal(treatment("/api/projects", "POST"), "");
  assert.equal(treatment("/", "HEAD"), "");
  assert.equal(treatment("https://elsewhere.test/app.js"), "");
});
