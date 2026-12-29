// Opening Pencils without a connection. drawing-worker.js keeps the app's files and the last answers
// a start needs; this registers it, and deletes the answers when the person signs out.
const COPIES = "pencils-api-copies";
// Browsers have service workers only on HTTPS and localhost.
const supported = () => isSecureContext && "serviceWorker" in navigator;

export function keepOfflineCopy() {
  if (!supported()) return;
  const first = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register("/drawing-worker.js").catch(() => {});
  // A page that loaded without the worker sends it what it used, or the copy starts at the next load.
  // The page itself goes first: a new release's page clears the old files.
  if (first)
    navigator.serviceWorker.ready.then(({ active }) =>
      active.postMessage({ keep: [location.origin + location.pathname, ...performance.getEntriesByType("resource").map((entry) => entry.name)] }));
}
export async function forgetOfflineCopies() {
  if (supported()) await caches.delete(COPIES).catch(() => {});
}
