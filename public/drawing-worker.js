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
  if (!url.pathname.startsWith("/api/")) return "app";
  return STARTS.test(url.pathname) ? "api" : "";
}
// An app file has one copy, however the page opened it (?window=).
const copyKey = (kind, address) =>
  kind === "api" ? address : new URL(address).pathname;
async function keep(kind, address, response) {
  const key = copyKey(kind, address);
  if (kind === "api") {
    // Signed out: nothing stays. Refused or gone: that record goes.
    if (response.status === 401) return caches.delete(API);
    const cache = await caches.open(API);
    if ([403, 404].includes(response.status))
      return cache.delete(key, { ignoreSearch: true });
    const type = response.headers.get("Content-Type") || "";
    if (!response.ok || !type.startsWith("application/json")) return;
    const headers = {
      "Content-Type": type,
      "X-Pencils-Copy": new Date().toISOString(),
    };
    return cache.put(key, new Response(await response.blob(), { headers }));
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
// shortcut: only a failed request falls back to the copy; a server that never answers keeps the
// page waiting until the browser gives up. Add a time limit if people meet that.
async function networkFirst(event, kind) {
  const { request } = event;
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const copy = await caches
      .match(copyKey(kind, request.url), {
        cacheName: kind === "api" ? API : APP,
      })
      .catch(() => {});
    if (copy) return copy;
    throw error;
  }
  // Full or refused storage must not break the page.
  const kept = keep(kind, request.url, response.clone()).catch(() => {});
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
            .then((response) => keep(kind, address, response))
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
