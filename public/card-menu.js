// The card menu (owner request F0.23-48): a right click on a card, a long press on touch, or the menu
// key or Shift+F10 opens Open card, the card's fields in the project's order (Type, Assignee, Status,
// Priority, Dates, Tags), each with its choices beside it (in place of the menu on phones), then Copy
// ID, Duplicate, Archive and Delete. Table's selected rows and a board's selected cards change
// together. A dated card also has Unschedule below Dates. Boards keep their own menu
// (board-context-menu.js), which leads with these rows.
import { anchoredPanel } from "./anchored-panel.js";
import { fieldOn } from "./card-fields.js";
import { canTransition, statusLabel } from "./workflow-model.js";
import { priorityOptions, priorityLabel } from "./task-priority.js";
import { taskColorDot, taskColorAttributes } from "./task-colors.js";
import { typeIcon } from "./task-types.js";
import { canOpenWindows, openItemWindow } from "./item-window.js";
import { projectPeople, shortName } from "./teams.js";
import { projectTags, tagColor } from "./project-tags.js";
import { readOnlyCard, sourceReadOnly } from "./source-model.js";
import { formatDay } from "./format-date.js";
import { confirmAction } from "./confirm-popover.js";
import { taskDateEditor } from "./task-date-editor.js";
import { calendarRange, clearSchedule } from "./calendar-model.js";
import { bottomBarTop } from "./popover-position.js";
import { focusOnOpen, liveMatch } from "./open-focus.js";
import { hierarchyError } from "./hierarchy-model.js";
import { cardRoot } from "./card-root.js";
import { configOf, home } from "./source-join.js";

const FIELDS = [["type", "Type"], ["assignee", "Assignee"], ["status", "Status"], ["priority", "Priority"], ["dates", "Dates"], ["tags", "Tags"]];
const GLYPHS = { assignee: "person", status: "status", priority: "flag", dates: "calendar", tags: "tag" };
const TEXT = 'input:not([type=checkbox],[type=radio],[type=button],[type=range],[type=color]), textarea, [contenteditable]:not([contenteditable=false])';
const idOf = (t) => t.key || t.source?.key || t.id; // a note has its path
// A card's copy: everything but its identity, history and comments.
export function cardCopy(t) {
  const { id, key, aliases, revision, canvas_source, creation_request, ...copy } = t;
  return { ...copy, title: `${t.title} (copy)`, comments: [], archived: false };
}

