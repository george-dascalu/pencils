// Owner request F0.23-60: the desktop app opens a card, document or board in a window of its own that
// shows only that item (public/item-window.css); desktop/main.js gives it the workspace's guards.
const KINDS = ["card", "document", "board"];

// A desktop build that opens item windows says so in its user agent (desktop/main.js); older builds
// would load the address in the workspace itself, and browsers keep their own tabs and windows.
export const canOpenWindows = (agent = navigator.userAgent) => /\bPencilsItemWindows\/1\b/.test(agent);

// A card has no page of its own: its window opens Overview, which every project keeps, with the card over it.
export function itemWindowURL(kind, project, id, base = location) {
  const query = new URLSearchParams({ window: kind, ...(kind === "card" ? { card: id } : {}) });
  const page = kind === "document" ? `documents/${id}` : kind === "board" ? `board/${id}` : "overview";
  return `${base.origin}${base.pathname}?${query}#project/${project}/${page}`;
}

// In Obsidian the page has no address of its own, and its host names the item in the same form.
export function itemWindow(search = window.pencilsHost?.window ?? location.search) {
  const query = new URLSearchParams(search), kind = query.get("window"), card = query.get("card");
  if (!KINDS.includes(kind) || (kind === "card" && !card)) return null;
  return { kind, card: kind === "card" ? card : null };
}

export function openItemWindow(kind, project, id) {
  window.open(itemWindowURL(kind, project, id), "_blank", "noopener");
}
