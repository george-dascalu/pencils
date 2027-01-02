// The cards with no date, in a list that floats over the days of each layout (owner choice, F0.25-19, F0.25-25). It is a part
// of the calendar's page, and it stays open while the days move and while cards go to them. Its head moves it and its corner
// changes its size; calendar.css keeps it inside the page, so a smaller page needs no new place. calendar.js drags its rows.
import { calendarFilterDefaults } from "./calendar-create-model.js";
import { fieldOn } from "./card-fields.js";
import { cardTile } from "./card-tile.js";
import { focusOnOpen } from "./open-focus.js";
import { closePopup } from "./popup-motion.js";
import { configOf, newCardProject, NO_NEW_CARDS } from "./source-join.js";
import { sourceReadOnly } from "./source-model.js";
import { taskColorAttributes } from "./task-colors.js";
import { priorityLabel, priorityOptions } from "./task-priority.js";
import { contextualPopoverSelector } from "./toolbar-scroll.js";
import { keepsWork } from "./unsent-work.js";
import { randomUUID } from "./uuid.js";

const SORTS = [["priority", "Priority", "flag"], ["title", "Name", "case-sensitive"], ["created", "Newest first", "clock"]];
const ORDER = {
  priority: (a, b) => priorityOptions.indexOf(a.priority || "none") - priorityOptions.indexOf(b.priority || "none"),
  title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
  created: (a, b) => String(b.created ?? "").localeCompare(String(a.created ?? "")),
};

