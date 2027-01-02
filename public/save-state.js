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
  if (storageError) return "Browser draft storage unavailable — keep this tab open";
  if (entries.some((e) => e.conflict))
    return "Edits need review — open Recovery & backups";
  const failed = entries.find((e) => e.error);
  if (failed)
    return online
      ? `Pending — changes kept in this browser: ${failed.error}`
      : "Pending offline — changes kept in this browser";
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
    title: "Browser draft could not be stored",
    cause: "Browser storage is full or unavailable. The latest changes may only be in this tab.",
    action: "Keep this tab open and export the draft from Recovery & backups. Free browser storage or reconnect to the server, then retry saving.",
  };
  if (entries.some(e => e.conflict)) return {
    title: "Conflicting edits need review",
    cause: `${names(entries.filter(e => e.conflict))}This browser and another editor changed the same content. Your changes are kept in this browser.`,
    action: "Open Recovery & backups, compare the conflicting values and choose which to keep.",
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
    title: copy ? copyLabel(copy) : "Server unavailable",
    cause: entries.length ? "The server could not be reached. Unsaved changes are kept in this browser." : "The server could not be reached.",
    action: "Check that Pencils is running and this device is connected to its network. Pending saves retry when the connection returns.",
  };
  if (!failed) return null;
  const frames = failed.error.match(/supports up to ([\d,]+) frames/i);
  if (frames) {
    const count = failed.local?.nodes?.filter(n => n.type === "frame").length;
    const name = failed.local?.title ? `“${failed.local.title}”` : "This board";
    return {
      title: "Frame limit reached",
      cause: `${count == null ? "The attempted save contains more than" : `${name} has ${count.toLocaleString("en-GB")} frames, exceeding the limit of`} ${frames[1]} frames per board. Changes are kept in this browser, but have not reached the server.`,
      action: `Export the draft from Recovery & backups if you need a copy, then remove extra frames so this board has ${frames[1]} or fewer. Saving retries after the edit.`,
    };
  }
  if (failed.signIn) return {
    title: "Changes could not be saved",
    cause: "Your session ended. Changes are kept in this browser.",
    action: "Finish or close what is open here: the sign-in page then comes, and the changes go to the server after you sign in. You can also reload the page.",
  };
  return {
    title: "Changes could not be saved",
    cause: `${names([failed])}${failed.error} Changes are kept in this browser.`,
    action: failed.blocked
      ? "Correct the issue, then edit again or choose Retry save in Recovery & backups. Export the draft there if you need a copy."
      : "Saving will retry automatically. If the problem continues, open Recovery & backups to export the draft or retry manually.",
  };
}