export function cardMenu(ctx) {
  const { state, task, esc, icon, label, patchTask, api, route, refresh, toast, taskDialog, renderApp } = ctx;
  const panels = anchoredPanel(ctx), dates = taskDateEditor(ctx);
  let sub = null;
  const config = () => state.config;
  const same = (cards, read) => cards.every((t) => read(t) === read(cards[0]));
  // The choices are those of the cards' project. Cards of several projects have the choices of the open view.
  const own = (cards) => (same(cards, (t) => t.project) ? home(state, cards[0]) : state);
  const dateText = (t) => [t.start, t.due].filter(Boolean).map(formatDay).filter((d, i, all) => all.indexOf(d) === i).join(" – ");
  function value(field, cards) {
    const t = cards[0], mixed = (read) => !same(cards, read);
    if (field === "type") return mixed((c) => c.type) ? "Mixed" : esc(label(t.type));
    if (field === "assignee") return mixed((c) => c.assignee || "") ? "Mixed" : esc(t.assignee || "None");
    if (field === "status") return mixed((c) => c.status) ? "Mixed" : `<span ${taskColorAttributes(state, "status", t.status)}>${esc(statusLabel(config(), t.status))}</span>`;
    if (field === "priority") return mixed((c) => c.priority || "none") ? "Mixed" : `<span ${taskColorAttributes(state, "priority", t.priority || "none")}>${esc(priorityLabel(t.priority || "none"))}</span>`;
    if (field === "dates") return esc(dateText(t) || "None");
    return mixed((c) => (c.tags || []).join()) ? "Mixed" : esc((t.tags || []).join(", ") || "None");
  }
  const shown = (field, cards) => field === "dates" ? cards.length === 1 && (fieldOn(config(), "start") || fieldOn(config(), "due")) : fieldOn(config(), field) && (field !== "status" || cards.every((t) => t.status));
  const item = (attrs, inner, extra = "") => `<button type="button" class="document-panel-item${extra}" ${attrs}>${inner}</button>`;
  function fieldRow(field, name, cards) {
    const locked = cards.some((t) => sourceReadOnly(t, field === "dates" ? "due" : field));
    const glyph = field === "type" ? (same(cards, (c) => c.type) ? typeIcon(icon, own(cards).config, cards[0].type) : icon("task")) : icon(GLYPHS[field]);
    // Dates opens the card's date editor; the others open their choices.
    const attrs = field === "dates" ? 'data-card-action="dates" aria-haspopup="dialog"' : `data-card-field="${field}" aria-haspopup="true" aria-expanded="false"`;
    const row = item(`${attrs}${locked ? " disabled" : ""}`, `${glyph}<span class="card-menu-name">${name}</span><span class="card-menu-value">${value(field, cards)}</span>${field === "dates" ? "" : icon("chevron-right")}`, " card-menu-field");
    if (field !== "dates" || !calendarRange(cards[0])) return row;
    return row + item(`data-card-action="unschedule" title="Clear both dates and times"${locked ? " disabled" : ""}`, `${icon("clock")}<span class="card-menu-name">Unschedule</span>`);
  }
  // Open card and the field rows; boards add their own actions after them.
  function fieldsHTML(cards) {
    const head = cards.length === 1 ? item('data-card-action="open"', `${icon("external")}<span class="card-menu-name">Open card</span>`)
      + (canOpenWindows() && !readOnlyCard(cards[0]) ? item('data-card-action="new-window"', `${icon("new-window")}<span class="card-menu-name">Open in new window</span>`) : "") : `<p class="card-menu-count">${cards.length} cards</p>`;
    const rows = FIELDS.filter(([field]) => shown(field, cards)).map(([field, name]) => fieldRow(field, name, cards)).join("");
    return `<section class="document-tool-group">${head}</section>${rows ? `<section class="document-tool-group card-menu-fields">${rows}</section>` : ""}`;
  }
  function actionsHTML(cards) {
    const archived = cards.every((t) => t.archived), keys = cards.map(idOf);
    return `<section class="document-tool-group">${item('data-card-action="copy-id"', `${icon("hash")}<span class="card-menu-name">Copy ID</span>${cards.length === 1 ? `<span class="card-menu-value">${esc(keys[0])}</span>` : ""}`)}${cards.some(readOnlyCard) ? "</section>" : `${item('data-card-action="duplicate"', `${icon("duplicate")}<span class="card-menu-name">Duplicate</span>`)}${item('data-card-action="archive"', `${icon("archive")}<span class="card-menu-name">${archived ? "Unarchive" : "Archive"}</span>`)}</section><section class="document-tool-group">${item('data-card-action="delete"', `${icon("trash")}<span class="card-menu-name">Delete</span>`, " danger")}</section>`}`;
  }
  const tick = (on) => (on ? icon("check") : "");
  function choice(field, val, inner, cards, enabled = true) {
    const current = cards.every((t) => (field === "assignee" ? t.assignee || "" : field === "priority" ? t.priority || "none" : t[field]) === val);
    return item(`data-card-set="${field}" data-value="${esc(val)}"${current ? ' aria-current="true"' : ""}${enabled ? "" : " disabled"}`, `${inner}${tick(current)}`, " card-menu-choice");
  }
  function people(cards, filter = "") {
    const query = filter.trim().toLowerCase(), list = projectPeople(own(cards)).filter((p) => !query || p.name.toLowerCase().includes(query));
    return `${query ? "" : choice("assignee", "", `${icon("person")}<span>Unassigned</span>`, cards)}${list.map((p) => choice("assignee", p.name, `<span class="card-menu-avatar" ${taskColorAttributes(state, "assignee", p.name)} aria-hidden="true">${esc(shortName(state, p.name))}</span><span>${esc(p.name)}</span>`, cards, cards.every((t) => projectPeople(home(state, t)).some((one) => one.name === p.name)))).join("")}${list.length || !query ? "" : '<p class="card-menu-empty">No one matches.</p>'}`;
  }
  function choicesHTML(field, cards) {
    const c = own(cards).config;
    // Only types the placement rules allow under the card's parent and over its children.
    const fits = (t, type) => {
      const next = { ...t, type };
      return configOf(c, t).types.includes(type) && !hierarchyError(c, next, (t.parent && task(t.parent)) || null) && !state.tasks.some((child) => child.parent === t.id && hierarchyError(c, child, next));
    };
    if (field === "type") return c.types.map((type) => choice("type", type, `${typeIcon(icon, c, type)}<span>${esc(label(type))}</span>`, cards, cards.every((t) => t.type === type || fits(t, type)))).join("");
    if (field === "status") return c.statuses.map((s) => choice("status", s, `${taskColorDot(state, "status", s)}<span>${esc(statusLabel(c, s))}</span>`, cards, cards.every((t) => canTransition(configOf(c, t), t.status, s)))).join("");
    if (field === "priority") return priorityOptions.map((p) => choice("priority", p, `<span class="card-menu-glyph" ${taskColorAttributes(state, "priority", p)}>${icon(`priority-${p}`)}</span><span>${esc(priorityLabel(p))}</span>`, cards)).join("");
    if (field === "assignee") return `<input type="search" class="card-menu-search" data-card-search aria-label="Filter people" placeholder="Filter people" autocomplete="off"><div class="card-menu-people">${people(cards)}</div>`;
    return projectTags(c, own(cards).tasks).map(({ name }) => {
      const on = cards.filter((t) => (t.tags || []).includes(name)).length;
      return `<label class="document-panel-item check-control card-menu-choice"><input type="checkbox" data-card-tag="${esc(name)}" ${on === cards.length ? "checked" : ""} ${on && on < cards.length ? "data-mixed" : ""}><span class="card-menu-swatch" style="--tag-color:${tagColor(c, name)}" aria-hidden="true"></span><span>${esc(name)}</span></label>`;
    }).join("") || '<p class="card-menu-empty">No tags yet. Add them in Settings → Tags.</p>';
  }
  // Wires a panel holding these rows: `ids` are the cards it changes, `opener` places the date editor,
  // `restore` draws the whole menu again (phones' Back) and `close` closes it.
  function wire(panel, { ids, opener, restore, close }) {
    const cards = () => ids.map(task).filter(Boolean);
    const narrow = matchMedia("(max-width: 600px)").matches;
    const rows = (root) => [...root.querySelectorAll(":scope > section > :is(button, label, [data-card-search]):not(:disabled), :scope > section > .card-menu-people > button:not(:disabled)")]
      .map((el) => (el.matches("label") ? el.querySelector("input") : el));
    const focusIn = (root, index) => { const list = rows(root); list[(index + list.length) % list.length]?.focus({ preventScroll: true }); };
    function closeSub(focus) {
      if (!sub) return;
      const { element, row } = sub;
      sub = null;
      row.setAttribute("aria-expanded", "false");
      row.classList.remove("active");
      if (element.matches(":popover-open")) element.hidePopover();
      element.remove();
      if (focus) row.focus({ preventScroll: true });
    }
    function placeBeside(element, row) {
      const r = row.getBoundingClientRect(), m = panel.getBoundingClientRect(), width = element.offsetWidth, height = element.offsetHeight;
      const bottom = Math.min(innerHeight, bottomBarTop(element)) - 8;
      const left = m.right + width + 2 <= innerWidth - 8 ? m.right + 2 : Math.max(8, m.left - width - 2);
      element.style.left = `${left}px`;
      element.style.top = `${Math.max(8, Math.min(r.top - 5, bottom - height))}px`;
      element.style.maxHeight = `${Math.max(120, bottom - 8)}px`;
    }
    function openSub(row, viaKeys) {
      if (!panel.isConnected) return;
      // Dismissed by this very click, before its toggle event arrives.
      if (sub && !sub.element.matches(":popover-open")) closeSub(false);
      const field = row.dataset.cardField, name = FIELDS.find(([f]) => f === field)[1];
      if (sub?.row === row) return viaKeys && focusIn(sub.element, 0);
      closeSub(false);
      look();
      if (narrow) {
        // Phones: the choices take the menu's place, with a row back to it.
        panel.dataset.cardSub = field;
        panel.innerHTML = `<section class="document-tool-group">${item('data-card-back aria-label="Back to card actions"', `${icon("arrow-left")}<span class="card-menu-name">${name}</span>`)}</section><section class="document-tool-group card-menu-choices" role="group" aria-label="${name}">${choicesHTML(field, cards())}</section>`;
        markMixed(panel);
        return field === "assignee" ? focusSearch(panel) : focusIn(panel, 0);
      }
      const element = document.createElement("section");
      element.className = "document-panel document-menu board-settings-popover card-submenu";
      element.setAttribute("popover", "auto");
      element.setAttribute("role", "group");
      element.setAttribute("aria-label", name);
      element.innerHTML = `<section class="document-tool-group card-menu-choices">${choicesHTML(field, cards())}</section>`;
      // Inside the menu, so it stays open while this one is, and over it in the top layer.
      panel.append(element);
      // A click elsewhere in the menu dismisses it (popover light dismiss): forget it then.
      element.addEventListener("toggle", (event) => { if (event.newState === "closed" && sub?.element === element) closeSub(false); });
      element.showPopover();
      markMixed(element);
      placeBeside(element, row);
      sub = { element, row };
      row.setAttribute("aria-expanded", "true");
      row.classList.add("active");
      if (field === "assignee") focusSearch(element);
      else if (viaKeys) focusIn(element, 0);
    }
    // The filter takes focus, except on touch, where only a tap on it opens the keyboard.
    const focusSearch = (root) => focusOnOpen(root.querySelector("[data-card-search]"), root.querySelector("[data-card-set]"));
    const markMixed = (root) => root.querySelectorAll("[data-mixed]").forEach((box) => { box.indeterminate = true; });
    function back() {
      delete panel.dataset.cardSub;
      look();
      panel.innerHTML = restore();
      focusIn(panel, 0);
    }
    // The cards as the menu showed them when it was drawn: a save can bring another writer's value while it is open.
    let seen;
    const look = () => { seen = new Map(cards().map((t) => [t.id, { ...t }])); };
    const shownThen = (t, changes) => Object.fromEntries(Object.keys(changes).map((key) => [key, seen.get(t.id)?.[key]]));
    look();
    let hover;
    panel.addEventListener("pointerover", (event) => {
      if (event.pointerType !== "mouse" || narrow) return;
      const row = event.target.closest(".document-panel-item");
      clearTimeout(hover);
      if (!row || sub?.element.contains(event.target)) return;
      hover = setTimeout(() => (row.dataset.cardField && !row.disabled ? openSub(row) : closeSub(false)), 120);
    });
    panel.addEventListener("click", async (event) => {
      const el = event.target.closest("[data-card-field], [data-card-action], [data-card-set], [data-card-back]");
      if (!el || el.disabled || !panel.contains(el)) return;
      if (el.matches("[data-card-back]")) return back();
      if (el.dataset.cardField) return openSub(el, event.detail === 0);
      const list = cards();
      if (!list.length) return close(false);
      // The menu closes first, so the change redraws the cards under it.
      closeSub(false);
      close(!["dates", "open"].includes(el.dataset.cardAction));
      if (el.dataset.cardSet) {
        const field = el.dataset.cardSet, val = el.dataset.value;
        return change(list, () => ({ [field]: val }), shownThen);
      }
      await act(el.dataset.cardAction, list, opener, shownThen);
    });
    panel.addEventListener("change", (event) => {
      const box = event.target.closest("[data-card-tag]");
      if (!box) return;
      const name = box.dataset.cardTag; // made from the record: it adds or removes one tag
      void change(cards(), (t) => ({ tags: box.checked ? [...new Set([...(t.tags || []), name])] : (t.tags || []).filter((x) => x !== name) }), () => ({})).then(() => {
        const value = panel.querySelector('[data-card-field="tags"] .card-menu-value');
        if (value) value.innerHTML = valueOf("tags");
      });
    });
    const valueOf = (field) => value(field, cards());
    panel.addEventListener("input", (event) => {
      if (!event.target.matches("[data-card-search]")) return;
      look();
      event.target.nextElementSibling.innerHTML = people(cards(), event.target.value);
    });
    // Escape and the left arrow step back from the choices before the menu closes (anchored-panel.js).
    panel.addEventListener("keydown", (event) => {
      const inSub = sub?.element.contains(event.target), search = event.target.matches("[data-card-search]");
      const root = inSub ? sub.element : panel;
      const list = rows(root), index = list.indexOf(event.target);
      if ((event.key === "Escape" || (event.key === "ArrowLeft" && !search)) && (sub || panel.dataset.cardSub)) {
        if (event.key === "ArrowLeft" && !inSub && !panel.dataset.cardSub) return;
        event.preventDefault();
        event.stopPropagation();
        return sub ? closeSub(true) : back();
      }
      if (event.key === "ArrowRight" && event.target.dataset.cardField && !event.target.disabled) {
        event.preventDefault();
        return openSub(event.target, true);
      }
      if (search && event.key === "Enter") {
        event.preventDefault();
        return root.querySelector('[data-card-set="assignee"]:not([data-value=""])')?.click();
      }
      if (["ArrowDown", "ArrowUp"].includes(event.key) || (!search && ["Home", "End"].includes(event.key))) {
        event.preventDefault();
        focusIn(root, event.key === "Home" ? 0 : event.key === "End" ? -1 : index + (event.key === "ArrowDown" ? 1 : -1));
      }
    }, true);
  }
  async function change(cards, changes, shown) {
    // Each card's own change, drawn at once; failures (such as a move the workflow forbids) report.
    const saves = cards.map((t) => { const next = changes(t); return patchTask(t.id, next, false, shown(t, next)); });
    renderApp();
    const failed = (await Promise.allSettled(saves)).find((r) => r.status === "rejected");
    if (failed) {
      toast(failed.reason?.message || "Pencils did not save the change.", true);
      renderApp();
    }
  }
  async function act(action, cards, opener, shown) {
    const one = cards.length === 1, t = cards[0], count = `${cards.length} cards`;
    try {
      if (action === "open") return taskDialog(t.id);
      if (action === "new-window") return openItemWindow("card", t.project || state.project.id, t.id);
      // Beside the card, or the card drawn again in its place.
      if (action === "dates") return dates.open(t.id, () => (opener?.isConnected ? opener : cardElement(t.id)));
      if (action === "unschedule" && one && calendarRange(t) && !sourceReadOnly(t, "due")) return change(cards, clearSchedule, shown);
      if (action === "copy-id") {
        const text = cards.map(idOf).join("\n");
        await copyText(text, opener);
        return toast(one ? `${text} copied.` : `${cards.length} card IDs copied.`);
      }
      if (action === "archive") {
        const archived = !cards.every((c) => c.archived);
        await change(cards, () => ({ archived }), shown);
        return toast(`${one ? "Card" : count} ${archived ? "archived" : "unarchived"}.`);
      }
      if (action === "duplicate") {
        const copies = [];
        for (const c of cards) copies.push(await api(route("tasks"), { method: "POST", body: cardCopy(c) }));
        await refresh();
        return one ? taskDialog(copies[0].id) : toast(`${count} duplicated.`);
      }
      if (action === "delete") {
        const yes = await confirmAction({
          anchor: opener?.isConnected ? opener : null,
          title: one ? "Delete this card?" : `Delete ${count}?`,
          message: `${one ? "It stays" : "They stay"} in Settings → Trash for 30 days. Then Pencils deletes ${one ? "it" : "them"} for good.`,
          confirmLabel: one ? "Delete card" : "Delete cards",
          danger: true,
        });
        if (!yes) return;
        for (const c of cards) await api(route("tasks", c.id), { method: "DELETE", body: { revision: task(c.id)?.revision ?? c.revision } });
        await refresh();
        toast(`${one ? "Card" : count} moved to Trash for 30 days.`);
      }
    } catch (error) {
      toast(action === "copy-id" ? "Pencils did not copy to the clipboard." : error.message, true);
      if (action === "delete" || action === "duplicate") await refresh().catch(() => {});
    }
  }
  // Plain HTTP on the local network has no clipboard API: a selected field copies instead.
  async function copyText(text, back) {
    if (navigator.clipboard) return navigator.clipboard.writeText(text);
    const area = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (back?.isConnected) back.focus({ preventScroll: true });
    if (!copied) throw new Error("Pencils did not copy to the clipboard.");
  }
  const cardElement = (id) => liveMatch(`[data-card="${CSS.escape(id)}"]`);
  // Opens the menu for `ids` at `at` (a point), with focus back on `opener` when it closes.
  function open(ids, at, opener) {
    const cards = ids.map(task).filter(Boolean);
    if (!cards.length) return null;
    // The date editor may be opened from the menu; it closes when the menu opens again.
    dates.close();
    const html = () => { const list = ids.map(task).filter(Boolean); return `${fieldsHTML(list)}${actionsHTML(list)}`; };
    const panel = panels.show(opener, cards.length === 1 ? "Card actions" : `${cards.length} cards`, html(), 240, { menu: true, at: new DOMRect(at.x, at.y, 0, 0) });
    panel.classList.add("card-menu");
    wire(panel, { ids: cards.map((t) => t.id), opener, restore: html, close: (focus) => panels.close(focus) });
    return panel;
  }
  return { open, fieldsHTML, wire, close: () => panels.close() };
}