// `iconSelect` and `name`, a card's title as HTML, are those of the calendar. `note` says if a card type is hidden.
export function unscheduledList(ctx, iconSelect, name, note) {
  const { state, esc, icon, storage } = ctx;
  let open = false, cards = [], project = null, sort = storage.get("calendar-unscheduled-sort", "priority");
  let query = null, title = "", request = null, busy = false; // the search while it is open, and the card of the last line
  let box = storage.get("calendar-unscheduled-box") || {}, moving = null;
  keepsWork(() => busy || !!title.trim());
  const panel = () => document.querySelector(".calendar-unscheduled:not([data-popup-closing])");
  const button = () => document.querySelector("[data-calendar-unscheduled]");
  const place = () => ["x", "y", "w", "h"].filter((key) => Number.isFinite(box[key])).map((key) => `--${key}:${box[key]}px`).join(";");

  function row(t) {
    const config = configOf(state.config, t), priority = t.priority || "none";
    const mark = fieldOn(config, "priority") ? `<span class="calendar-unscheduled-mark" ${taskColorAttributes(state, "priority", priority)} title="Priority: ${esc(priorityLabel(priority))}">${icon(`priority-${priority}`)}<span class="sr-only">${esc(priorityLabel(priority))} priority</span></span>` : "<span></span>";
    return cardTile(state.config, t, "div", "agenda-row calendar-plan-row", `data-calendar-card="${esc(t.id)}"`, `<button type="button" class="agenda-task" data-action="task-open" data-id="${esc(t.id)}" title="${esc(t.title)}"><span>${name(t)}</span></button>${mark}<button type="button" class="icon-button calendar-dates" data-calendar-dates="${esc(t.id)}" aria-label="Edit dates for ${esc(t.title)}" title="Set dates" aria-haspopup="dialog" aria-expanded="false"${sourceReadOnly(t, "due") ? " disabled" : ""}>${icon("calendar")}<span></span></button>`); // a drag writes its time in the empty part
  }
  const sorts = () => SORTS.filter(([key]) => key !== "priority" || fieldOn(state.config, "priority"));
  const sorted = () => sorts().some(([key]) => key === sort) ? sort : "title";
  function rows() {
    const words = (query ?? "").trim().toLowerCase(), found = cards.filter((t) => `${t.key ?? ""} ${t.title}`.toLowerCase().includes(words)).sort(ORDER[sorted()]);
    return found.map(row).join("") || `<p class="field-hint">${cards.length ? "No card has this text." : `All cards that match are scheduled.${note()}`}</p>`;
  }
  // The calendar calls this at each draw, also while the list is closed.
  function html(undated) {
    cards = undated;
    if (project !== state.project.id) { project = state.project.id; query = null; title = ""; request = null; }
    if (!open) return "";
    return `<section class="calendar-unscheduled" aria-labelledby="calendar-unscheduled-name" style="${place()}"><header><h2 id="calendar-unscheduled-name">Unscheduled <span>${cards.length}</span></h2><button type="button" id="calendar-unscheduled-find" class="icon-button" aria-label="Search" title="Search" aria-pressed="${query !== null}">${icon("search")}</button>${iconSelect("calendar-unscheduled-sort", "Sort", sorted(), sorts())}<button type="button" class="icon-button" data-calendar-unscheduled-close aria-label="Close Unscheduled" title="Close Unscheduled">${icon("close")}</button></header>${query === null ? "" : `<input type="search" id="calendar-unscheduled-search" aria-label="Search cards with no date" placeholder="Find a card…" value="${esc(query)}">`}<div class="calendar-unscheduled-list" data-keep-scroll="calendar-unscheduled">${rows()}</div><footer><form data-calendar-unscheduled-add>${icon("plus")}<input id="calendar-unscheduled-title" name="title" aria-label="Add a card with no date" placeholder="Add a card…" value="${esc(title)}" maxlength="300" autocomplete="off" enterkeyhint="done"></form><button type="button" class="icon-button calendar-unscheduled-size" aria-label="Resize Unscheduled" title="Drag to change the size. The arrow keys change it too, and Alt and the arrow keys move the list."><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 9 9 20M20 15l-5 5"/></svg></button></footer></section>`;
  }
  function draw() { panel().outerHTML = html(cards); }
  function find(on) {
    query = on ? "" : null;
    draw();
    document.getElementById(on ? "calendar-unscheduled-search" : "calendar-unscheduled-find").focus({ preventScroll: true });
  }
  function close() {
    const el = panel();
    if (!el) return;
    open = false; query = null;
    button()?.setAttribute("aria-expanded", "false");
    closePopup(el, () => el.remove());
    button()?.focus({ preventScroll: true });
  }
  function toggle() {
    if (open) return close();
    const page = document.getElementById("view-content");
    open = true;
    box = storage.get("calendar-unscheduled-box") || box; // a second tab can have a new place
    // Its first place is below its button.
    box.x ??= Math.round(button().getBoundingClientRect().left - page.getBoundingClientRect().left);
    page.insertAdjacentHTML("beforeend", html(cards));
    panel().dataset.opening = "";
    button().setAttribute("aria-expanded", "true");
    focusOnOpen(panel().querySelector("button"));
  }
  async function add(form) {
    const typed = form.elements.title.value.trim(), defaults = calendarFilterDefaults(state), target = state.data_sources ? newCardProject(state, defaults) : null;
    if (!typed || busy) return;
    if (target === "") return ctx.toast(NO_NEW_CARDS, true);
    const shown = project;
    busy = true;
    // The same name again after a lost answer is the same card.
    if (request?.title !== typed) request = { title: typed, id: randomUUID() };
    try {
      const created = await ctx.api(ctx.route("tasks"), { method: "POST", body: { ...defaults, title: typed, creation_request: request.id, ...(target && { project: target }) } });
      if (shown !== project) return;
      if (title.trim() === typed) title = "";
      request = null; query = null;
      const fresh = await ctx.refresh().then(() => true, (error) => ctx.toast(error.message, true));
      const field = document.getElementById("calendar-unscheduled-title");
      if (field) field.value = title;
      if (!reveal(created.id) && fresh === true && panel()) ctx.toast(`“${typed}” is added. The search or the filters hide it.`);
      const said = document.querySelector("[data-calendar-announcement]");
      if (said) said.textContent = `${typed} added to Unscheduled.`;
    } catch (error) { ctx.toast(error.message, true); }
    finally { busy = false; }
  }
  // The place of the list on the page as it is now, and the largest size that it can have there.
  function measure() {
    box = storage.get("calendar-unscheduled-box") || box; // the list can be open in a second tab too
    const el = panel(), r = el.getBoundingClientRect(), page = el.parentElement.getBoundingClientRect(), x = r.left - page.left, y = r.top - page.top;
    return { from: { x, y, w: r.width, h: r.height }, most: { w: page.width - 8 - x, h: page.height - (parseFloat(getComputedStyle(el).getPropertyValue("--below")) || 0) - 8 - y } };
  }
  function change({ from, most }, resize, dx, dy) {
    Object.assign(box, resize ? { ...from, w: Math.min(most.w, from.w + dx), h: Math.min(most.h, from.h + dy) } : { x: from.x + dx, y: from.y + dy });
    panel()?.setAttribute("style", place());
  }
  const keep = () => storage.set("calendar-unscheduled-box", box);
  document.addEventListener("pointerdown", (e) => {
    const resize = !!e.target.closest(".calendar-unscheduled-size"), part = resize ? e.target.closest(".calendar-unscheduled-size") : e.target.closest(".calendar-unscheduled > header");
    if (!part || e.button !== 0 || moving || (!resize && e.target.closest("button"))) return;
    e.preventDefault();
    moving = { pointer: e.pointerId, x: e.clientX, y: e.clientY, resize, ...measure() };
    part.setPointerCapture(e.pointerId);
  });
  const end = (e) => { if (moving?.pointer !== e.pointerId) return; moving = null; keep(); };
  // A redraw replaces the list, so a press that ended outside the page ends at the next move.
  document.addEventListener("pointermove", (e) => { if (moving?.pointer === e.pointerId) e.buttons ? change(moving, moving.resize, e.clientX - moving.x, e.clientY - moving.y) : end(e); });
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
  document.addEventListener("animationend", (e) => { if (e.animationName === "calendar-unscheduled-in") e.target.removeAttribute("data-opening"); });
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-calendar-unscheduled-close]")) close();
    else if (e.target.closest("#calendar-unscheduled-find")) find(query === null);
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "calendar-unscheduled-title") title = e.target.value;
    if (e.target.id !== "calendar-unscheduled-search") return;
    query = e.target.value;
    panel().querySelector(".calendar-unscheduled-list").innerHTML = rows();
  });
  document.addEventListener("change", (e) => {
    if (e.target.id !== "calendar-unscheduled-sort") return;
    sort = e.target.value; storage.set("calendar-unscheduled-sort", sort);
    draw();
    document.getElementById("calendar-unscheduled-sort-button").focus({ preventScroll: true });
  });
  document.addEventListener("submit", (e) => {
    if (!e.target.matches("[data-calendar-unscheduled-add]")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    void add(e.target);
  }, true);
  document.addEventListener("keydown", (e) => {
    // After a drop its card in the days has the focus, so Escape also works there, if nothing else is open.
    const free = e.key === "Escape" && (e.target === document.body || (e.target.closest?.("#view-content") && !e.target.closest("form, input, textarea, select"))) && !document.querySelector(`dialog[open], ${contextualPopoverSelector}, .select-menu[open]`);
    if (!open || e.defaultPrevented || e.isComposing || !(free || e.target.closest?.(".calendar-unscheduled, [data-calendar-unscheduled]"))) return;
    const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
    if (e.key === "Escape") e.target.id === "calendar-unscheduled-search" ? find(false) : close();
    else if (step && e.target.closest(".calendar-unscheduled-size")) { change(measure(), !e.altKey, ...step); keep(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  // Whether the list has the card, which then comes into view.
  function reveal(id) {
    const el = panel()?.querySelector(`[data-calendar-card="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "nearest" });
    return !!el;
  }
  // A card that gets a date leaves the list. The keyboard then goes to the row that takes its place.
  function after(id) {
    const dates = () => [...(panel()?.querySelectorAll("[data-calendar-dates]:not(:disabled)") ?? [])], at = dates().findIndex((el) => el.dataset.calendarDates === id);
    return () => { if (at >= 0 && document.activeElement === document.body) (dates()[at] ?? dates().at(-1) ?? panel()?.querySelector("button"))?.focus({ preventScroll: true }); };
  }
  return { html, toggle, after, reveal, get open() { return open; } };
}
