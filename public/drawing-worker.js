const CACHE = "pencils-drawing-shell-v6";
const files = [
  "/drawing-offline.html",
  "/drawing-offline.js",
  "/uuid.js",
  "/escape.js",
  "/drawing-store.js",
  "/ink-capture.js",
  "/ink-preview.js",
  "/pen-model.js",
  "/ink-smoothing.js",
  "/color-picker.js",
  "/color-model.js",
  "/popover-position.js",
  "/styles.css",
  "/appearance.css",
  "/selection-toolbar.css",
  "/drawing-offline.css",
  "/icon.svg",
];
// The app itself, for a start without a connection. offline-copy.js has the name of the API copies too.
const APP = "pencils-app-files";
const API = "pencils-api-copies";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
// How long a server may be silent before its copy answers: well under the page's own 15 seconds.
// Once it was silent, the next requests wait less, until it answers again.
const PATIENCE = 3000,
  IMPATIENCE = 500;
// How long the page waits for these answers (`request` in app.js). The page's abort does not reach
// the worker (seen in Chromium 149, Firefox 151 and WebKit 26.5), so the worker ends a request
// without a copy itself; a silent server would otherwise hold a connection for each of them.
const PAGE_LIMIT = 15000;
let silent = false;
// The desktop app opens its own reconnect window when the server is away, so it gets no copies.
const desktop = /\b(Electron|PencilsItemWindows)\//.test(navigator.userAgent);
// The answers a start needs. A list, so that a new route is never kept by accident: some answers
// hold secrets (a calendar link), and a save must not read an old revision from a copy.
const STARTS =
  /^\/api\/(session|projects|projects\/[\w-]+|organisations|overview|home|visits|bar|bookmarks|hotkeys|search-items)$/;
