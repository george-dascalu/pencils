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
function startWorker({ userAgent = "Firefox", stored = {}, fetch = async () => { throw new TypeError("Failed to fetch"); }, setTimeout = globalThis.setTimeout } = {}) {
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
  const context = vm.createContext({ URL, Response, Date, Promise, setTimeout, clearTimeout, AbortController, fetch, caches, navigator: { userAgent }, self: { addEventListener() {}, location: { origin } } });
  vm.runInContext(fs.readFileSync(path.resolve("public/drawing-worker.js"), "utf8"), context);
  return { context, api, origin };
}
const copyFrom = (days) => new Response("{}", { headers: { "X-Pencils-Copy": new Date(Date.now() - days * 864e5).toISOString() } });

// One request as the worker's fetch event gives it, and what the worker did with it.
function ask(worker, path, { accept = false, signal = new AbortController().signal, kind = "api" } = {}) {
  const kept = [];
  const request = { url: worker.origin + path, mode: "cors", signal, headers: new Headers(accept ? { "X-Pencils-Accept-Copy": "1" } : {}) };
  const answer = worker.context.networkFirst({ request, waitUntil: (work) => kept.push(work) }, kind);
  return { answer, kept: () => Promise.all(kept) };
}
const json = (body, wait = 0) => ({ ok: true, status: 200, headers: new Headers({ "Content-Type": "application/json" }), clone() { return this; }, text: () => new Promise((resolve) => setTimeout(() => resolve(body), wait)) });

test("a copy answers only a request that asks for one, so a page with live data never gets one", async () => {
  const worker = startWorker({ stored: { "/api/projects/p-1": copyFrom(1) } });
  await assert.rejects(ask(worker, "/api/projects/p-1").answer, /Failed to fetch/);
  const copy = await ask(worker, "/api/projects/p-1", { accept: true }).answer;
  assert.ok(copy.headers.get("X-Pencils-Copy"));
});

test("a request without a copy ends on the network when the page's time limit has passed", async () => {
  const timers = [];
  let network;
  const worker = startWorker({ setTimeout: (run, wait) => timers.push({ run, wait }), fetch: (request, { signal }) => new Promise(() => { network = signal; }) });
  const { answer } = ask(worker, "/api/projects");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(timers.map((timer) => timer.wait), [15000]);
  assert.equal(network.aborted, false);
  timers[0].run();
  await assert.rejects(answer, /silent/);
  assert.equal(network.aborted, true);
  // An app file without a copy waits as long as the browser does.
  ask(worker, "/assets/app-NEW.js", { kind: "app" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(timers.length, 1);
});

test("of two answers for one address, the copy is the one that came last", async () => {
  const answers = [json('{"n":1}', 30), json('{"n":2}')];
  const worker = startWorker({ fetch: async () => answers.shift() });
  const first = ask(worker, "/api/projects/p-1"), second = ask(worker, "/api/projects/p-1");
  await Promise.all([first.answer, second.answer]);
  await Promise.all([first.kept(), second.kept()]);
  assert.equal(await worker.api.get("/api/projects/p-1").text(), '{"n":2}');
});

test("the answer that nobody is signed in deletes every copy, as a refusal for a missing session does", async () => {
  const answers = [json('{"required":true,"user":{"username":"ada"}}'), json('{"required":true,"user":null}'), json('{"required":false,"user":null}')];
  const worker = startWorker({ stored: { "/api/projects": copyFrom(1) }, fetch: async () => answers.shift() });
  // Signed in; nobody signed in (a slow sign-in must not get that answer either); a workspace without sign-in.
  for (const copies of [["/api/projects", "/api/session"], [], ["/api/session"]]) {
    const asked = ask(worker, "/api/session");
    await asked.answer;
    await asked.kept();
    assert.deepEqual([...worker.api.keys()].sort(), copies);
  }
});

test("an app file that a new release removed still comes from its copy for the page of the old one", async () => {
  const worker = startWorker({ stored: { "/assets/app-OLD.js": new Response("old") }, fetch: async () => new Response("Not found", { status: 404 }) });
  assert.equal(await (await ask(worker, "/assets/app-OLD.js", { kind: "app" }).answer).text(), "old");
  assert.equal((await ask(worker, "/assets/app-NEW.js", { kind: "app" }).answer).status, 404);
});

test("a starting worker deletes the copies older than seven days, and those dated after now", async () => {
  const { api } = startWorker({ stored: { "/api/projects/p-old": copyFrom(7.1), "/api/projects/p-new": copyFrom(6.9), "/api/projects/p-clock": copyFrom(-1) } });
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

test("the copy of a saved view goes when one of its projects is lost, because it holds the cards of that project", async () => {
  const list = (...projects) => JSON.stringify({ projects }), garden = { id: "p-garden" }, house = { id: "p-house" };
  const week = { id: "p-week", saved_view: { data_sources: [{ project: "p-garden" }, { project: "p-house" }] } }, plants = { id: "p-plants", saved_view: { data_sources: [{ project: "p-garden" }] } };
  const worker = startWorker({ stored: { "/api/projects": new Response(list(garden, house, week, plants), { headers: copyFrom(1).headers }), ...Object.fromEntries(["p-garden", "p-house", "p-week", "p-plants"].map((id) => [`/api/projects/${id}`, copyFrom(1)])) }, fetch: async () => json(list(garden, week, plants)) });
  const asked = ask(worker, "/api/projects");
  await asked.answer;
  await asked.kept();
  assert.deepEqual([...worker.api.keys()].sort(), ["/api/projects", "/api/projects/p-garden", "/api/projects/p-plants"]);
});
