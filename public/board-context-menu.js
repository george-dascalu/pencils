// A right click on a board opens the board's own menu beside the pointer (F0.22-65): Copy, Paste,
// Duplicate and Delete, in rows like the board's other menus, with Delete after a divider. With cards
// in the selection it leads with the card menu's rows (F0.23-48, card-menu.js), which change them all.
import { anchoredPanel } from "./anchored-panel.js";

export function boardContextMenu({ state, esc, icon, task, cardMenu }) {
  const panels = anchoredPanel({ state, esc, icon });
  const item = (action, glyph, label, on, extra = "") =>
    `<button type="button" class="document-panel-item${extra}" data-board-menu="${action}"${on ? "" : " disabled"}>${icon(glyph)}${label}</button>`;
  // `on` says which actions apply; `run` gets the one chosen. `cards` are the selected cards' IDs and
  // `anchor` the element the card's date editor opens beside.
  function open(canvas, at, on, run, cards = [], anchor = canvas) {
    const listed = () => cards.map(task).filter(Boolean);
    const html = () => `${cardMenu && listed().length ? cardMenu.fieldsHTML(listed()) : ""}<section class="document-tool-group">${item("copy", "copy", "Copy", on.copy)}${item("paste", "paste", "Paste", on.paste)}${item("duplicate", "duplicate", "Duplicate", on.duplicate)}</section><section class="document-tool-group">${item("delete", "trash", "Delete", on.delete, " danger")}</section>`;
    const panel = panels.show(canvas, "Object actions", html(), listed().length ? 240 : 200, { menu: true, at: new DOMRect(at.x, at.y, 0, 0) });
    if (cardMenu && listed().length) {
      panel.classList.add("card-menu");
      cardMenu.wire(panel, { ids: cards, opener: anchor, restore: html, close: (focus) => panels.close(focus) });
    }
    panel.addEventListener("click", (event) => {
      const button = event.target.closest("[data-board-menu]");
      if (!button || button.disabled) return;
      panels.close(true);
      run(button.dataset.boardMenu);
    });
  }
  return { open, close: () => panels.close() };
}