// The views' cards (List, Tree, Table, Kanban, Calendar, Timeline); boards have their own menu.
const VIEWS = ["list", "tree", "table", "kanban", "calendar", "timeline"];

export function installCardMenu(ctx) {
  const { state, task } = ctx;
  const menu = cardMenu(ctx);
  function cardAt(target) {
    // Another card's menu (an anchored panel) gives way to this one.
    if (!(target instanceof Element) || !state.project || !VIEWS.includes(state.view) || (state.dialog && state.dialog !== "document-panel")) return null;
    if (target.closest("#canvas, dialog, .document-panel, .select-menu, .task-dates-popover, .week-board-create")) return null;
    const el = cardRoot(target), id = el?.dataset.card;
    return id && task(id) ? { el, id } : null;
  }
  // Table's selected rows go together when the click is inside them (grid.js keeps the range).
  function idsFor({ el, id }) {
    if (el.matches("tr[data-table-task]") && el.querySelector(".range-selected")) {
      const ids = [...new Set([...document.querySelectorAll("tr[data-table-task]")].filter((row) => row.querySelector(".range-selected")).map((row) => row.dataset.tableTask))];
      if (ids.length > 1) return ids;
    }
    return [id];
  }
  const focusable = (card, target) => target.closest("button, a[href], input, select, textarea, [tabindex]") || card.el.querySelector('[data-action="task-open"], button, [tabindex]') || card.el;
  const show = (card, at, opener) => menu.open(idsFor(card), at, opener);
  // The right press that led to the menu: a text field already being edited keeps the browser's.
  let press = null, keyOpened = 0;
  window.addEventListener("pointerdown", (event) => {
    if (event.button === 2 || (event.button === 0 && event.ctrlKey)) press = { target: event.target, active: document.activeElement, x: event.clientX, y: event.clientY, at: Date.now() };
  }, true);
  const editing = (target) => {
    const text = target.closest(TEXT);
    if (!text) return false;
    return press && Date.now() - press.at < 1000 && text.contains(press.target) ? press.active === text : document.activeElement === text;
  };
  document.addEventListener("contextmenu", (event) => {
    const card = cardAt(event.target);
    if (!card || editing(event.target)) return;
    event.preventDefault();
    // Touch has its long press (below); the browser's own touch menu stays away from cards. The menu
    // key's own event follows the menu it opened.
    if (event.pointerType === "touch" || hold || Date.now() - touched < 800 || Date.now() - keyOpened < 1000) return;
    const opener = focusable(card, event.target), open = (x, y) => {
      // A right drag that moved isn't a click.
      if (press && Date.now() - press.at < 5000 && Math.hypot(x - press.x, y - press.y) > 4) return;
      show(card, { x: event.clientX, y: event.clientY }, opener);
    };
    // Linux and macOS send the event while the button is down: releasing it over the new menu's
    // edge would dismiss it, so it opens on that release (as on boards).
    if (!event.buttons) return open(event.clientX, event.clientY);
    const button = event.button, since = Date.now();
    // A release lost outside the window doesn't open a stale menu later.
    window.addEventListener("pointerup", (up) => { if (up.button === button && Date.now() - since < 5000) setTimeout(() => open(up.clientX, up.clientY)); }, { once: true, capture: true });
  });
  document.addEventListener("keydown", (event) => {
    if (!(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = document.activeElement, card = target && cardAt(target);
    if (!card || target.matches(TEXT)) return;
    event.preventDefault();
    keyOpened = Date.now();
    const r = target.getBoundingClientRect();
    show(card, { x: r.left + Math.min(24, r.width / 2), y: r.bottom }, target);
  });
  // Touch: a long press opens the menu as the finger lifts, as in the document list; a long press then
  // a move is the view's drag (Kanban, Week board). Week's timed cards keep their hold to select.
  let hold = null, touched = 0, swallow = 0;
  document.addEventListener("pointerdown", (event) => {
    hold = null;
    swallow = 0; // a new press is a new tap: only the lift that ended the long press is swallowed
    if (event.pointerType !== "touch") return;
    touched = Date.now();
    const card = cardAt(event.target);
    if (!card || event.target.closest(`${TEXT}, [data-task-reorder], .task-reorder-handle, .calendar-timed-card, [data-calendar-dates]`)) return;
    hold = { card, pointer: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), target: event.target };
  }, true);
  document.addEventListener("pointermove", (event) => {
    if (hold?.pointer === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 8) hold = null;
  }, true);
  document.addEventListener("pointercancel", () => { hold = null; }, true);
  document.addEventListener("pointerup", (event) => {
    const held = hold?.pointer === event.pointerId && performance.now() - hold.at >= 500 && hold;
    hold = null;
    if (event.pointerType === "touch") touched = Date.now();
    if (!held || !held.card.el.isConnected) return;
    swallow = Date.now();
    setTimeout(() => show(held.card, { x: held.x, y: held.y }, focusable(held.card, held.target)));
  }, true);
  // The tap that ends a long press neither opens the card nor its field, nor runs the menu row that
  // opened under the finger: the menu may cover the point it was opened at.
  window.addEventListener("click", (event) => {
    if (Date.now() - swallow > 700) return;
    swallow = 0;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  return menu;
}
