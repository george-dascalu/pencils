// Opening Pencils without a connection. drawing-worker.js keeps the app's files and the last answers
// a start needs; this registers it, and deletes the answers when the person signs out.
const COPIES = "pencils-api-copies";
// Browsers have service workers only on HTTPS and localhost.
const supported = () => isSecureContext && "serviceWorker" in navigator;
// The desktop app opens its own reconnect window when the server is away.
const desktop = () => /\b(Electron|PencilsItemWindows)\//.test(navigator.userAgent);

// The copies a page shows, by address, each with the time it was made. While there is one, the page
// is read-only except for the save queue (api() in app.js); leaveCopy in features.js ends it.
const shown = new Map();
let answers = 0;
// Whether the server has answered this page. From then on the page takes no copy: one slow answer
// must not make a page with live data a read-only copy. Only a start without the server shows copies.
let live = false;
// What modules do when the server's data replaces the copies (whenLive).
const leavers = [];
export const offlineCopy = {
  get active() { return shown.size > 0; },
  // Whether the worker may answer the next request with a copy.
  get accepts() { return !live || shown.size > 0; },
  answered() { live = true; },
  // Changes with every copy, so leaveCopy sees one that came while it asked the server.
  get answers() { return answers; },
  add(url, at) { shown.set(url.split("?")[0], at); answers++; },
  clear() { shown.clear(); },
  // A module that keeps an answer of its own drops it, or loads it again, when the page turns live.
  // test/offline-copy.test.js names the answers.
  whenLive(run) { leavers.push(run); },
  // The server's data has replaced every copy on the page (replaceCopy in features.js).
  leave() { shown.clear(); for (const run of leavers) run(); },
  // When the open project's copy was made, or without one the oldest: never newer than the content.
  at: (project) => shown.get(`/projects/${project}`) || [...shown.values()].sort()[0] || null,
};

export function keepOfflineCopy() {
  if (!supported() || desktop()) return;
  const first = !navigator.serviceWorker.controller;
  const registered = navigator.serviceWorker.register("/drawing-worker.js");
  registered.catch(() => {});
  if (!first) return;
  // A page that loaded without the worker sends it what it used, or the copy starts at the next load.
  // The page itself goes first: a new release's page clears the old files. What the page asked for
  // before the worker took it can arrive after that list, so it follows. The 100 ms are for Firefox,
  // where files that start just after the takeover still pass the worker.
  let until = Infinity;
  navigator.serviceWorker.addEventListener("controllerchange", () => { until = performance.now() + 100; }, { once: true });
  // After a reload with Shift, a worker from before takes the page only at its next load.
  // (A browser that blocks workers can answer without a registration.)
  registered.then((worker) => { if (worker?.active?.state === "activated" && !navigator.serviceWorker.controller) until = 0; }, () => {});
  navigator.serviceWorker.ready.then(({ active }) => {
    const send = (addresses) => active.postMessage({ keep: addresses });
    send([location.origin + location.pathname, ...performance.getEntriesByType("resource").map((entry) => entry.name)]);
    new PerformanceObserver((list) => {
      const late = list.getEntries().filter((entry) => entry.startTime < until).map((entry) => entry.name);
      if (late.length) send(late);
    }).observe({ type: "resource" });
  });
}
export async function forgetOfflineCopies() {
  if (supported()) await caches.delete(COPIES).catch(() => {});
}
