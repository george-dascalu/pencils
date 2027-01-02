import { formatDateTime } from "./format-date.js";
// A page drawn from the copies of drawing-worker.js: the time alone for a copy of today.
export function copyLabel(at, now = new Date()) {
  const date = new Date(at);
  return `Offline copy from ${date.toDateString() === now.toDateString() ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : formatDateTime(at)}`;
}
// The line under the top bar of such a page. `online`: the server answers again. `held`: something
// that is open on the page holds the copy back (copyHeldHere in features.js).
export function copyBanner(at, online, held) {
  return `${copyLabel(at)}. ${!online ? "Reconnect to save changes." : held ? "The server answers again. Finish or close what is open here to load the current data." : "The server answers again. The page loads the current data."}`;
}
// Obsidian is not a browser, so there the texts below say "device".
export const here = text => !globalThis.pencilsHost ? text : text
  .replace(/in this browser/g, "on this device").replace(/(t)his browser/gi, "$1his device")
  .replace(/Browser (d|s)(raft|torage)/g, (all, letter, rest) => letter.toUpperCase() + rest).replace(/browser (draft|storage)/g, "$1");
// Shared language for durable browser drafts and confirmed server writes.
export function saveState(
  entries = [],
  { storageError = false, online = true } = {},
) {
  if (storageError) return "Browser draft storage is not available. Keep this tab open.";
  if (entries.some((e) => e.conflict))
    return "Edits need review — open Recovery & backups";
  const failed = entries.find((e) => e.error);
  if (failed)
    return online
      ? `Not saved yet — changes kept in this browser: ${failed.error}`
      : "Offline, not saved yet — changes kept in this browser";
  return entries.length ? "Saving…" : "";
}

// Which cards, documents or boards a warning is about. A stored board edit has no title.
const names = (entries) => {
  const titles = entries.map(e => e.local?.title).filter(Boolean);
  return titles.length ? `“${titles[0]}”${titles.length > 1 ? ` and ${titles.length - 1} more` : ""}: ` : "";
};
// Actionable details for the compact header warning. Keep editor save labels intact.
export function saveIssue(entries = [], { storageError = false, online = true, copy = null, held = false, ended = false } = {}) {
  if (storageError) return {
    title: "Browser draft is not saved",
    cause: "Browser storage is full or not available. It is possible that the latest changes are only in this tab.",
    action: "Keep this tab open and export the draft from Recovery & backups. Free browser storage or connect to the server again. Then try to save again.",
  };
  if (entries.some(e => e.conflict)) return {
    title: "Review the edit conflict",
    cause: `${names(entries.filter(e => e.conflict))}This browser and another editor changed the same content. Your changes are kept in this browser.`,
    action: "Open Recovery & backups, compare the values that do not agree and choose which to keep.",
  };
  const failed = entries.find(e => e.error);
  // The session ended and the page waits for what is open (signInHeld in features.js).
  if (ended && !failed) return {
    title: "Your session ended",
    cause: "The server no longer knows this session, so this page gets no new data and saves nothing.",
    action: "Finish or close what is open here: a card, a menu or text in a field. The sign-in page then comes. If nothing is open, reload the page.",
  };
  // On a copy whose server answers again, the reason of a failed save comes first. Without one,
  // something that is open on the page holds the copy back, or the page has not all of the data yet.
  if (online && copy && !failed) return {
    title: copyLabel(copy),
    cause: "The server answers again, but this page still shows the copy.",
    action: held
      ? "Finish or close what is open here: a card, a menu, the field in use or a selected board tool. The page then loads the current data. If your session ended, it asks you to sign in first, and your edits stay in this browser."
      : "The page loads the current data and tries again until it has all of it. If this text stays, reload the page.",
  };
  if (!online) return {
    title: copy ? copyLabel(copy) : "Server not available",
    cause: entries.length ? "Pencils cannot connect to the server. Unsaved changes are kept in this browser." : "Pencils cannot connect to the server.",
    action: "Make sure that Pencils runs. Make sure that this device is connected to its network. When the connection is back, Pencils saves your changes again.",
  };
  if (!failed) return null;
  const frames = failed.error.match(/supports up to ([\d,]+) frames/i);
  if (frames) {
    const count = failed.local?.nodes?.filter(n => n.type === "frame").length;
    const name = failed.local?.title ? `“${failed.local.title}”` : "This board";
    return {
      title: "Frame limit reached",
      cause: `${count == null ? "This save has more than" : `${name} has ${count.toLocaleString("en-GB")} frames. The limit is`} ${frames[1]} frames per board. Changes are kept in this browser, but are not on the server.`,
      action: `Export the draft from Recovery & backups if you need a copy, then remove extra frames so this board has ${frames[1]} or fewer. Pencils saves again after the edit.`,
    };
  }
  if (failed.signIn) return {
    title: "Changes are not saved",
    cause: "Your session ended. Changes are kept in this browser.",
    action: "Finish or close what is open here. Then the sign-in page opens. After you sign in, the changes go to the server. You can also reload the page.",
  };
  return {
    title: "Changes are not saved",
    cause: `${names([failed])}${failed.error} Changes are kept in this browser.`,
    action: failed.blocked
      ? "Correct the problem. Then edit again, or choose Retry save in Recovery & backups. Export the draft there if you need a copy."
      : "Pencils tries to save again automatically. If the problem stays, open Recovery & backups. Then export the draft or try again there.",
  };
}
