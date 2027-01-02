// The Week look of a tracker (F0.25-24): a plan with a place for each field on each day, such as the meals of a week. In a wide
// space the days are columns. In a narrow one, such as a phone or an open card, they are a list. One HTML has both (tracker.css).
// A change shows at once and goes to the server after the one before it, so a person can fill a week without a wait.
import { addDays, byDay, cellText, changeLog, copyWeek, periodStart, readEntries, readFields, suggestions } from "./tracker-model.js";
import { resolveCard, resolveDocument } from "./document-model.js";
import { positionPopover } from "./popover-position.js";
import { dragCancels } from "./drag-cancel.js";
import { localDate } from "./task-visibility.js";
import { formatDay } from "./format-date.js";
import { isWeekend } from "./timeline-dates.js";
import { keepsWork } from "./unsent-work.js";
import { typeIcon } from "./task-types.js";
import { morphHTML } from "./morph.js";
import { keepScroll } from "./keep-scroll.js";

const LINK = /(\[\[[^\]\n]+\]\])/, SHOWN = 6; // how many earlier meals the list has
const words = (day, options) => new Date(`${day}T12:00`).toLocaleDateString(undefined, options);
const fieldsOf = (card) => readFields(card.log, "week");

export function weekPlans(ctx) {
  const { state, esc, icon, api, route, task, toast, refresh, flushTask, taskDialog, openCard, unreadHTML } = ctx;
  const weeks = new Map(), earlier = new Set(), waiting = new Map(), stale = new Map(); // by card: its Monday, if it shows the days before today, its changes on their way, a form with the text from before
  let edit = null, menu = null, active = -1, drag = null, last = Promise.resolve(), told = null;
  const unsent = () => [...waiting.values()].some((sets) => sets.length) || (!!edit && typed(edit) !== edit.from);
  keepsWork(unsent);
  window.addEventListener("beforeunload", (event) => { if (unsent()) event.preventDefault(); });

  const weekOf = (id) => weeks.get(id) || periodStart(localDate(), "week");
  const bodyOf = (card) => (waiting.get(card.id) || []).reduce((body, set) => { try { return changeLog(body, { set }, fieldsOf(card)); } catch { return body; } }, card.body || "");
  const entriesOf = (card) => readEntries(bodyOf(card), fieldsOf(card)).entries;
  const textIn = (card, day, field) => cellText(byDay(entriesOf(card)).get(day) || [], field);
  // A link opens its recipe. The name of a link that leads to nothing is only words.
  const plain = (text) => text.replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1");
  const linkHTML = (raw) => {
    const target = raw.slice(2, -2), card = resolveCard(target, state.tasks), to = card || resolveDocument(target, state.documents || []);
    return to ? `<button type="button" class="text-link" data-action="note-open"${card ? "" : ' data-kind="document"'} data-id="${esc(to.id)}" data-project="${esc(to.project || state.project.id)}">${esc(plain(raw))}</button>` : esc(plain(raw));
  };

  function inner(card, inCard) {
    const fields = fieldsOf(card), today = localDate(), now = periodStart(today, "week"), week = weekOf(card.id), { entries, unread } = readEntries(bodyOf(card), fields), days = byDay(entries), all = earlier.has(card.id);
    const button = (name, glyph, title) => `<button type="button" class="icon-button" data-week-do="${name}" aria-label="${title}" title="${title}">${icon(glyph)}</button>`;
    const place = (day, field, i) => {
      const text = cellText(days.get(day) || [], field), html = text.split(LINK).map((part, n) => (n % 2 ? linkHTML(part) : esc(part))).join("");
      return `<div class="week-cell" id="${inCard ? "card" : "plan"}-${esc(card.id)}-${day}-${i}" data-day="${day}" data-field="${esc(field.name)}"${text ? "" : " data-empty"}><span class="week-name" aria-hidden="true">${esc(field.name)}</span><button type="button" class="week-open" data-week-do="open" aria-label="${esc(`${field.name}, ${words(day, { weekday: "long", day: "numeric", month: "long" })}: ${plain(text) || "empty"}`)}"></button><span class="week-text"${html.includes("<button") ? "" : ' aria-hidden="true"'}>${html || icon("plus")}</span></div>`;
    };
    return `<header>${inCard ? "" : `<button type="button" class="week-title" data-action="task-open" data-id="${esc(card.id)}" title="Open the card">${typeIcon(icon, state.config, card.type)}<span>${esc(card.title)}</span></button>`}
        <div class="week-period">${button("before", "chevron-left", "Previous week")}<strong aria-live="polite">${esc(`${formatDay(week)} – ${formatDay(addDays(week, 6))}`)}</strong>${button("after", "chevron-right", "Next week")}${week === now ? "" : '<button type="button" class="button small" data-week-do="now">This week</button>'}</div>
        ${inCard ? `<button type="button" class="icon-button" data-tracker="edit" aria-label="Change this tracker" title="Change this tracker">${icon("settings")}</button>` : ""}</header>
      ${week === now && today > week ? `<button type="button" class="text-link week-earlier" data-week-do="earlier" aria-expanded="${all}">${all ? "Hide the days before today" : "Show the days before today"}</button>` : ""}
      <div class="week-days"${all || week !== now ? " data-all" : ""} style="--week-fields:${fields.length}"><div class="week-names" aria-hidden="true"><span></span>${fields.map(({ name }) => `<span>${esc(name)}</span>`).join("")}</div>${Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((day) => `<div role="group" aria-label="${esc(words(day, { weekday: "long", day: "numeric", month: "long" }))}" class="week-day${day === today ? " today" : ""}${day < today ? " past" : ""}${isWeekend(day) ? " weekend" : ""}"><div class="week-head"><span class="week-long">${esc(words(day, { weekday: "long", day: "numeric", month: "short" }))}</span><span class="week-short">${esc(words(day, { weekday: "short" }))}<b>${Number(day.slice(-2))}</b></span></div>${fields.map((field, i) => place(day, field, i)).join("")}</div>`).join("")}</div>
      ${copyWeek(entries, fields, week, today).length ? `<button type="button" class="button week-copy" data-week-do="copy">${icon("copy")}Copy last week</button>` : ""}${inCard ? unreadHTML(unread) : ""}`;
  }
  const html = (card, inCard = false) => `<section class="tracker-week${inCard ? " tracker" : ""}" data-tracker-card="${esc(card.id)}" data-week aria-label="${esc(inCard ? "Week" : card.title)}">${inner(card, inCard)}</section>`;
  const sections = (id) => [...document.querySelectorAll(`[data-week][data-tracker-card="${CSS.escape(id)}"]`)];
  // The place where a person types now keeps its field, so a phone keeps its keyboard.
  function draw(id) {
    const card = task(id);
    if (card) for (const section of sections(id)) morphHTML(section, inner(card, !!section.closest(".task-dialog")), [".week-cell.editing"]);
  }

  // The form of an open card has the text from before the change. It comes again when the last change is there, and nobody types in the text until then.
  const hold = (id) => { if (openCard(id)) document.querySelector("#task-form .task-description")?.setAttribute("inert", ""); };
  async function settle(id) {
    const ready = () => edit?.card !== id && !waiting.get(id)?.length && openCard(id);
    if (!openCard(id) && !waiting.get(id)?.length) stale.delete(id);
    if (!ready()) return;
    const form = document.querySelector("#task-form"), at = document.activeElement;
    if (!stale.has(id)) return form.querySelector(".task-description")?.removeAttribute("inert");
    if (form.contains(at) && at.matches("input, textarea, select, [contenteditable]") && !at.closest("[data-week]")) return; // the card waits for the words that a person types in another field
    if ([...document.querySelectorAll(".task-comments-panel :is(textarea, [contenteditable=true])")].some((el) => (el.value ?? el.textContent).trim())) { // and for a comment that is not sent
      if (!stale.get(id)) toast("The text of the card shows the new meal after you send or remove your comment.");
      return void stale.set(id, true);
    }
    if (!(await flushTask()) || !ready() || !stale.delete(id)) return;
    const place = document.activeElement?.closest(".task-dialog .week-cell")?.id, restoreScroll = keepScroll(document);
    taskDialog(id, {}, true);
    restoreScroll();
    if (place) document.getElementById(place)?.querySelector(".week-open").focus({ preventScroll: true });
  }
  document.addEventListener("focusout", () => { if (stale.size) setTimeout(() => [...stale.keys()].forEach((id) => void settle(id))); });
  const logURL = (id) => `${route("tasks", id)}/log`; // with the project of now: the page can show another one when the change goes
  const lost = (set) => `Not saved: ${set.map(({ day, field, to }) => `${field}, ${formatDay(day)}: ${to ? plain(to) : "empty"}`).slice(0, 3).join("; ")}`;
  const back = (set) => set.map((one) => ({ ...one, from: one.to || "", to: one.from || "" })).reverse();
  // `say` is a message with Undo. A change that cannot be saved comes back to the person, who can send it again.
  function change(id, set, say = "", url = logURL(id)) {
    waiting.set(id, [...(waiting.get(id) || []), set]);
    if (!stale.has(id)) stale.set(id, false); // true: the person knows why the text waits
    hold(id);
    draw(id);
    last = last.then(async () => {
      try {
        hold(id); // a card that opened after the change
        if (openCard(id) && !(await flushTask())) throw new Error("The text of this card is not saved yet. Save it, and then try again.");
        const sent = task(id)?.revision, saved = await api(url, { method: "POST", body: { set } }), card = task(id);
        if (card && (card.revision === sent || !(saved.updated < card.updated))) Object.assign(card, saved); // a live refresh can bring a newer one before this answer
        if (say) { told?.(); told = toast(say, false, false, { label: "Undo", run: () => change(id, back(set), "", url) }); }
      } catch (error) {
        const words = `${error.message} ${lost(set)}`;
        if (error.status === 409) { toast(words, true, true); await refresh(true, () => !edit).catch(() => {}); }
        else toast(words, true, true, { label: "Try again", run: () => change(id, set, say, url) });
      }
      waiting.set(id, (waiting.get(id) || []).filter((one) => one !== set));
      draw(id);
      void settle(id);
    });
  }

  function closeMenu() { menu?.remove(); menu = null; active = -1; edit?.input.setAttribute("aria-expanded", "false"); edit?.input.removeAttribute("aria-activedescendant"); }
  const placeMenu = () => { if (menu && edit) positionPopover(menu, edit.input.getBoundingClientRect(), { width: Math.max(220, edit.input.offsetWidth), maxHeight: 280 }); };
  function showMenu() {
    const card = task(edit.card), fields = fieldsOf(card), { input } = edit, field = fields.find(({ name }) => name === edit.field), list = suggestions(entriesOf(card), field, input.value === edit.from ? "" : input.value, fields).filter(({ text }) => text !== input.value).slice(0, SHOWN);
    if (!list.length) return closeMenu();
    if (!menu) {
      menu = document.createElement("div");
      menu.className = "select-menu week-menu";
      menu.id = "week-menu";
      menu.setAttribute("popover", "manual");
      menu.setAttribute("role", "listbox");
      menu.setAttribute("aria-label", `${field.name} from before`);
      (input.closest("dialog") || document.body).append(menu);
      menu.showPopover();
      input.setAttribute("aria-expanded", "true");
    }
    active = -1;
    input.removeAttribute("aria-activedescendant");
    menu.innerHTML = list.map(({ text, count }, i) => `<button type="button" role="option" tabindex="-1" id="week-option-${i}" data-text="${esc(text)}" aria-selected="false"><span>${esc(plain(text))}</span>${count ? `<small>${count === 1 ? "1 time" : `${count} times`}</small>` : ""}</button>`).join("");
    placeMenu();
  }
  const typed = ({ input }) => input.value.trim().replace(/\s+/g, " ");
  // True if the edit can end. Words that cannot be a line stay in the field, and a message says why. Words with no place any more are named there.
  function good(one) {
    const card = task(one.card) || one.record, set = [{ day: one.day, field: one.field, from: one.from, to: typed(one) }];
    if (typed(one) === one.from) return true;
    try { changeLog(bodyOf(card), { set }, fieldsOf(card)); return true; }
    catch (error) {
      if (!error.gone && one.input.isConnected) { toast(error.message, true); return false; }
      toast(`${error.message} ${lost(set)}`, true, true);
      one.input.value = one.from;
      return true;
    }
  }
  // Ends the edit of `one`, which can be the place before the one where a person types now.
  function end(one, save = true) {
    const to = save ? typed(one) : one.from;
    if (edit === one) { closeMenu(); edit = null; away.disconnect(); }
    one.cell.classList.remove("editing");
    one.input.remove();
    if (to !== one.from) change(one.card, [{ day: one.day, field: one.field, from: one.from, to }], to ? "" : `${one.field}, ${formatDay(one.day)} is empty.`, one.url);
    else { draw(one.card); void settle(one.card); }
  }
  // Another view, a closed card or Back takes the field away, and only Chromium tells it with an event.
  const leave = () => { if (edit && good(edit)) end(edit); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) leave(); }); // a phone can close the app without a word
  const away = new MutationObserver(() => { if (edit && !edit.input.isConnected) leave(); });
  function open(cell) {
    const before = edit, section = cell.closest("[data-week]"), id = section.dataset.trackerCard, { day, field } = cell.dataset, one = fieldsOf(task(id)).find(({ name }) => name === field);
    if (before && !good(before)) return before.input.focus();
    closeMenu();
    const input = document.createElement("input"), from = textIn(task(id), day, one);
    for (const [name, value] of Object.entries({ class: "week-input", value: from, maxlength: 300, autocomplete: "off", enterkeyhint: from ? "done" : "next", role: "combobox", "aria-autocomplete": "list", "aria-controls": "week-menu", "aria-expanded": "false", "aria-label": cell.querySelector(".week-open").getAttribute("aria-label").replace(/: .*/, "") })) input.setAttribute(name, value);
    edit = { card: id, record: task(id), url: logURL(id), day, field, from, input, cell };
    away.observe(document.body, { childList: true, subtree: true });
    cell.classList.add("editing");
    cell.append(input);
    hold(id);
    input.focus(); // it scrolls into view, and before the old field goes, so a phone keeps its keyboard
    input.select();
    if (before) end(before);
    showMenu();
  }
  // Enter in an empty place opens the next empty one, so a person fills a week in one go. Elsewhere it ends the edit.
  function enter() {
    const one = edit;
    if (!good(one)) return;
    const cells = [...one.cell.closest("[data-week]")?.querySelectorAll(".week-cell") || []], next = !one.from && one.input.value.trim() && cells.slice(cells.indexOf(one.cell) + 1).find((cell) => "empty" in cell.dataset && cell.getClientRects().length);
    if (next) return open(next);
    const { id } = one.cell;
    end(one);
    document.getElementById(id)?.querySelector(".week-open").focus({ preventScroll: true });
  }
  function mark(step) {
    const options = [...menu.children];
    active = (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length;
    options.forEach((option, i) => option.setAttribute("aria-selected", String(i === active)));
    options[active].scrollIntoView({ block: "nearest" });
    edit.input.setAttribute("aria-activedescendant", options[active].id);
  }
  const take = (option) => { edit.input.value = option.dataset.text; enter(); };

  document.addEventListener("click", (event) => {
    const option = event.target.closest?.(".week-menu [role=option]");
    if (option && edit) return take(option);
    const el = event.target.closest?.("[data-week-do]"), section = el?.closest("[data-week]"), id = section?.dataset.trackerCard, card = id && task(id);
    if (!card) return;
    const { weekDo } = el.dataset;
    if (weekDo === "open") return open(el.closest(".week-cell"));
    if (edit) { if (!good(edit)) return; end(edit); }
    if (weekDo === "copy") {
      const set = copyWeek(entriesOf(card), fieldsOf(card), weekOf(id), localDate());
      if (set.length) change(id, set, `${set.length === 1 ? "1 place is" : `${set.length} places are`} filled from last week.`);
    } else if (weekDo === "earlier") earlier.has(id) ? earlier.delete(id) : earlier.add(id);
    else if (weekDo === "now") weeks.delete(id);
    else weeks.set(id, addDays(weekOf(id), weekDo === "before" ? -7 : 7));
    draw(id);
  });
  // The field is no part of the card form, which saves each change that it sees.
  for (const type of ["input", "change"]) document.addEventListener(type, (event) => {
    if (!event.target.matches?.(".week-input")) return;
    event.stopPropagation();
    if (type === "input" && edit) showMenu();
  }, true);
  document.addEventListener("keydown", (event) => {
    if (!edit || event.target !== edit.input || event.isComposing || event.keyCode === 229) return; // an input method for Japanese, in Safari
    if (event.key === "Enter") { event.preventDefault(); if (menu && active >= 0) take(menu.children[active]); else enter(); }
    else if (["ArrowDown", "ArrowUp"].includes(event.key) && menu) { event.preventDefault(); mark(event.key === "ArrowDown" ? 1 : -1); }
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      const { id } = edit.cell;
      end(edit, false);
      document.getElementById(id)?.querySelector(".week-open").focus({ preventScroll: true });
    }
  }, true);
  document.addEventListener("mousedown", (event) => { if (event.target.closest?.(".week-menu")) event.preventDefault(); });
  document.addEventListener("focusout", (event) => { if (event.target === edit?.input) leave(); });
  document.addEventListener("scroll", placeMenu, true);
  window.addEventListener("resize", placeMenu);
  window.visualViewport?.addEventListener("resize", placeMenu);

  // A drag moves a meal to another place, or changes two of them. A finger holds the meal first, because a swipe scrolls the page.
  // It is there before the touch, or the browser scrolls and takes the finger away.
  document.addEventListener("touchmove", (event) => { if (drag?.active && event.cancelable) event.preventDefault(); }, { capture: true, passive: false });
  function finish(drop) {
    const one = drag;
    if (!one) return;
    drag = null;
    clearTimeout(one.hold);
    cancelAnimationFrame(one.frame);
    one.ghost?.remove();
    for (const cell of document.querySelectorAll(".week-cell:is(.week-source, .week-target)")) cell.classList.remove("week-source", "week-target");
    if (!one.active) return;
    state.taskReordering = false;
    addEventListener("click", (event) => { event.preventDefault(); event.stopImmediatePropagation(); }, { capture: true, once: true, signal: AbortSignal.timeout(50) }); // the end of a drag is no press
    const card = task(one.id), to = drop && one.target?.dataset;
    if (!card || !to) return;
    const fields = fieldsOf(card), now = ({ day, field }) => textIn(card, day, fields.find(({ name }) => name === field)), from = one.cell.dataset, here = now(from), there = now(to);
    const set = [{ day: to.day, field: to.field, from: there, to: here }, { day: from.day, field: from.field, from: here, to: there }];
    try { changeLog(bodyOf(card), { set }, fields); } catch (error) { return void toast(error.message, true); }
    change(one.id, set, `${plain(here)} is in ${to.field}, ${formatDay(to.day)}.`);
  }
  function paint() {
    const { x, y, ghost, cell } = drag, target = document.elementFromPoint(x, y)?.closest(".week-cell"), found = target !== cell && target?.closest("[data-week]") === cell.closest("[data-week]") ? target : null;
    Object.assign(ghost.style, { left: `${Math.max(8, Math.min(innerWidth - ghost.offsetWidth - 8, x - 20))}px`, top: `${Math.max(8, y - ghost.offsetHeight - 8)}px` });
    if (drag.target !== found) { drag.target?.classList.remove("week-target"); found?.classList.add("week-target"); drag.target = found; }
  }
  // Near the top and the bottom of the page the days scroll, so a meal can go to a day that is out of view.
  function tick() {
    if (!drag?.active) return;
    const edge = 70, { y, scroller } = drag, box = scroller.getBoundingClientRect(), top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom);
    scroller.scrollTop += y < top + edge ? -8 : y > bottom - edge ? 8 : 0;
    paint();
    drag.frame = requestAnimationFrame(tick);
  }
  function start() {
    const { cell } = drag;
    drag.active = state.taskReordering = true; // no redraw from another device during the drag
    for (let el = cell.parentElement; el; el = el.parentElement) if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) { drag.scroller = el; break; }
    drag.scroller ||= document.scrollingElement;
    drag.ghost = document.createElement("div");
    drag.ghost.className = "drag-ghost week-ghost";
    drag.ghost.setAttribute("aria-hidden", "true");
    drag.ghost.textContent = cell.querySelector(".week-text").textContent;
    (cell.closest("dialog") || document.body).append(drag.ghost);
    cell.classList.add("week-source");
    tick();
  }
  document.addEventListener("pointerdown", (event) => {
    if (drag) return finish(false); // a second finger
    const cell = event.target.closest?.(".week-cell:not([data-empty], .editing)");
    if (!cell || event.button !== 0 || edit) return;
    const finger = event.pointerType === "touch";
    drag = { cell, id: cell.closest("[data-week]").dataset.trackerCard, pointer: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, armed: !finger };
    if (finger) drag.hold = setTimeout(() => {
      drag.armed = true;
      navigator.vibrate?.(10);
      start();
    }, 350);
  });
  document.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    Object.assign(drag, { x: event.clientX, y: event.clientY });
    const far = Math.hypot(drag.x - drag.startX, drag.y - drag.startY);
    if (!drag.armed) { if (far > 8) finish(false); return; }
    if (!drag.active && far >= 6) start();
    if (drag.active) { event.preventDefault(); paint(); }
  });
  document.addEventListener("pointerup", (event) => { if (drag?.pointer === event.pointerId) finish(true); });
  document.addEventListener("contextmenu", (event) => { if (drag?.active) event.preventDefault(); }, true); // a long press on Android
  dragCancels(() => (drag ? drag.pointer : null), () => finish(false));
  return { html, draw, busy: () => !!edit };
}