self.addEventListener("install", (event) => {
  // Every tab has this worker now, so a new one cannot wait until all tabs close.
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files)));
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter(
                (key) =>
                  key.startsWith("pencils-drawing-shell-") && key !== CACHE,
              )
              .map((key) => caches.delete(key)),
          ),
        ),
    ]),
  ),
);
// Who answers a request: "drawing" its prepared shell, "app" and "api" the network with a copy
// behind it, "" the network alone.
function treatment(method, address) {
  const url = new URL(address);
  if (method !== "GET" || url.origin !== self.location.origin) return "";
  if (files.includes(url.pathname)) return "drawing";
  if (desktop) return "";
  if (!url.pathname.startsWith("/api/")) return "app";
  return STARTS.test(url.pathname) ? "api" : "";
}
// One copy for each address, whatever its query: an app file has one content (?window=), and a newer
// answer about a project or a list replaces the older one, so the time of a copy is the time of all
// that the page shows of it.
const copyKey = (address) => new URL(address).pathname;
const madeAt = (copy) => Date.parse(copy.headers.get("X-Pencils-Copy"));
// A copy dated after now was made with another clock, so its age is not known: it goes too. Five
// minutes of room for a clock that was put right.
function tooOld(copy) {
  const age = Date.now() - madeAt(copy);
  return !(age < MAX_AGE && age > -300_000);
}
async function dropOldCopies() {
  const cache = await caches.open(API);
  for (const request of await cache.keys()) {
    const copy = await cache.match(request);
    if (copy && tooOld(copy)) await cache.delete(request);
  }
}
dropOldCopies().catch(() => {});
// Lists that name things of every project.
const ACROSS = ["overview", "visits", "bookmarks", "bar", "hotkeys"];
// Projects deleted, or no longer open to this person, since the last list.
async function dropLostProjects(cache, body) {
  const ids = (list) => (list.projects || []).map((project) => project.id);
  const listed = new Set(ids(JSON.parse(body)));
  const before = await cache.match("/api/projects");
  const known = before ? ids(await before.json()) : [];
  for (const { url } of await cache.keys())
    known.push(/^\/api\/projects\/([\w-]+)$/.exec(new URL(url).pathname)?.[1]);
  const lost = known.filter((id) => id && !listed.has(id));
  if (!lost.length) return;
  // The copy of a saved view holds cards of its projects.
  for (const { id, saved_view: savedView } of before ? (await (await cache.match("/api/projects")).json()).projects || [] : [])
    if (savedView?.data_sources.some((dataSource) => lost.includes(dataSource.project))) lost.push(id);
  for (const name of [...ACROSS, ...lost.map((id) => `projects/${id}`)])
    await cache.delete(`/api/${name}`);
}
async function keep(kind, address, response) {
  const key = copyKey(address);
  if (kind === "api") {
    // Signed out: nothing stays. Refused or gone: that record goes.
    if (response.status === 401) return caches.delete(API);
    const cache = await caches.open(API);
    if ([403, 404].includes(response.status)) return cache.delete(key);
    const type = response.headers.get("Content-Type") || "";
    if (!response.ok || !type.startsWith("application/json")) return;
    const headers = {
      "Content-Type": type,
      "X-Pencils-Copy": new Date().toISOString(),
    };
    const body = await response.text();
    // Nobody is signed in: nothing stays, as after a 401. A copy of this answer would also bring the
    // sign-in page back after a slow sign-in.
    if (key === "/api/session") {
      const { required, user } = JSON.parse(body);
      if (required && !user) return caches.delete(API);
    }
    if (key === "/api/projects") await dropLostProjects(cache, body);
    return cache.put(key, new Response(body, { headers }));
  }
  if (!response.ok) return;
  if (key === "/") {
    // A new release has a new page: the files of the old one go.
    const old = await caches.match(key, { cacheName: APP });
    if (old && old.headers.get("ETag") !== response.headers.get("ETag"))
      await caches.delete(APP);
  }
  await (await caches.open(APP)).put(key, response);
}
// The copy of an address is its last answer: one at a time for each, in the order they came. (A
// short answer that came after a long one was read first, and the long, older one then replaced it.)
const keeping = new Map();
function keepInOrder(kind, address, response) {
  const key = copyKey(address);
  // Full or refused storage must not break the page.
  const kept = (keeping.get(key) || Promise.resolve()).then(() => keep(kind, address, response)).catch(() => {});
  keeping.set(key, kept);
  kept.then(() => keeping.get(key) === kept && keeping.delete(key));
  return kept;
}
async function findCopy(kind, address) {
  const cacheName = kind === "api" ? API : APP;
  const copy = await caches.match(copyKey(address), { cacheName });
  if (!copy || kind !== "api" || !tooOld(copy)) return copy;
  await dropOldCopies();
}
async function networkFirst(event, kind) {
  const { request } = event;
  // An answer of the server has a copy only for a page that asks for one: at its start, before the
  // server has answered it, and while it shows copies (`request` in app.js). Every other request gets
  // the server's answer or none, so a page with live data never shows something older.
  const copy =
    kind === "api" && !request.headers.has("X-Pencils-Accept-Copy")
      ? null
      : await findCopy(kind, request.url).catch(() => {});
  const stop = new AbortController();
  const asked = fetch(request, { signal: stop.signal }).then((response) => {
    silent = false;
    // A proxy in front of a stopped server. Or a file that a new release removed: the page of the
    // old release, still open, needs its copy.
    if (copy && ([502, 503, 504].includes(response.status) || (kind === "app" && response.status === 404)))
      throw new Error("The server is away.");
    return response;
  });
  // An app file without a copy waits as long as the browser does.
  const limit = copy ? (silent ? IMPATIENCE : PATIENCE) : kind === "api" ? PAGE_LIMIT : 0;
  let response, timer;
  try {
    response = await (limit
      ? Promise.race([
          asked,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              if (copy) silent = true;
              reject(new Error("The server is silent."));
            }, limit);
          }),
        ])
      : asked);
  } catch (error) {
    // The copy ends the request. A late page of a new release would delete the files that the page
    // opened from its copy still needs, and silent requests would use up the browser's connections.
    asked.catch(() => {});
    stop.abort();
    if (copy) return copy;
    throw error;
  } finally {
    clearTimeout(timer);
  }
  const kept = keepInOrder(kind, request.url, response.clone());
  event.waitUntil(kept);
  // The page asks for its files next: the old release's must be gone by then.
  if (request.mode === "navigate") await kept;
  return response;
}
// The first page loads before the worker, so it sends the addresses it used (offline-copy.js).
self.addEventListener("message", (event) =>
  event.waitUntil(
    (async () => {
      for (const address of event.data.keep) {
        const kind = treatment("GET", address);
        if (kind === "app" || kind === "api")
          await fetch(address)
            .then((response) => keepInOrder(kind, address, response))
            .catch(() => {});
      }
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const kind = treatment(event.request.method, event.request.url);
  if (!kind) return;
  if (kind !== "drawing") return event.respondWith(networkFirst(event, kind));
  // Serve the prepared shell immediately, even if the network is slow or the
  // operating system has declared it offline. Refresh assets in the background.
  const update = fetch(event.request).then(async (response) => {
    if (response.ok) {
      const copy = response.clone();
      const cache = await caches.open(CACHE);
      await cache.put(event.request, copy);
    }
    return response;
  });
  event.waitUntil(update.catch(() => {}));
  event.respondWith(
    caches.match(event.request).then((cached) => cached || update),
  );
});
