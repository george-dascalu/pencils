import { cardTile } from "./card-tile.js";
import { calendarNow } from './calendar-now.js';
import { calendarEventControls } from './calendar-event-controls.js';
import { readOnlyCard, sourceReadOnly } from "./source-model.js";
import { calendarDaysHTML, calendarHoursHTML, calendarHourSelection, hoursTop } from "./calendar-hours.js";
import { repeatLabel, repeatMarkHTML } from "./task-time-fields.js";
import { calendarZoom } from "./calendar-zoom.js";
import { timedCard, calendarTimeMove, calendarTimeSelection, calendarTimeResize, calendarTimeStep, hourlySegments, minuteTime, timeMinutes, DAYPARTS, daypart, daypartChange } from "./calendar-time.js";
import { anchoredPanel } from "./anchored-panel.js";
import { mainWidth } from "./layout-width.js";
import { calendarRange, clearSchedule, calendarDateChange, calendarWeeks, isoWeek, agendaGroups, AGENDA_RANGES, agendaRange, shiftAgendaRange } from "./calendar-model.js";
import { naturalGroups, inGroup, groupPreference, orderGroups, groupReorderHandle, weekBoardGroups } from "./task-group-order.js";
import { groupedTaskPatch, orderTasks } from "./task-order-model.js";
import { projectPeople } from "./teams.js";
import { configOf, fromSource } from "./source-join.js";
import { fieldOn } from "./card-fields.js";
import { cardIdsRow } from "./card-ids.js";
import { priorityLabel } from "./task-priority.js";
import { isOpen, statusLabel } from "./workflow-model.js";
import { dateKey, shiftDate, stamp, DAY, weekStart, isWeekend } from "./timeline-dates.js";
import { localDate } from "./task-visibility.js";
import { taskColorDot, taskFieldColor } from "./task-colors.js";
import { taskDateEditor } from "./task-date-editor.js";
import { typeIcon } from "./task-types.js";
import { rangeChoicesHTML, rangeLabelHTML } from "./range-menu.js";
import { viewToolsButton } from "./view-tools.js";
import { slideMoves } from "./slide-moves.js";
import { backlogPosition, placeOnBoard, nextLayer } from "./calendar-backlog.js";
import { backlogArrangement } from "./calendar-arrange.js";
import { calendarCreate } from "./calendar-create.js";
import { calendarEvents } from "./calendar-events.js";
import { closePopup } from "./popup-motion.js";
import { stepIn } from "./motion.js";
import { snapTranslation, paintAlignmentGuides } from "./alignment-guides.js";
import { bottomBarTop } from "./popover-position.js";
import { liveMatch } from "./open-focus.js";
import { installAxisLockedScroll } from "./scroll-gestures.js";

export function calendarView(ctx) {
  const { state, esc, icon, storage, renderView, task, patchTask, toast } = ctx;
  const dateEditor = taskDateEditor(ctx);
  const unscheduled = anchoredPanel(ctx);
  const arrangement = backlogArrangement(ctx);
  const create = calendarCreate(ctx, showDay), outside = calendarEvents(ctx);
  const eventControls = calendarEventControls(state);
  calendarHourSelection(ctx, eventControls, create.startWeek);
  const now = calendarNow();
  const zoom = calendarZoom(ctx);
  let mode = storage.get("calendar-mode", mainWidth() <= 780 ? "agenda" : "month");
  let quick = storage.get("agenda-range", { day: "today", week: "this-week", month: "this-month" }[storage.get("agenda-period", "week")] || "this-week"), picked = null, anchor = localDate();
  // Days (F0.23-54, in place of Show weekends): Week and Week board show 1 or 3 days from the anchor, or
  // its week's 5 (Monday to Friday) or 7; Month and Agenda drop the weekend for 5.
  let dayCount = [1, 3, 5, 7].includes(storage.get("calendar-days")) ? storage.get("calendar-days") : storage.get("calendar-weekends", true) !== false ? 7 : 5;
  let weekends = dayCount !== 5, undated = [], shownTasks = [];
  // The Week board's Unscheduled board (F0.22-54) holds every card with no dates that isn't done.
  // Cards without a place there flow in turn by when they were made, so the view's sort doesn't move them.
  const backlogCards = () => state.tasks.filter(t => !calendarRange(t) && !t.archived && open(t)).sort((a, b) => String(a.created ?? "").localeCompare(String(b.created ?? "")) || a.id.localeCompare(b.id));
  const backlogKeys = 'aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"';
  // A card moved on the board goes above the others; one already on top stays at its layer.
  const topLayer = id => nextLayer(state.tasks.filter(t => t.id !== id));
  // The board's height, dragged from its head or set with Up and Down, kept in this browser; the
  // stylesheet keeps it to 70% of the view.
  const BACKLOG_MIN = 96, BACKLOG_MAX = 1200;
  const backlogFit = value => Math.round(Math.max(BACKLOG_MIN, Math.min(BACKLOG_MAX, Number(value) || 200)));
  let backlogHeight = backlogFit(storage.get("week-board-backlog-height", 200)), drawnFor = null, gridScroll = { key: "", y: 0 };
  const gridName = () => `${state.project?.id}|${mode}|${origin}`;
  // Shown, or closed to a floating button at the bottom left, kept in this browser.
  let backlogOpen = storage.get("week-board-backlog-open", true) !== false;
  const backlogToggle = () => `<button type="button" class="icon-button week-board-backlog-toggle" data-backlog-toggle aria-controls="week-board-backlog-board" aria-expanded="${backlogOpen}" aria-label="${backlogOpen ? "Hide" : "Show"} Unscheduled" title="${backlogOpen ? "Hide" : "Show"} Unscheduled">${icon("chevron")}<span class="week-board-dock-icon" aria-hidden="true">${icon("calendar-minus")}</span></button>`;
  document.addEventListener("animationend", e => { if (e.animationName === "week-board-dock-in") e.target.removeAttribute("data-opening"); });
  function setBacklogOpen(open) {
    backlogOpen = open; storage.set("week-board-backlog-open", open);
    const dock = document.querySelector(".week-board-backlog");
    dock?.toggleAttribute("data-closed", !open);
    dock?.removeAttribute("data-opening");
    const toggle = dock?.querySelector("[data-backlog-toggle]");
    if (toggle) toggle.outerHTML = backlogToggle();
  }
  // Planner (the Week board until F0.23-59; `weekBoard` and `week-board` in the code) rows: a card field
  // or tag, or one row for every card (Group by: F0.21-91).
  let boardRows = storage.get("week-board-rows", "assignee");
  const ROW_FIELDS = [["assignee", "Assignee", "person"], ["status", "Status", "status"], ["priority", "Priority", "flag"], ["type", "Card type", "task"], ["tags", "Tag", "tag"], ["daypart", "Time of day", "clock"], ["none", "No grouping", "list"]];
  const LAYOUTS = [["month", "Month", "calendar"], ["week", "Week", "clock"], ["board", "Planner", "table"], ["agenda", "Agenda", "list"]];
  const DAYS = [["1", "1 day", "days-1"], ["3", "3 days", "days-3"], ["5", "5 days (Mon–Fri)", "days-5"], ["7", "7 days", "days-7"]];
  const weekly = () => mode === "week" || mode === "board";
  // Week (F0.24-73) and Planner (F0.24-83) scroll sideways through the days. `slid`: the first day is the anchor itself, not the Monday of its week.
  let slid = false;
  const shownDays = () => weekly() && dayCount < 5 ? [...Array(dayCount)].map((_, i) => shiftDate(anchor, i))
    : [...Array(7)].map((_, i) => shiftDate(slid ? anchor : dateKey(weekStart(anchor)), i)).filter(day => weekends || !isWeekend(day));
  // Their grids also hold the days three weeks before and after the days in view.
  const runDays = () => {
    const days = shownDays(), from = shiftDate(days[0], -21), count = (stamp(days.at(-1)) - stamp(from)) / DAY + 22;
    return [...Array(count)].map((_, i) => shiftDate(from, i)).filter(day => weekends || !isWeekend(day));
  };
  // Keep the native values and shared menu behaviour; the button shows the chosen option's icon.
  const hiddenSelect = (id, label, value, options) => `<select id="${id}" class="sr-only" tabindex="-1" aria-hidden="true" aria-label="${label}">${options.map(([key, text, symbol]) => `<option value="${key}" data-icon="${symbol}" ${key === value ? "selected" : ""}>${text}</option>`).join("")}</select>`;
  const iconSelect = (id, label, value, options) => {
    const selected = options.find(([key]) => key === value), name = `${label}: ${selected[1]}`;
    return `<div class="calendar-icon-select"><span class="control-label">${label}</span>${hiddenSelect(id, label, value, options)}<button type="button" id="${id}-button" class="icon-button" data-calendar-select="${id}" aria-label="${name}" title="${name}" aria-haspopup="listbox" aria-expanded="false">${icon(selected[2])}</button></div>`;
  };
  // One menu for how the Calendar looks (F0.24-82): its layouts, then the days in view, then the card IDs.
  const layoutMenu = () => {
    const days = weekly() ? DAYS : DAYS.slice(2), count = String(weekly() ? dayCount : weekends ? 7 : 5), layout = LAYOUTS.find(([key]) => key === mode);
    const value = `${layout[1]}, ${days.find(([key]) => key === count)[1]}`, divider = '<span class="board-menu-divider" role="separator"></span>';
    const rows = (id, chosen, options) => options.map(([key, text, symbol]) => `<button type="button" data-calendar-choice="${id}" value="${key}" aria-pressed="${key === chosen}">${icon(symbol)}${text}</button>`).join("");
    return `<div class="calendar-icon-select">${hiddenSelect("calendar-mode", "Layout", mode, LAYOUTS)}${hiddenSelect("calendar-days", "Days", count, days)}<details class="board-menu" data-board-menu="calendar-layout" ${state.headerMenu === "calendar-layout" ? "open" : ""}><summary id="calendar-mode-button" class="icon-button" aria-label="Layout: ${value}" title="Layout: ${value}"><span class="control-label">Layout</span>${icon(layout[2])}</summary><div class="board-menu-panel" role="group" aria-label="Layout">${rows("calendar-mode", mode, LAYOUTS)}${divider}${rows("calendar-days", count, days)}${divider}${cardIdsRow(storage, icon)}</div></details></div>`;
  };
  // Times of day need both dates (F0.22-48).
  const rowOn = key => key === "none" || (key === "daypart" ? fieldOn(state.config, "start") && fieldOn(state.config, "due") : fieldOn(state.config, key));
  const rowField = () => ROW_FIELDS.some(([key]) => key === boardRows) && rowOn(boardRows) ? boardRows : "none";
  let drag = null, suppressUntil = 0, suppressId = "";
  // The Month or All day bar a finger lifted with a long press: only its date grips take a finger.
  let lifted = "", finger = false;
  const putDown = () => { lifted = ""; document.querySelectorAll("[data-calendar-lifted]").forEach(el => el.removeAttribute("data-calendar-lifted")); };
  // Month scrolls through whole months: a run of weeks around the anchor, extended near either end (F0.21-96).
  // `origin` is the day last chosen (heading arrows, picker, layout); scrolling only moves the anchor to another
  // month's 1st. `pinned` is a picked day's week, kept as the heading's month until the scroll leaves it.
  let span = null, recenter = true, scrollFrame = 0, origin = anchor, pinned = null, unplaced;
  const setAnchor = (day, pin = null) => { anchor = origin = day; slid = false; recenter = true; pinned = pin; fromStart(); };
  // The next draw starts from its usual place, also when it shows the same month or range.
  const fromStart = () => document.querySelector("#view-content > :is(.calendar-scroll, .calendar-agenda)")?.removeAttribute("data-keep-scroll");
  const monthSpan = day => {
    const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)) - 1, from = dateKey(Date.UTC(y, m - 3, 1));
    return { from, count: Math.ceil((stamp(dateKey(Date.UTC(y, m + 4, 1))) - weekStart(from)) / (7 * DAY)) };
  };
  const monthScroll = () => document.querySelector('.calendar-scroll:has(> .calendar[data-layout="month"])');
  const headBottom = sc => sc.querySelector(".calendar-weekdays").getBoundingClientRect().bottom;
  // The first week not scrolled under the weekday header, and how far below it that week starts.
  function monthPosition() {
    const sc = monthScroll(), top = sc && headBottom(sc), week = sc && [...sc.querySelectorAll(".calendar-week")].find(w => w.getBoundingClientRect().bottom > top + 1);
    return week ? { week: week.dataset.week, offset: week.getBoundingClientRect().top - top } : null;
  }
  function scrollToWeek(position) {
    const sc = monthScroll(), el = position && sc?.querySelector(`.calendar-week[data-week="${position.week}"]`);
    if (!el) return false;
    sc.scrollTop += el.getBoundingClientRect().top - headBottom(sc) - (position.offset || 0);
    return true;
  }
  const monthStartWeek = () => dateKey(weekStart(`${anchor.slice(0, 7)}-01`));
  // This month opens with the week of today in view: from the month's first week where that shows
  // it whole, or else from the week of today (a phone opened with today below the screen).
  function showTodayWeek() {
    const today = localDate(), week = dateKey(weekStart(today)), sc = monthScroll();
    if (pinned || anchor.slice(0, 7) !== today.slice(0, 7)) return;
    const el = sc?.querySelector(`.calendar-week[data-week="${week}"]`);
    if (el && el.getBoundingClientRect().bottom > Math.min(sc.getBoundingClientRect().bottom, bottomBarTop()) && scrollToWeek({ week })) pinned = week;
  }
  const format = (day, options = {}) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", ...options });
  // On a phone the words can take two lines: the break comes after the dash, not inside a date.
  const daysText = (from, to) => (from === to ? [format(from, { year: "numeric" })] : [format(from), format(to, { year: "numeric" })]).map(day => day.replaceAll(" ", "\u00a0")).join(" – ");
  const rangeLabel = t => { const r = calendarRange(t); return r ? `${r.start === r.end ? format(r.start) : `${format(r.start)} – ${format(r.end)}`}${timedCard(t) ? ` · ${t.start_time} – ${t.due_time}` : ""}` : "Set dates"; };
  const title = t => `${t.key ? `${t.key} ` : ""}${t.title}`;
  // The key apart, so the Card IDs button can hide it (F0.22-61).
  const titleHTML = t => `${t.key ? `<span class="card-key">${esc(t.key)}</span> ` : ""}${esc(t.title)}`;
  const open = t => isOpen(configOf(state.config, t), t);
  function dateButton(t) {
    return `<button type="button" class="button small calendar-dates" data-calendar-dates="${esc(t.id)}" aria-label="Edit dates for ${esc(t.title)}" aria-haspopup="dialog" aria-expanded="false"${sourceReadOnly(t, "due") ? " disabled" : ""}>${icon("calendar")}<span>${esc(rangeLabel(t))}</span></button>`;
  }
  function row(t, unscheduled = false) {
    if (t.data_source) return outside.tile(t, { className: "agenda-event", time: true });
    const grip = unscheduled && !sourceReadOnly(t,"due") ? `<button type="button" class="icon-button calendar-move" data-calendar-move aria-label="Schedule ${esc(t.title)}" title="Drag onto a day, or tap to set dates">${icon("drag")}</button>` : "";
    return cardTile(state.config, t, "div", `agenda-row ${grip ? "calendar-draggable-row" : ""}`, `data-calendar-card="${esc(t.id)}"`, `${grip}<button type="button" class="agenda-task" data-action="task-open" data-id="${esc(t.id)}" title="${esc(title(t))}">${taskColorDot(state, "status", t.status)}<span>${titleHTML(t)}</span></button>${unscheduled ? dateButton(t) : ctx.inlineTaskFields(t, "agenda-fields", rangeLabel(t))}`);
  }
  // A quick range on one side and dates on the other, like a dashboard's time picker.
  function rangePicker(agenda, heading) {
    const name = AGENDA_RANGES.find(([key]) => key === agenda.quick)?.[1] || heading;
    return `<details class="board-menu agenda-range-menu" data-board-menu="agenda-range"><summary class="button small range-trigger" aria-label="Agenda range: ${esc(name)}" title="Agenda range">${rangeLabelHTML(name, ctx)}</summary><div class="board-menu-panel agenda-range-panel range-panel">${rangeChoicesHTML({ name: "agenda", from: agenda.from, to: agenda.to, quick: agenda.quick, ranges: AGENDA_RANGES, esc })}</div></details>`;
  }
  document.addEventListener("click", e => {
    const choice = e.target.closest(".agenda-range-menu [data-range-quick]");
    if (!choice || state.view !== "calendar") return;
    quick = choice.dataset.rangeQuick; picked = null;
    storage.set("agenda-range", quick);
    renderView(true);
    document.querySelector(".agenda-range-menu > summary")?.focus({ preventScroll: true });
  });
  document.addEventListener("submit", e => {
    const form = e.target.closest('[data-range-form="agenda"]');
    if (!form) return;
    e.preventDefault();
    const range = agendaRange({ from: form.elements.from.value, to: form.elements.to.value }, localDate()), error = form.querySelector("[data-range-error]");
    if (range.quick) {
      error.textContent = "Choose a From date on or before the To date, at most a year apart.";
      error.hidden = false;
      form.elements.from.focus();
      return;
    }
    picked = { from: range.from, to: range.to };
    state.headerMenu = null;
    renderView(true);
    document.querySelector(".agenda-range-menu > summary")?.focus({ preventScroll: true });
  }, true);
  // The weekday over the day's number, with the month beside its first day.
  const dayHead = day => {
    const note = [day.endsWith("-01") && format(day, { day: undefined }), day === localDate() && "Today"].filter(Boolean).join(" · ");
    return `<time datetime="${day}"><span class="week-board-weekday">${esc(format(day, { weekday: "short", day: undefined, month: undefined }))}</span><span class="week-board-number">${Number(day.slice(-2))}</span>${note ? `<small>${esc(note)}</small>` : ""}</time>`;
  };
  // The days in view that the Planner's rows were last made for.
  let boardView = [], boardDrawn = null;
  // The cards of each day of the Planner's grid. A card that began before the days in view shows on the first of them, so
  // its place follows the scroll.
  function boardDays(items, days, view) {
    const groups = new Map(agendaGroups(items, view[0], view.at(-1), weekends)), near = new Set([...groups.values()].flat());
    for (const [day, list] of agendaGroups(items, days[0], days.at(-1), weekends)) if (!view.includes(day)) groups.set(day, list.filter(t => !near.has(t)));
    return groups;
  }
  // Days as columns and a row per value of the chosen field, for the days in view (`view`).
  function boardParts(days, view) {
    const field = rowField(), byDay = boardDays(shownTasks, days, view), placed = view.flatMap(day => byDay.get(day) || []), held = [...placed, ...create.boardDraft(view, field)];
    // The events of calendars have one row of their own, above the cards (F0.24-61).
    // In a long movement the days in view at its start can leave the grid, and their row stays until the days rest.
    const eventDays = boardDays(outside.between(days[0] < view[0] ? days[0] : view[0], days.at(-1) > view.at(-1) ? days.at(-1) : view.at(-1)), days, view);
    // A card without a priority has priority None; statuses no longer in the workflow keep a row.
    const value = t => field === "none" ? "" : field === "priority" ? t.priority || "none" : field === "daypart" ? daypart(t) : t[field] || "";
    const inRow = (t, row) => field === "tags" ? inGroup(t, field, row) : value(t) === row;
    // In the order the rows were dragged into, if they were (F0.22-47).
    const { order, dir } = groupPreference(storage, state.project.id, weekBoardGroups(field));
    const all = field === "none" ? [""] : orderGroups(field === "daypart" ? DAYPARTS.map(([key]) => key) : field === "tags" ? naturalGroups(field, held, state.config) : naturalGroups(field, held.map(t => ({ [field]: value(t) })), state.config, projectPeople(state).map(p => p.name)), order, dir);
    // The row for no value (Unassigned, No tag, No type) shows only while it holds a card (F0.22-29),
    // or is the only row, so an empty board still has cells to drop cards on.
    const rows = field === "daypart" ? all : all.filter(row => row || all.length === 1 || held.some(t => inRow(t, row)));
    if (field === "daypart") rows.unshift("");
    const name = value => field === "daypart" && !value ? "All day" : field === "status" ? statusLabel(state.config, value) : field === "priority" ? priorityLabel(value) : field === "tags" ? value || "No tag" : field === "daypart" ? DAYPARTS.find(([key]) => key === value)?.[1] : value ? ctx.label(value) : field === "type" ? "No type" : "Unassigned";
    // A cell lists its cards in time order: those without a time on that day first, in the order they
    // were put in, then the timed ones from the earliest start (F0.23-53).
    const startsAt = (t, day) => timedCard(t) && t.start === day ? t.start_time : "";
    const cards = (day, row) => (byDay.get(day) || []).filter(t => inRow(t, row)).sort((a, b) => startsAt(a, day).localeCompare(startsAt(b, day)));
    const inside = (day, row) => `${cards(day, row).map(t => boardCard(t, { cell: true })).join("")}${create.html(day, field, row, field === "none" ? "" : name(row))}`;
    const events = day => eventDays.get(day) || [], eventsInside = day => events(day).map(event => outside.tile(event, { time: true })).join("");
    const look = day => `${day === localDate() ? " today" : ""}${isWeekend(day) ? " weekend" : ""}`, ids = list => list.map(one => one.id).join(" ");
    // A cell out of view starts without its cards: `boardFill` puts them in.
    const drawn = (day, list, html) => view.includes(day) ? ` data-cards="${esc(ids(list(day)))}">${html(day)}</div>` : " inert data-far></div>";
    const cell = (day, row) => `<div class="week-board-cell${look(day)}" role="cell" data-calendar-date="${day}" data-week-board-value="${esc(row)}"${drawn(day, day => cards(day, row), day => inside(day, row))}`;
    return {
      head: day => `<div class="week-board-day-head${look(day)}"${view.includes(day) ? "" : " inert"} role="columnheader" data-calendar-date="${day}" aria-label="${esc(format(day, { weekday: "long", month: "long" }))}"${day === localDate() ? ' aria-current="date"' : ""}>${dayHead(day)}</div>`,
      empty: !placed.length,
      // The rows by their keys: one of the events, if the days in view have any, then one for each value.
      rows: new Map([...(view.some(day => events(day).length) ? [["events", {
        ids: day => ids(events(day)), inside: eventsInside, cell: day => `<div class="week-board-cell${look(day)}" role="cell" data-day="${day}"${drawn(day, events, eventsInside)}`,
        open: `<div class="week-board-row" role="row" data-row="events"><div class="week-board-row-head" role="rowheader">${field === "none" ? '<span class="sr-only">Events</span>' : "<span>Events</span>"}</div>`,
      }]] : []), ...rows.map(row => {
        const allDay = field === "daypart" && row === "";
        return [`row ${row}`, {
          ids: day => ids(cards(day, row)), inside: day => inside(day, row), cell: day => cell(day, row),
          open: `<div class="week-board-row${allDay ? " week-board-all-day" : ""}" role="row" data-row="row ${esc(row)}"${allDay ? "" : ` data-week-board-value="${esc(row)}"`}><div class="week-board-row-head" role="rowheader"${field === "none" ? "" : ` aria-label="${esc(name(row))}"`}>${field === "none" ? '<span class="sr-only">All cards</span>' : `${allDay ? "" : groupReorderHandle(row, name(row), esc)}<span>${esc(name(row))}</span>`}</div>`,
        }];
      })]),
    };
  }
  const boardRow = (row, days) => `${row.open}${days.map(row.cell).join("")}</div>`;
  const cellDay = el => el.dataset.calendarDate ?? el.dataset.day ?? "";
  // Gives a cell the cards of its day. Those that stay are the same elements.
  function boardCell(cell, row) {
    const day = cellDay(cell), ids = row.ids(day);
    if (cell.dataset.cards === ids) return;
    cell.dataset.cards = ids;
    const next = Object.assign(document.createElement("template"), { innerHTML: row.inside(day) }).content;
    const name = tile => tile.dataset.calendarCard ?? tile.querySelector("[data-calendar-event]")?.dataset.calendarEvent ?? "";
    keepChildren(cell, name, [...next.children].map(tile => [name(tile), () => tile.outerHTML]));
  }
  // After a draw, the days out of view get their cards in the next frames, the nearest first, so a save with some
  // hundred cards on the grid does not wait for all of them.
  function boardFill(sc) {
    const drawn = boardDrawn, days = weekColumns(sc).map(cellDay), first = days.indexOf(boardView[0]), last = first + boardView.length - 1, far = i => Math.max(first - i, i - last);
    const rows = [...sc.querySelectorAll(".week-board-row")].map(el => [drawn.rows.get(el.dataset.row), [...el.querySelectorAll(":scope > .week-board-cell")]]);
    const queue = days.map((_, i) => i).filter(i => far(i) > 0).sort((a, b) => far(a) - far(b));
    const step = () => {
      if (boardDrawn !== drawn || !sc.isConnected) return; // another draw, or the cells are full
      for (const end = performance.now() + 12; queue.length && performance.now() < end;) { const i = queue.shift(); for (const [row, cells] of rows) boardCell(cells[i], row); }
      if (queue.length) setTimeout(step);
    };
    requestAnimationFrame(() => setTimeout(step)); // after the first picture
  }
  // A card leaves its field box out when none of its fields shows (F0.22-64): in a cell the rows name
  // one, a project can turn the others off, and only dated cards on the Unscheduled board show the date.
  const boxed = (cell, dated) => ["assignee", "status", "priority"].some(f => fieldOn(state.config, f) && !(cell && f === rowField())) || (dated && ["start", "due"].some(f => fieldOn(state.config, f)));
  // A timed card in a day's cell shows its hours where the date would be (owner request, F0.23-9).
  const boardHours = (t, cell) => cell && timedCard(t) && fieldOn(state.config, "start") && fieldOn(state.config, "due") ? `${t.start_time} – ${t.due_time}` : "";
  const boardCard = (t, { keys = "", place = "", dated = false, cell = false } = {}, time = boardHours(t, cell)) => cardTile(state.config, t, "article", `week-board-card${dated ? " week-board-dated" : ""}${time ? " week-board-timed" : ""}`, `data-calendar-card="${esc(t.id)}" data-task-color="status" style="--task-field-color:${taskFieldColor(state, "status", t.status)}${place}"`, `<button type="button" class="week-board-title" data-action="task-open" data-id="${esc(t.id)}" title="${esc(title(t))}" ${keys}><span class="week-board-name"><span class="week-board-type" role="img" aria-label="${esc(ctx.label(t.type))}" title="${esc(ctx.label(t.type))}">${typeIcon(icon, state.config, t.type)}</span>${titleHTML(t)}</span></button>${boxed(cell, dated) || time || repeatLabel(t) ? ctx.inlineTaskFields(t, "week-board-fields", time || rangeLabel(t)) : ""}`);
  function weekBoard() {
    const field = rowField(), days = runDays(), view = boardView = shownDays(), parts = boardDrawn = boardParts(days, view);
    // The Unscheduled board (F0.22-54), docked under the week: the matching cards with no dates that
    // aren't done, each where it was put (in reading order for the keyboard), the rest flowing in turn.
    const shown = new Set(shownTasks.map(t => t.id)), dockCards = backlogCards().filter(t => shown.has(t.id));
    const at = new Map(dockCards.map(t => [t.id, backlogPosition(t.backlog)])), kept = dockCards.filter(t => at.get(t.id)).sort((a, b) => at.get(a.id).y - at.get(b.id).y || at.get(a.id).x - at.get(b.id).x);
    const far = axis => Math.max(0, ...kept.map(t => at.get(t.id)[axis])), flow = dockCards.filter(t => !at.get(t.id));
    // Nobody can put an issue of Jira in a place, so the issues stand below the cards that have one.
    const issues = kept.length ? flow.filter(readOnlyCard) : [], row = (cards, below = "") => cards.length ? `<div class="week-board-backlog-flow"${below}>${cards.map(t => boardCard(t, { keys: backlogKeys, dated: !!calendarRange(t) })).join("")}</div>` : "";
    const backlog = `<section class="week-board-backlog" aria-labelledby="week-board-backlog-title" style="height:${backlogHeight}px"${backlogOpen ? "" : " data-closed"}><div class="week-board-backlog-head"><h3 id="week-board-backlog-title">Unscheduled</h3><div class="week-board-backlog-resize" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Resize Unscheduled" aria-valuemin="${BACKLOG_MIN}" aria-valuemax="${BACKLOG_MAX}" aria-valuenow="${backlogHeight}" title="Drag, or press Up and Down, to resize"><span></span></div>${arrangement.buttons(dockCards.some(t => !readOnlyCard(t)))}${backlogToggle()}</div><div class="week-board-backlog-board" id="week-board-backlog-board"><div class="week-board-backlog-canvas" style="--backlog-right:${far("x")}px;--backlog-bottom:${far("y")}px">${arrangement.headings(dockCards)}${row(flow.filter(t => !issues.includes(t)))}${row(issues, ' style="padding-top:calc(var(--backlog-bottom) + 104px)"')}${kept.map(t => { const p = at.get(t.id); return boardCard(t, { keys: backlogKeys, dated: !!calendarRange(t), place: `;left:${p.x}px;top:${p.y}px;z-index:${p.z}` }); }).join("")}${flow.length || kept.length ? "" : '<p class="field-hint week-board-backlog-empty">Drop a card here to take it off the calendar.</p>'}</div></div></section>`;
    // A table to assistive technology: days are column headers, rows' names row headers. `boardSettled` changes it as the days in view change.
    return `<p class="field-hint week-board-empty"${parts.empty ? "" : " hidden"}>No cards scheduled this week.</p><div class="calendar-scroll week-board-scroll" role="region" aria-label="Planner" tabindex="0"><div class="week-board" role="table" aria-label="Planner" data-rows="${field}"${parts.rows.has("events") ? " data-events" : ""} style="--week-board-days:${view.length};--week-board-run:${days.length}"><div class="week-board-head-row" role="row"><div class="week-board-corner" role="columnheader"><span class="sr-only">${field === "none" ? "Cards" : esc(ROW_FIELDS.find(([key]) => key === field)[1])}</span></div>${days.map(parts.head).join("")}</div>${[...parts.rows.values()].map(row => boardRow(row, days)).join("")}</div></div>${backlog}`;
  }
  // A week in Month shows four rows of cards, and then each day says how many more it has. A fifth row
  // takes no more space than that, so it shows. `openWeeks` has the weeks that show all their cards, each
  // with the day that opened it. `dropped` is the last card a person moved: its week opens to show it.
  const MONTH_ROWS = 4, openWeeks = new Map();
  let dropped = null;
  const tall = week => mode === "month" && week.lanes > MONTH_ROWS + 1;
  const cut = week => tall(week) && !openWeeks.has(week.days[0]);
  const weekRows = week => cut(week) ? MONTH_ROWS + 1 : week.lanes + (tall(week) ? 1 : 0);
  function moreHTML(week) {
    if (!tall(week)) return "";
    if (!cut(week)) return `<button type="button" class="calendar-more" data-calendar-more aria-expanded="true" style="grid-column:1 / -1;grid-row:${week.lanes + 2}">Show less</button>`;
    return week.days.map((day, i) => {
      const hidden = week.segments.filter(s => s.lane >= MONTH_ROWS && s.from <= i && i <= s.to).map(s => s.task.id), count = hidden.length;
      return count ? `<button type="button" class="calendar-more" data-calendar-more="${day}" data-cards="${esc(hidden.join(" "))}" aria-expanded="false" aria-label="Show ${count} more ${count === 1 ? "card" : "cards"} on ${esc(format(day, { weekday: "long", month: "long" }))}" style="grid-column:${i + 1};grid-row:${MONTH_ROWS + 2}">+${count} more</button>` : "";
    }).join("");
  }
  document.addEventListener("click", e => {
    const more = e.target.closest("[data-calendar-more]"), el = more?.closest(".calendar-week"), start = el?.dataset.week, day = openWeeks.get(start);
    const week = el && calendarWeeks(monthItems(), anchor, weekends, span).find(w => w.days[0] === start);
    if (!week) return;
    dropped = null;
    if (!openWeeks.delete(start)) openWeeks.set(start, more.dataset.calendarMore);
    el.outerHTML = weekHTML(week);
    const now = document.querySelector(`.calendar-week[data-week="${start}"]`);
    (now.querySelector(`[data-calendar-more="${day}"]`) || now.querySelector("[data-calendar-more]")).focus({ preventScroll: true });
  });
  const monthItems = () => [...shownTasks, ...outside.between(span.from, shiftDate(span.from, span.count * 7))];
  // Week's strip holds more days than are in `view`: those take no focus, and their cards no rows.
  const weekHTML = (week, draft, view) => {
    const first = view ? week.days.indexOf(view[0]) : 0, out = (from, to = from) => view && (to < first || from >= first + view.length) ? " inert" : "";
    return `<div class="calendar-week ${mode === "week" ? "calendar-all-day" : ""}" data-week="${week.days[0]}" style="--calendar-lanes:${view ? stripRows(week, view) : weekRows(week)}">${mode === "month" ? `<span class="calendar-week-number" title="Week ${isoWeek(week.days[0])}" aria-label="Week ${isoWeek(week.days[0])}">${isoWeek(week.days[0])}</span>` : ""}${week.days.map((day, i) => `<div class="calendar-day ${isWeekend(day) ? "weekend" : ""} ${day === localDate() ? "today" : ""} ${mode === "month" && (Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7))) % 2 ? "month-alt" : ""}" data-calendar-date="${day}"${out(i)} style="grid-column:${i + 1};grid-row:1 / span ${week.lanes + 1}"><button type="button" data-feature="date-task" data-date="${day}"${draft?.day === day ? ' data-drafting' : ''} aria-label="Add card on ${day}">${mode === "week" ? `${esc(format(day, { weekday: "short", day: undefined, month: undefined }))} ` : ""}<span class="calendar-date">${Number(day.slice(-2))}</span>${mode === "month" && day.endsWith("-01") ? ` ${esc(format(day, { day: undefined }))}` : ""}</button></div>`).join("")}${(cut(week) ? week.segments.filter(s => s.lane < MONTH_ROWS) : week.segments).map(s => {
      const t = s.task;
      if (t.data_source) return outside.tile(t, { className: "calendar-task", style: `grid-column:${s.from + 1} / ${s.to + 2};grid-row:${s.lane + 2}`, time: mode === "month" });
      if (t === draft?.task) return draft.html(`grid-column:${s.from + 1};grid-row:${s.lane + 2}`);
      const handle = (end, show) => show && !sourceReadOnly(t,"due") ? `<button type="button" class="calendar-resize" data-calendar-end="${end}" aria-label="Adjust ${end === "start" ? "start" : "end"} date for ${esc(t.title)}" title="Drag to adjust ${end === "start" ? "start" : "end"} date; arrow keys change by one day"><span aria-hidden="true"></span></button>` : "";
      return cardTile(state.config, t, "div", `calendar-task`, `data-calendar-card="${esc(t.id)}" data-id="${esc(t.id)}"${out(s.from, s.to)}${t.id === lifted ? " data-calendar-lifted" : ""} data-task-color="status" style="--task-field-color:${taskFieldColor(state, "status", t.status)};grid-column:${s.from + 1} / ${s.to + 2};grid-row:${s.lane + 2}" title="${esc(title(t))} · ${s.range.start} – ${s.range.end}${sourceReadOnly(t,"due") ? ' · Dates managed by source' : ' · Drag to move'}"`, `${handle("start", s.resizeStart)}<button type="button" class="calendar-card-title" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc([title(t), repeatLabel(t)].filter(Boolean).join(", "))}">${repeatMarkHTML(t, esc, icon)}${titleHTML(t)}</button>${handle("due", s.resizeEnd)}`);
    }).join("")}${moreHTML(week)}</div>`;
  };
  // The heading opens the shared date picker; choosing a day shows the period holding it.
  const periodHeading = heading => mode === "agenda" ? `<h2>${esc(heading)}</h2>` : `<h2 class="date-field period-field">${esc(heading)}<input type="date" class="period-date" value="${anchor}" aria-label="${esc(heading)}" required hidden><button type="button" class="date-picker-trigger" data-date-picker aria-label="Choose date" title="Choose date" aria-haspopup="dialog" aria-expanded="false"></button></h2>`;
  function render(tasks) {
    unscheduled.close(); outside.close();
    shownTasks = tasks;
    // The Unscheduled board stays scrolled where it was when the project's board is drawn again.
    const board = drawnFor === state.project?.id && document.querySelector(".week-board-backlog-board"), scrolled = board && [board.scrollLeft, board.scrollTop];
    // The Week board's grid stays scrolled where it was across redraws of the same week (drops, inline creation, saves).
    const gridKey = gridName(), gridAt = mode === "board" && gridKey === gridScroll.key ? gridScroll.y : 0;
    // Another week, layout or project starts at its top, so a later redraw keeps that, not the last one's place.
    gridScroll = { key: mode === "board" ? gridKey : "", y: gridAt };
    drawnFor = state.project?.id;
    if (mode === "board") requestAnimationFrame(watchDock);
    if (scrolled) queueMicrotask(() => { const el = document.querySelector(".week-board-backlog-board"); if (el) [el.scrollLeft, el.scrollTop] = scrolled; });
    // The Agenda shows its own range; Week and Month follow the anchor date.
    const range = agendaRange({ quick, ...picked }, localDate());
    let { from, to } = mode === "agenda" ? range : { from: anchor, to: anchor };
    if (weekly()) { const days = shownDays(); from = days[0]; to = days.at(-1); }
    const wholeMonth = from.slice(8) === "01" && shiftDate(to, 1).slice(8) === "01" && from.slice(0, 7) === to.slice(0, 7);
    const heading = mode === "month" || (mode === "agenda" && wholeMonth)
      ? new Date(`${mode === "month" ? anchor : from}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : daysText(from, to);
    // Unscheduled lists the cards still to plan, as the Week board's does (F0.23-51).
    undated = tasks.filter(t => !calendarRange(t) && open(t));
    const events = mode === "agenda" ? outside.between(from, to) : [];
    const groups = agendaGroups([...events, ...tasks], from, to, weekends, localDate());
    const filtered = !!(state.search?.trim() || (state.status && state.status !== "all") || (state.type && state.type !== "all") || Object.values(state.extraFilters || {}).some(Boolean));
    const noMatches = filtered && !tasks.length;
    const clear = '<button type="button" class="button soft" data-action="filters-reset">Clear filters</button>';
    const empty = noMatches ? `<div class="calendar-empty"><p>No matching cards. Clear the filters to see the schedule.</p>${clear}</div>` : "";
    const agendaEmpty = filtered ? `<div class="calendar-empty"><p>No matching cards scheduled in this period.</p>${clear}</div>` : '<p class="field-hint">No cards scheduled in this period.</p>';
    const agenda = `<div class="calendar-agenda" data-keep-scroll="agenda-${from}-${to}">${groups.map(([day, items]) => `<section class="agenda-day${day === localDate() ? " today" : ""}" data-calendar-date="${day}"><h3><time datetime="${day}">${esc(format(day, { weekday: "long" }))}</time></h3>${items.map(t => row(t)).join("")}</section>`).join("") || (noMatches ? "" : agendaEmpty)}</div>`;
    // Week keeps date-only cards above the hourly schedule.
    // A draw before the last one's placement ran reuses its place: that grid isn't scrolled yet.
    const keep = mode === "month" && !recenter && (unplaced !== undefined ? unplaced : monthPosition());
    if (mode === "month" && (recenter || !span)) span = monthSpan(anchor);
    recenter = false;
    const draft = create.weekDraft(mode === "week" ? runDays() : []);
    const weeks = mode === "week" ? [] : calendarWeeks(mode === "month" ? monthItems() : tasks, anchor, weekends, mode === "month" ? span : undefined);
    const run = mode === "week" && weekParts(draft);
    if (weekly()) {
      let placed;
      const start = () => {
        const sc = weekScroll(); if (!sc || sc === placed) return;
        placed = sc; weekPlace(sc); weekSize.disconnect(); weekSize.observe(sc);
        if (gridAt) sc.scrollTop = gridAt;
        if (mode === "board") boardFill(sc);
      };
      queueMicrotask(start); requestAnimationFrame(start); // the second catches a grid inserted after the first
    }
    const landed = dropped && weeks.find(week => week.days.includes(dropped.day));
    if (landed && cut(landed) && landed.segments.some(s => s.task.id === dropped.id && s.lane >= MONTH_ROWS)) openWeeks.set(landed.days[0], dropped.day);
    // The opening scroll is no fling, so weeks it needs load at once.
    if (mode === "month") unplaced = keep || null;
    if (mode === "month") queueMicrotask(() => { unplaced = undefined; if (!(keep && scrollToWeek(keep))) { scrollToWeek({ week: pinned || monthStartWeek() }); showTodayWeek(); } const sc = monthScroll(); if (sc) monthExtend(sc); });
    const month = `<div class="calendar-scroll"${mode === "month" ? ' data-keep-scroll="month"' : ""} role="region" aria-label="Calendar ${mode === "week" ? "week" : "month"}" tabindex="0"><div class="calendar ${mode === "week" ? "calendar-hourly" : ""}" data-layout="${mode}" data-weekends="${weekends}" style="--calendar-columns:${run ? `${shownDays().length};--calendar-run:${run.days.length};${zoom.style()}` : weekends ? 7 : 5}">${run ? calendarHoursHTML(run.columns, run.strip) : `<div class="calendar-weekdays">${["Mon", "Tue", "Wed", "Thu", "Fri", ...(weekends ? ["Sat", "Sun"] : [])].map(day => `<strong>${day}</strong>`).join("")}</div>${weeks.map(week => weekHTML(week)).join("")}`}</div></div>`;
    zoom.restore(mode === "week" ? `${origin}|${dayCount}` : null); now.restore(); eventControls.reset();
    if (draft) create.restoreWeek();
    const extra = mode === "week" ? zoom.controls() : mode === "agenda" ? rangePicker(range, heading) : mode === "board" ? iconSelect("week-board-rows", "Group by", rowField(), ROW_FIELDS.filter(([key]) => rowOn(key))) : "";
    const unscheduledButton = mode === "board" ? "" : `<button type="button" class="button small" data-calendar-unscheduled data-after-filters aria-label="Cards with no date: ${undated.length}" title="Cards with no date: ${undated.length}" aria-haspopup="dialog" aria-expanded="false">${icon("calendar-minus")}<span>${undated.length}</span></button>`;
    return { controls: `${unscheduledButton}<div class="planning-head"><div class="planning-period"><button type="button" class="button small calendar-today" data-feature="calendar-today" aria-label="Today" title="Today"><span class="today-word">Today</span><svg class="icon today-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v16H4zM8 3v4M16 3v4M4 10h16"/><text x="12" y="18.5">${Number(localDate().slice(-2))}</text></svg></button><button class="icon-button" data-feature="month-prev" aria-label="Previous period" title="Previous period">${icon("arrow")}</button>${periodHeading(heading)}<button class="icon-button" data-feature="month-next" aria-label="Next period" title="Next period">${icon("arrow")}</button></div><div class="planning-options">${extra}${layoutMenu()}</div></div>${viewToolsButton(icon)}`, html: `${empty}${outside.notes()}${mode === "agenda" ? agenda : mode === "board" ? weekBoard() : month}<span class="sr-only" data-calendar-announcement role="status" aria-live="polite"></span>` };
  }
  function editDates(id, trigger) {
    const project = state.project.id;
    const selector = trigger.closest(".calendar-task, .calendar-timed-card") ? `[data-calendar-card="${CSS.escape(id)}"] .calendar-card-title` : `[data-calendar-dates="${CSS.escape(id)}"]`;
    dateEditor.open(id, () => state.view === "calendar" && state.project?.id === project ? liveMatch(selector) : null);
  }
  function dayAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const week = el?.closest(".calendar-week");
    if (week) {
      const bounds = week.getBoundingClientRect(), days = [...week.querySelectorAll(".calendar-day")];
      return days[Math.floor((x - bounds.left) / bounds.width * days.length)]?.dataset.calendarDate;
    }
    return el?.closest(".agenda-day, .calendar-hours-day, .week-board-cell")?.dataset.calendarDate;
  }
  function dropChange(d, x, y) {
    d.reason = ""; d.guides = [];
    if (d.hours) {
      const bounds = d.hours.closest('.calendar-hours-scroll').getBoundingClientRect();
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
      const target = document.elementFromPoint(x, y)?.closest('.calendar-hours-day');
      if (!target) return null;
      const r = target.getBoundingClientRect();
      d.step = calendarTimeStep(r.height / 24);
      return calendarTimeResize(d.task, target.dataset.calendarDate, (y - r.top) / r.height * 1440, d.handle, d.step);
    }
    const hit = document.elementFromPoint(x, y);
    if (hit?.closest(".calendar-drag-cancel")) return null;
    const hours = (d.panel || d.timedDay) && hit?.closest(".calendar-hours-day");
    if (hours) {
      const r = hours.getBoundingClientRect(), minutes = (y - r.top) / r.height * 1440;
      d.step = calendarTimeStep(r.height / 24);
      return d.timedDay ? calendarTimeMove(d.task, hours.dataset.calendarDate, minutes, d.offset, d.step)
        : calendarTimeSelection(hours.dataset.calendarDate, minutes, minutes, d.step);
    }
    const board = mode === "board" && !d.handle && hit?.closest(".week-board-backlog")?.querySelector(".week-board-backlog-canvas");
    // Onto the Unscheduled board, to the pixel where the card was let go, lined up with a card nearby
    // when one of its edges, its centre or an equal gap is within reach (F0.22-62): its dates and times go.
    if (board) {
      const r = board.getBoundingClientRect();
      const raw = { id: d.task.id, x: x - r.left - d.grab.x, y: y - r.top - d.grab.y, w: parseFloat(getComputedStyle(board).getPropertyValue("--week-board-column")) || d.card.offsetWidth, h: (d.placements?.find(el => el.classList.contains("week-board-live")) || d.card).offsetHeight };
      d.boardCards ??= [...board.querySelectorAll(".week-board-card[data-calendar-card]:not(.calendar-placement)")].filter(el => el.dataset.calendarCard !== d.task.id).map(el => ({ id: el.dataset.calendarCard, x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
      // Alt holds the lining up off, as on boards.
      const fit = snapTranslation([raw], d.boardCards, 0, 0, { previous: d.locks, align: !d.alt });
      d.locks = fit.locks; d.guides = fit.guides;
      return { ...(calendarRange(d.task) ? clearSchedule() : {}), backlog: { x: placeOnBoard(raw.x + fit.dx), y: placeOnBoard(raw.y + fit.dy) } };
    }
    const day = dayAt(x, y);
    if (!day) return null;
    const change = calendarDateChange(d.task, d.grabbed, day, d.handle), row = mode === "board" && !d.handle && hit?.closest(".week-board-cell");
    const current = rowField() === "tags" ? d.fromRow : rowField() === "priority" ? d.task.priority || "none" : rowField() === "daypart" ? daypart(d.task) : d.task[rowField()] || "";
    if (row && rowField() !== "none" && current !== row.dataset.weekBoardValue) {
      try { Object.assign(change, rowField() === "daypart" ? daypartChange({ ...d.task, ...change }, row.dataset.weekBoardValue) : groupedTaskPatch(state.config, state.tasks, d.task.id, rowField(), row.dataset.weekBoardValue, d.fromRow)); }
      catch (error) { d.reason = error.message; return null; }
    }
    return change;
  }
  // Over a Week board row's or day's name the landing place stays where it was, and a drop there
  // lands in it (F0.22-9).
  function landing(d, x, y) {
    return dropChange(d, x, y) || (mode === "board" && !d.reason && document.elementFromPoint(x, y)?.closest(".week-board-row-head, .week-board-day-head") && !d.cell?.inert ? d.next ?? null : null);
  }
  // A copy of a card that nothing takes for the card: no ids or actions.
  function cardCopy(card) {
    const copy = card.cloneNode(true);
    copy.classList.remove("calendar-dragging", "calendar-time-resizing");
    for (const el of [copy, ...copy.querySelectorAll("[id], [data-calendar-card], [data-action]")]) for (const name of ["id", "data-id", "data-calendar-card", "data-card", "data-action"]) el.removeAttribute(name);
    return copy;
  }
  function clearPlacement(d) {
    d.placements?.forEach(el => el.remove());
    d.weekLanes?.forEach(([el, lanes]) => el.style.setProperty('--calendar-lanes', lanes));
    d.placements = []; d.weekLanes = [];
    d.lifted?.classList.remove("week-board-lifted");
    document.querySelector(".week-board-backlog-canvas > .alignment-guides")?.remove();
  }
  // Where a drop lands in a Week board cell (F0.22-45): before the first card whose middle is below
  // the pointer, among the cell's cards other than the one moving.
  function cellSlot(cell, y, id) {
    const cards = [...cell.querySelectorAll(".week-board-card[data-calendar-card]")].filter((el) => el.dataset.calendarCard !== id);
    const before = cards.find((el) => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { ids: cards.map((el) => el.dataset.calendarCard), before: before?.dataset.calendarCard ?? null };
  }
  // A card dropped in a Week board cell keeps the place it was dropped at, as in Kanban: the rank
  // changes that put the cell's cards in that order.
  // The Week board cell a drop lands in and its place there, read with the landing place where it is
  // shown: hit-testing again once it's taken out would find the cell below and chase it there.
  function boardSlot(d, x, y) {
    placeInCell(d, x, y);
    if (fromSource(state, d.task)) d.slot = null; // its order belongs to its own project
  }
  function placeInCell(d, x, y) {
    if (mode === "month") return monthSlot(d, x, y);
    if (mode !== "board") return;
    const cell = d.next && !d.next.backlog && document.elementFromPoint(x, y)?.closest(".week-board-cell");
    if (cell) { d.cell = cell; d.slot = cellSlot(cell, y, d.task.id); }
    else if (!d.next || d.next.backlog) d.cell = d.slot = null;
  }
  // A Month day takes a dropped card at its place among the day's cards, in the order they show, as a
  // Week board cell does (F0.23-55).
  function monthSlot(d, x, y) {
    // Resizing changes dates alone.
    const day = d.next && !d.handle ? dayAt(x, y) : null, week = day ? document.elementFromPoint(x, y)?.closest(".calendar-week") : null;
    const cell = week?.querySelector(`.calendar-day[data-calendar-date="${day}"]`);
    if (!cell) { d.cell = d.slot = null; return; }
    const c = cell.getBoundingClientRect(), mid = c.left + c.width / 2;
    const cards = [...week.querySelectorAll(".calendar-task[data-calendar-card]")].map(el => [el, el.getBoundingClientRect()])
      .filter(([el, r]) => el.dataset.calendarCard !== d.task.id && r.left <= mid && r.right >= mid).sort((a, b) => a[1].top - b[1].top);
    // The cards that a short week leaves out come after the ones in view.
    const hidden = week.querySelector(`[data-calendar-more="${day}"]`)?.dataset.cards.split(" ").filter(id => id !== d.task.id) || [];
    const before = cards.find(([, r]) => y < r.top + r.height / 2)?.[0].dataset.calendarCard ?? hidden[0] ?? null;
    // A day with no other card, or the card's own place, leaves the order (and the view's sort) as it is.
    const top = week.contains(d.card) && JSON.stringify(calendarRange({ ...d.task, ...d.next })) === JSON.stringify(calendarRange(d.task)) ? d.card.getBoundingClientRect().top : null;
    const own = top === null ? undefined : cards.find(([, r]) => r.top > top)?.[0].dataset.calendarCard ?? hidden[0] ?? null;
    const shown = cards.map(([el]) => el.dataset.calendarCard);
    d.cell = cell; d.slot = cards.length && before !== own ? { ids: [...shown, ...hidden], before, last: shown.at(-1) } : null;
  }
  function cellOrder(d) {
    const { ids, before } = d.slot, at = before ? ids.indexOf(before) : ids.length;
    return orderTasks(state.tasks, [...ids.slice(0, at), d.task.id, ...ids.slice(at)]);
  }
  function placement(d, next) {
    const key = JSON.stringify([d.next, d.slot?.before]);
    if (d.placementKey === key) return;
    d.placementKey = key;
    // Moving on the Unscheduled board moves only the card there.
    const live = d.next?.backlog && d.placements?.find(el => el.classList.contains("week-board-live"));
    if (live) return Object.assign(live.style, { left: `${d.next.backlog.x}px`, top: `${d.next.backlog.y}px` });
    // The Week board rows the landing place pushes slide to their new places (F0.22-9).
    const board = mode === 'board' && document.querySelector('.week-board');
    if (board) slideMoves([...board.querySelectorAll('.week-board-cell:not([inert]), .week-board-row-head, .week-board-cell:not([inert]) > .week-board-card:not(.calendar-placement, .week-board-live)')], () => place(d, next));
    else place(d, next);
  }
  function place(d, next) {
    clearPlacement(d);
    if (!d.next) return;
    const items = shownTasks.map(t => t.id === next.id ? next : t);
    const add = (parent, className) => {
      const el = document.createElement('div'); el.className = `${className} calendar-placement`;
      el.textContent = next.title; el.setAttribute('aria-hidden', 'true');
      parent.append(el); d.placements.push(el); return el;
    };
    if (mode === 'week' && timedCard(next)) {
      const days = [...document.querySelectorAll('.calendar-hours-day')];
      for (const s of hourlySegments(items, days.map(el => el.dataset.calendarDate)).filter(s => s.task.id === next.id && (!d.hours || s.day !== d.hours.dataset.calendarDate))) {
        const el = add(days.find(el => el.dataset.calendarDate === s.day), 'calendar-time-selection');
        Object.assign(el.style, { top: `${s.start / 1440 * 100}%`, height: `${(s.end - s.start) / 1440 * 100}%`, left: `${s.lane / s.columns * 100}%`, width: `${100 / s.columns}%`, right: 'auto' });
      }
    } else if (mode === 'month' || mode === 'week') {
      const weeks = [...document.querySelectorAll('.calendar-week')];
      // A line marks a Month card's place among the day's cards (F0.23-55); the bar shows only a new date.
      if (mode === 'month' && d.slot?.ids.length) {
        const week = d.cell.closest('.calendar-week'), w = week.getBoundingClientRect(), c = d.cell.getBoundingClientRect();
        const at = id => week.querySelector(`.calendar-task[data-calendar-card="${CSS.escape(id)}"]`)?.getBoundingClientRect();
        const top = (at(d.slot.before)?.top ?? at(d.slot.last).bottom + 4) - 2;
        const line = Object.assign(document.createElement('div'), { className: 'calendar-drop-line calendar-placement' });
        line.setAttribute('aria-hidden', 'true');
        Object.assign(line.style, { left: `${c.left - w.left + 4}px`, width: `${c.width - 8}px`, top: `${top - w.top - 1}px` });
        week.append(line); d.placements.push(line);
      }
      if (mode === 'month' && JSON.stringify(calendarRange(next)) === JSON.stringify(calendarRange(d.task))) return;
      (mode === 'week' ? [stripWeek(items, weekColumns(weekScroll()).map(el => el.dataset.calendarDate), stripView)] : calendarWeeks(items, anchor, weekends, span)).forEach((week, i) => {
        const s = week.segments.find(s => s.task.id === next.id); if (!s) return;
        const el = weeks[i], lanes = el.style.getPropertyValue('--calendar-lanes'), lane = el.querySelector('[data-calendar-more][data-cards]') ? Math.min(s.lane, MONTH_ROWS) : s.lane;
        d.weekLanes.push([el, lanes]); el.style.setProperty('--calendar-lanes', Math.max(Number(lanes), lane + 1));
        const bar = add(el, 'calendar-task'); bar.style.gridColumn = `${s.from + 1} / ${s.to + 2}`; bar.style.gridRow = lane + 2;
      });
    } else if (mode === 'board' && d.next.backlog) {
      const board = document.querySelector('.week-board-backlog-canvas'), { x, y } = d.next.backlog;
      // The card itself moves there, live as on boards (F0.22-63), leaving its old place there; it
      // shows no date, which the drop takes away.
      // A card picked from the toolbar's list moves as its card on the board; a done one, not on the
      // board, shows an outline instead.
      const source = !board ? null : d.card.matches(".week-board-card") ? d.card : board.querySelector(`.week-board-card[data-calendar-card="${CSS.escape(d.task.id)}"]`);
      if (source) {
        const copy = cardCopy(source);
        copy.classList.remove("week-board-dated", "week-board-timed"); copy.classList.add("week-board-live");
        copy.inert = true; copy.setAttribute("aria-hidden", "true");
        Object.assign(copy.style, { left: `${x}px`, top: `${y}px`, zIndex: "" });
        board.append(copy); d.placements.push(copy);
        if (source.closest(".week-board-backlog-canvas")) (d.lifted = source).classList.add("week-board-lifted");
      } else if (board) Object.assign(add(board, 'week-board-card week-board-live').style, { left: `${x}px`, top: `${y}px` });
    } else if (mode === 'board') {
      const target = d.cell;
      const before = d.slot?.before && target?.querySelector(`.week-board-card[data-calendar-card="${CSS.escape(d.slot.before)}"]`);
      if (target) target.insertBefore(add(target, 'week-board-card'), before || target.querySelector('[data-week-board-add], [data-week-board-create]'));
    } else {
      const day = dayAt(d.x, d.y), target = document.querySelector(`.agenda-day[data-calendar-date="${day}"]`);
      if (target) add(target, 'agenda-row');
    }
  }
  function preview() {
    const d = drag;
    if (!d?.active) return;
    if (!d.card.isConnected || state.view !== "calendar" || state.project?.id !== d.project) { finish(true); return; }
    // A closed dock has no drag target. A card leaving the dock tucks the whole overlay away;
    // an already-open dock stays available for cards dragged from the week.
    const hit = document.elementFromPoint(d.x, d.y), cancel = !!hit?.closest(".calendar-drag-cancel");
    const dock = mode === "board" ? document.querySelector(".week-board-backlog") : null;
    const over = !cancel && dock && hit?.closest(".week-board-backlog") === dock ? "over" : "away";
    if (dock) {
      d.tucked ||= !backlogOpen || (d.card.closest(".week-board-backlog") && over === "away");
      const show = d.tucked ? "away" : "over";
      if (dock.dataset.drag !== show) dock.dataset.drag = show;
    }
    d.cancel?.classList.toggle("calendar-drop-target", cancel);
    const week = weekScroll(), scroll = week || document.querySelector(".calendar-scroll");
    if (scroll && !cancel && over !== "over") {
      const rect = scroll.getBoundingClientRect(), left = Math.max(30, mode === "week" ? weekNames(week) : 0);
      // A grip or a card can lie at the edge itself: the days go on only for a drag towards that edge.
      const goes = by => !week || by > 24;
      if (d.y >= rect.top && d.y <= rect.bottom) {
        if (d.x > rect.right - 30 && goes(d.x - d.originX)) scroll.scrollLeft += 10;
        else if (d.x < rect.left + left && goes(d.originX - d.x)) scroll.scrollLeft -= 10;
      }
    }
    const scroller = week || document.querySelector(".calendar-scroll, .calendar-agenda");
    if (scroller && !cancel && over !== "over") {
      const r = scroller.getBoundingClientRect(), top = mode === "week" ? hoursTop(week) : r.top;
      if (d.x >= r.left && d.x <= r.right && d.y >= top && d.y <= r.bottom) {
        if (d.y > Math.min(r.bottom, bottomBarTop()) - 24) scroller.scrollTop += 12;
        else if (d.y < top + 24) scroller.scrollTop -= 12;
      }
    }
    // The Unscheduled board scrolls both ways near its edges.
    const backlogBoard = mode === "board" ? document.querySelector(".week-board-backlog-board") : null, b = backlogBoard?.getBoundingClientRect();
    if (b && !cancel && over === "over" && d.x >= b.left && d.x <= b.right && d.y >= b.top && d.y <= b.bottom) {
      backlogBoard.scrollLeft += d.x > b.right - 30 ? 10 : d.x < b.left + 30 ? -10 : 0;
      backlogBoard.scrollTop += d.y > b.bottom - 24 ? 12 : d.y < b.top + 24 ? -12 : 0;
    }
    d.next = landing(d, d.x, d.y);
    boardSlot(d, d.x, d.y);
    const next = { ...d.task, ...d.next }, range = d.next && calendarRange(next);
    if (d.hours && d.next) {
      const segment = hourlySegments([next], [d.hours.dataset.calendarDate])[0] || { start: 0, end: 0 };
      d.card.style.visibility = segment.end > segment.start ? '' : 'hidden';
      d.card.style.top = `${segment.start / 1440 * 100}%`;
      d.card.style.height = `${(segment.end - segment.start) / 1440 * 100}%`;
      d.card.querySelector('.calendar-event-time').textContent = `${minuteTime(segment.start)} – ${segment.end === 1440 ? '24:00' : minuteTime(segment.end)}`;
    } else if (d.hours) {
      d.card.setAttribute('style', d.originalStyle);
      d.card.querySelector('.calendar-event-time').textContent = d.originalTime;
    }
    placement(d, next);
    const backlog = document.querySelector(".week-board-backlog-canvas");
    if (backlog) paintAlignmentGuides(backlog, d.next?.backlog ? d.guides || [] : [], { x: 0, y: 0, z: 1 });
    const copy = d.ghost.firstElementChild, hint = d.ghost.querySelector('.calendar-drag-hint');
    // Moving through hours updates the card's own time, without a second time box. Only the
    // disposable copy changes: cancellation and invalid targets keep the saved card untouched.
    const inlineTime = !d.hours && (mode === 'week' || mode === 'board');
    if (inlineTime) {
      const proposed = d.next ? next : d.task, timed = timedCard(proposed) && fieldOn(state.config, 'start') && fieldOn(state.config, 'due');
      const label = timed ? proposed.start === proposed.due ? `${proposed.start_time} – ${proposed.due_time}` : `${proposed.start} ${proposed.start_time} → ${proposed.due} ${proposed.due_time}` : '';
      let time = copy.querySelector('.calendar-event-time, .row-date-summary, .calendar-dates > span');
      if (!time && timed && copy.matches('.week-board-card')) {
        const fields = document.createElement('div');
        fields.innerHTML = ctx.inlineTaskFields(proposed, 'week-board-fields', label);
        copy.append(cardCopy(fields.firstElementChild));
        time = copy.querySelector('.row-date-summary');
      }
      if (!time && timed) {
        time = document.createElement('span'); time.className = 'calendar-event-time';
        copy.append(time);
      }
      if (time) time.textContent = label;
      if (copy.matches('.week-board-card')) copy.classList.toggle('week-board-timed', timed);
    }
    hint.hidden = inlineTime && !!range;
    hint.textContent = d.hours ? range ? `${range.start !== range.end ? `${range.start} ${next.start_time} → ${range.end} ${next.due_time}` : `${next.start_time} – ${next.due_time}`} · ${d.step} min steps` : 'Release to cancel' : cancel ? "Release to cancel" : range ? `${range.start}${d.next.start_time ? ` · ${d.next.start_time} – ${d.next.due_time}` : ` → ${range.end}`}` : d.next?.backlog ? "Unscheduled" : "Move over a day to schedule";
    d.ghost.firstElementChild.classList.toggle("invalid", !range && !cancel && !d.next?.backlog);
    // Over the Unscheduled board the card itself shows where it goes.
    d.ghost.style.visibility = d.next?.backlog ? "hidden" : "";
    // A card of Week stays under the pointer where it was pressed (F0.24-72).
    const held = mode === "week" && !d.handle && !d.panel;
    d.ghost.style.left = `${held ? d.x - d.grab.x / d.grab.w * copy.offsetWidth : Math.max(8, Math.min(innerWidth - d.ghost.offsetWidth - 8, d.x + 16))}px`;
    d.ghost.style.top = `${held ? d.y - d.grab.y : Math.max(8, Math.min(innerHeight - d.ghost.offsetHeight - 8, d.y + 18))}px`;
    d.frame = requestAnimationFrame(preview);
  }
  // Whether the change was saved.
  async function save(id, changes, focusSelector = null) {
    try {
      await patchTask(id, changes);
      const target = focusSelector && liveMatch(focusSelector);
      const focus = (el) => document.querySelector("#shared-date-picker, :is(input, textarea):focus") || el?.focus({ preventScroll: true }); // a person who is in the date picker or a field by then stays there
      if (target) focus(target);
      else if (focusSelector) {
        // Moved out of the period shown: say where it went, and keep focus on the calendar.
        const t = task(id), range = t && calendarRange(t);
        document.querySelector("[data-calendar-announcement]").textContent = range ? `${t.title} moved to ${range.start === range.end ? range.start : `${range.start} – ${range.end}`}.` : "";
        focus(document.querySelector(".calendar-scroll, .calendar-agenda"));
      }
      return true;
    }
    catch (error) { toast(error.message, true); renderView(true); return false; }
  }
  function finish(cancel = false) {
    const d = drag; if (!d) return;
    drag = null; state.toolDragging = false;
    if (weekScroll()) { weekAlign(weekScroll()); settle(weekScroll()); } // a drag at the edge stops between two days
    cancelAnimationFrame(d.frame); clearTimeout(d.hold);
    document.removeEventListener("touchmove", holdScroll, true);
    if (d.card.hasPointerCapture(d.pointer)) d.card.releasePointerCapture(d.pointer);
    d.ghost?.remove();
    d.cancel?.remove();
    const dock = document.querySelector(".week-board-backlog");
    // Decide before restoring visibility, so the last card never flashes an empty overlay.
    const emptied = mode === "board" && dock && !cancel && d.active && d.next && !d.next.backlog &&
      calendarRange({ ...d.task, ...d.next }) &&
      ![...dock.querySelectorAll("[data-calendar-card]")].some(el => el.dataset.calendarCard !== d.task.id);
    if (emptied) setBacklogOpen(false);
    dock?.removeAttribute("data-drag");
    // A card dropped on the Unscheduled board stays where it landed until the redraw after its save
    // replaces it, rather than showing at its old place meanwhile (F0.22-69).
    const landed = !cancel && d.active && !!d.next?.backlog;
    if (landed) document.querySelector(".week-board-backlog-canvas > .alignment-guides")?.remove();
    else clearPlacement(d);
    if (d.hours && (cancel || !d.next)) {
      d.card.setAttribute('style', d.originalStyle);
      d.card.querySelector('.calendar-event-time').textContent = d.originalTime;
    }
    d.card.classList.remove('calendar-time-resizing');
    d.siblings?.forEach(el => el.classList.remove('calendar-resize-sibling'));
    if (d.panel) {
      if (!cancel && d.next) unscheduled.close();
      else { d.panel.style.removeProperty("visibility"); d.panel.style.removeProperty("pointer-events"); }
    }
    document.querySelectorAll(".calendar-dragging,.calendar-drop-target,.calendar-armed").forEach(el => el.classList.remove("calendar-dragging", "calendar-drop-target", "calendar-armed"));
    if (d.active || d.handle || d.armed) { suppressUntil = performance.now() + 500; suppressId = d.task.id; }
    if (!cancel && !d.active && d.handle) editDates(d.task.id, d.card.querySelector("[data-calendar-end], [data-calendar-time-end]"));
    const changes = !cancel && d.active && d.next ? { ...d.next } : null;
    // The layer once, on the drop, rather than on every frame of the drag.
    if (changes?.backlog) changes.backlog = { ...changes.backlog, z: topLayer(d.task.id) };
    const ranks = changes && d.slot ? cellOrder(d) : [];
    if (changes && d.cell && mode === "month") dropped = { id: d.task.id, day: d.cell.dataset.calendarDate };
    // The board shows the manual order from now on, as Kanban does after a move, even when the
    // ranks already give the order the card was dropped in.
    const resort = !!(changes && d.slot) && (state.sort !== "order" || state.sortDir !== 1);
    if (changes && d.slot) {
      state.sort = "order"; state.sortDir = 1;
      storage.set(`sort:${state.project.id}`, "order");
    }
    for (const { id, order } of ranks)
      if (id === d.task.id) changes.order = order;
      else patchTask(id, { order }, false).catch((error) => toast(error.message, true));
    if (changes && Object.entries(changes).some(([key, value]) => JSON.stringify(d.task[key] ?? null) !== JSON.stringify(value ?? null))) return void save(d.task.id, changes).then(ok => {
      if (!ok && emptied && state.project?.id === d.project) setBacklogOpen(true);
    });
    if (landed) clearPlacement(d);
    if (ranks.length || resort) renderView(true);
    else if (!cancel && d.active && d.reason) toast(d.reason, true);
  }
  document.addEventListener("pointerdown", e => {
    if (drag && e.pointerId !== drag.pointer) { finish(true); return; }
    const target = eventControls.hit(e) || e.target;
    const card = target.closest("[data-calendar-card]");
    finger = e.pointerType !== "mouse";
    if (lifted && card?.dataset.calendarCard !== lifted) putDown();
    if (!card || state.view !== "calendar" || e.button !== 0 || e.target.closest("[data-calendar-dates], .agenda-fields, .week-board-fields")) return;
    if (e.pointerType === "touch" && card.matches(".agenda-row") && !e.target.closest("[data-calendar-move]")) return;
    const t = task(card.dataset.calendarCard); if (!t || sourceReadOnly(t,"due")) return;
    const timeEnd = target.closest('[data-calendar-time-end]')?.dataset.calendarTimeEnd;
    if (card.matches('.calendar-timed-card') && (!finger || timeEnd)) eventControls.select(card);
    // A finger moves a bar only after a long press, and its date grips wait until then: a swipe scrolls.
    const bar = finger && card.matches(".calendar-task");
    const handle = timeEnd || (bar && !card.hasAttribute("data-calendar-lifted") ? undefined : e.target.closest("[data-calendar-end]")?.dataset.calendarEnd);
    const timedDay = card.closest('.calendar-hours-day');
    const r = timedDay?.getBoundingClientRect(), box = card.getBoundingClientRect();
    const offset = timedDay ? (stamp(timedDay.dataset.calendarDate) - stamp(t.start)) / DAY * 1440 + (e.clientY - r.top) / r.height * 1440 - timeMinutes(t.start_time) : 0;
    drag = { card, grab: { x: e.clientX - box.left, y: e.clientY - box.top, w: box.width }, fromRow: card.closest(".week-board-cell")?.dataset.weekBoardValue ?? "", timedDay, offset, hours: timeEnd && card.closest('.calendar-hours-day'), originalStyle: card.getAttribute('style'), originalTime: card.querySelector('.calendar-event-time')?.textContent, panel: card.closest(".calendar-unscheduled"), task: { ...t }, project: state.project.id, pointer: e.pointerId, handle, grabbed: dayAt(e.clientX, e.clientY) || calendarRange(t)?.start, x: e.clientX, y: e.clientY, originX: e.clientX, originY: e.clientY, active: false };
    if (handle) e.preventDefault();
    // A board or timed card lifts after a long press; moving first scrolls as usual.
    if (!handle && (bar || finger && card.matches(".week-board-card, .calendar-timed-card"))) drag.hold = setTimeout(() => {
      if (drag?.card !== card) return;
      if (card.matches('.calendar-timed-card')) eventControls.select(card);
      if (bar) { lifted = t.id; document.querySelectorAll(`.calendar-task[data-calendar-card="${CSS.escape(t.id)}"]`).forEach(el => el.setAttribute("data-calendar-lifted", "")); }
      drag.armed = true; card.classList.add("calendar-armed"); navigator.vibrate?.(10);
      document.addEventListener("touchmove", holdScroll, { capture: true, passive: false });
    }, 350);
    // In Week a mouse lifts a card with the press itself (F0.24-72).
    else if (!handle && mode === "week" && !drag.panel) card.classList.add("calendar-armed");
  }, true);
  // Only while a card is lifted, so every other touch scroll stays passive.
  // The grid is rebuilt by every redraw and sometimes cleared first, so its position is tracked as it scrolls.
  document.addEventListener("scroll", e => { if (e.target.matches?.(".week-board-scroll")) gridScroll = { key: gridName(), y: e.target.scrollTop }; }, true);
  const holdScroll = e => { if (e.cancelable) e.preventDefault(); };
  document.addEventListener("pointermove", e => {
    const d = drag; if (!d || d.pointer !== e.pointerId) return;
    d.x = e.clientX; d.y = e.clientY; d.alt = e.altKey;
    if (d.hold && !d.armed) { // moving before the press is long enough scrolls
      if (Math.hypot(d.x - d.originX, d.y - d.originY) > 8) { clearTimeout(d.hold); drag = null; }
      return;
    }
    if (!d.active && Math.hypot(d.x - d.originX, d.y - d.originY) >= 6) {
      d.active = state.toolDragging = true; dateEditor.close();
      d.card.setPointerCapture(e.pointerId);
      d.card.classList.add("calendar-dragging");
      if (d.hours) {
        d.siblings = [...document.querySelectorAll(`[data-calendar-card="${CSS.escape(d.task.id)}"]`)].filter(el => el !== d.card && el.matches('.calendar-timed-card'));
        d.siblings.forEach(el => el.classList.add('calendar-resize-sibling'));
      }
      if (d.hours) d.card.classList.add('calendar-time-resizing');
      if (d.panel) {
        d.panel.style.visibility = "hidden";
        d.panel.style.pointerEvents = "none";
      }
      if (d.panel || mode === "board") {
        d.cancel = document.createElement("button");
        d.cancel.type = "button"; d.cancel.className = "button calendar-drag-cancel";
        if (mode === "board") { d.cancel.classList.add("icon-button"); d.cancel.dataset.weekBoard = ""; }
        d.cancel.innerHTML = `${icon("close")}<span${mode === "board" ? ' class="sr-only"' : ""}>Cancel drag</span>`;
        d.cancel.title = "Release here to cancel the drag";
        d.cancel.addEventListener("click", () => finish(true));
        document.body.append(d.cancel);
      }
      // A copy of the card as it looks in this view; Week and Week board update its own time.
      const r = d.card.getBoundingClientRect(), copy = cardCopy(d.card);
      copy.classList.add("drag-ghost");
      copy.removeAttribute("style");
      Object.assign(copy.style, { position: "relative", inset: "auto", margin: "0", width: `${Math.min(r.width, 320)}px`, height: `${r.height}px` });
      copy.style.setProperty('--task-field-color', getComputedStyle(d.card).getPropertyValue('--task-field-color'));
      if (copy.matches('.week-board-card')) copy.style.height = 'auto';
      d.ghost = document.createElement("div"); d.ghost.className = "calendar-drag-preview calendar";
      d.ghost.inert = true; d.ghost.setAttribute("aria-hidden", "true");
      d.ghost.append(copy, Object.assign(document.createElement("small"), { className: "calendar-drag-hint" }));
      document.body.append(d.ghost); preview();
    }
    if (d.active) e.preventDefault();
  }, true);
  document.addEventListener("pointerup", e => {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.active) {
      drag.alt = e.altKey;
      drag.next = landing(drag, e.clientX, e.clientY);
      boardSlot(drag, e.clientX, e.clientY);
    }
    finish();
  }, true);
  document.addEventListener("pointercancel", e => { if (drag?.pointer === e.pointerId) finish(true); }, true);
  // Touch starts with implicit capture on the title/handle. Transferring it to
  // the card emits a loss on that child; only loss from our owner cancels a drag.
  document.addEventListener("lostpointercapture", e => {
    if (drag?.pointer === e.pointerId && e.target === drag.card) finish(true);
  }, true);
  window.addEventListener("blur", () => finish(true));
  document.addEventListener("dragstart", e => { if (e.target.closest("[data-calendar-card]")) e.preventDefault(); });
  document.addEventListener("click", e => {
    if (performance.now() < suppressUntil && e.target.closest("[data-calendar-card]")?.dataset.calendarCard === suppressId && !e.target.closest("[data-calendar-dates]")) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const selectButton = e.target.closest("[data-calendar-select]");
    if (selectButton) {
      ctx.openSelectMenu(document.getElementById(selectButton.dataset.calendarSelect), selectButton);
      return;
    }
    const choice = e.target.closest("[data-calendar-choice]");
    if (choice) {
      const select = document.getElementById(choice.dataset.calendarChoice);
      if (select.value === choice.value) return;
      state.headerMenu = null;
      select.value = choice.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("calendar-mode-button")?.focus({ preventScroll: true });
      return;
    }
    const toggle = e.target.closest("[data-backlog-toggle]");
    if (toggle && !drag?.active) {
      const dock = toggle.closest(".week-board-backlog");
      if (backlogOpen) closePopup(dock, () => { setBacklogOpen(false); document.querySelector("[data-backlog-toggle]")?.focus(); });
      else {
        setBacklogOpen(true);
        dock.dataset.opening = "";
        document.querySelector("[data-backlog-toggle]")?.focus();
      }
      return;
    }
    const button = e.target.closest("[data-calendar-unscheduled]");
    if (button) {
      const panel = unscheduled.show(button, `Unscheduled (${undated.length})`, `<div class="calendar-unscheduled-list">${undated.map(t => row(t, true)).join("") || '<p class="field-hint">All matching cards are scheduled.</p>'}</div>`);
      if (panel) { panel.classList.add("calendar-unscheduled"); button.setAttribute("aria-expanded", "true"); }
      return;
    }
    if (e.target.closest('.calendar-unscheduled [data-action="task-open"]')) unscheduled.close();

    const date = e.target.closest("[data-calendar-dates]"), handle = e.target.closest("[data-calendar-end], [data-calendar-move], [data-calendar-time-end]");
    // A finger's tap on an end of a bar that isn't lifted opens the card, like the rest of the bar.
    if (finger && e.detail && handle?.matches(".calendar-task:not([data-calendar-lifted]) > [data-calendar-end]")) { e.preventDefault(); e.stopImmediatePropagation(); handle.parentElement.querySelector('[data-action="task-open"]').click(); return; }
    if (date || handle) { e.preventDefault(); e.stopImmediatePropagation(); editDates(date?.dataset.calendarDates || handle.closest("[data-calendar-card]").dataset.calendarCard, date || handle); }
  }, true);
  document.addEventListener("keydown", e => {
    if (drag && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); finish(true); return; }
    const card = e.target.closest("[data-calendar-card]"); if (!card || e.target.closest('.agenda-fields, .week-board-fields')) return;
    const t = task(card.dataset.calendarCard), range = t && calendarRange(t), handle = e.target.closest("[data-calendar-end]")?.dataset.calendarEnd;
    // Alt and an arrow moves a card on the Unscheduled board 1 px, with Shift 10 px, and brings it to the top.
    if (card.closest(".week-board-backlog") && t && !sourceReadOnly(t, "due") && e.altKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault(); e.stopImmediatePropagation();
      // From the card as it is now, not as last drawn: a second press can come before the redraw.
      // A card with dates flows there whatever place it keeps for later; moving it takes the dates away, as a drop does.
      const from = (!range && backlogPosition(t.backlog)) || { x: card.offsetLeft, y: card.offsetTop }, step = e.shiftKey ? 10 : 1;
      const place = { x: placeOnBoard(from.x + step * ((e.key === "ArrowRight") - (e.key === "ArrowLeft"))), y: placeOnBoard(from.y + step * ((e.key === "ArrowDown") - (e.key === "ArrowUp"))), z: topLayer(t.id) };
      const direction = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[e.key];
      if (place.x === placeOnBoard(from.x) && place.y === placeOnBoard(from.y)) {
        document.querySelector("[data-calendar-announcement]").textContent = `${t.title} is at the edge of Unscheduled.`;
        return;
      }
      void save(t.id, { ...(range ? clearSchedule() : {}), backlog: place }, `[data-calendar-card="${CSS.escape(t.id)}"] .week-board-title`).then(ok => {
        const el = ok && document.querySelector("[data-calendar-announcement]");
        if (el) el.textContent = `${t.title} moved ${direction} on Unscheduled.`;
      });
      return;
    }
    const timeEnd = e.target.closest('[data-calendar-time-end]')?.dataset.calendarTimeEnd;
    if (timeEnd) {
      if (!t || sourceReadOnly(t,"due") || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const day = card.closest('.calendar-hours-day'), step = calendarTimeStep(day.getBoundingClientRect().height / 24);
      const across = ['ArrowLeft', 'ArrowRight'].includes(e.key);
      const minute = timeMinutes(t[`${timeEnd}_time`]) + (across ? 0 : e.key === 'ArrowDown' ? step : -step);
      const target = shiftDate(t[timeEnd], across ? e.key === 'ArrowRight' ? 1 : -1 : Math.floor(minute / 1440));
      void save(t.id, calendarTimeResize(t, target, (minute % 1440 + 1440) % 1440, timeEnd, step), `[data-calendar-card="${CSS.escape(t.id)}"] [data-calendar-time-end="${timeEnd}"]`);
      return;
    }
    if (t && !sourceReadOnly(t,"due") && timedCard(t) && e.altKey && ['ArrowUp','ArrowDown'].includes(e.key) && card.matches('.calendar-timed-card')) {
      e.preventDefault(); e.stopImmediatePropagation();
      const step = calendarTimeStep(card.closest('.calendar-hours-day').getBoundingClientRect().height / 24);
      void save(t.id, calendarTimeMove(t, t.start, timeMinutes(t.start_time) + (e.key === 'ArrowDown' ? step : -step), 0, step), `[data-calendar-card="${CSS.escape(t.id)}"] .calendar-card-title`);
      return;
    }
    if (!range || sourceReadOnly(t,"due") || !(handle || e.altKey) || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const from = handle === "due" ? range.end : range.start;
    const selector = `[data-calendar-card="${CSS.escape(t.id)}"] ${handle ? `[data-calendar-end="${handle}"]` : '[data-action="task-open"]'}`;
    void save(t.id, calendarDateChange(t, from, shiftDate(from, e.key === "ArrowLeft" ? -1 : 1), handle), selector);
  }, true);
  // The Unscheduled board's head drags its height; the board is looked up each time, as a redraw replaces it.
  function setBacklogHeight(value) {
    const panel = document.querySelector(".week-board-backlog");
    if (!panel) return;
    panel.style.height = `${backlogFit(value)}px`;
    backlogHeight = backlogShown();
    panel.querySelector(".week-board-backlog-resize").setAttribute("aria-valuenow", backlogHeight);
  }
  // The phone's New button floats above the dock, whatever its height (project-layout.css).
  let dockSize;
  function watchDock() {
    dockSize ||= new ResizeObserver(([{ target }]) => document.documentElement.style.setProperty("--week-dock-height", `${target.offsetHeight}px`));
    dockSize.disconnect();
    const dock = document.querySelector(".week-board-backlog");
    if (dock) dockSize.observe(dock);
  }
  // As drawn, which a small window may hold below the height kept.
  const backlogShown = () => Math.round(document.querySelector(".week-board-backlog")?.getBoundingClientRect().height || backlogHeight);
  let resize = null;
  document.addEventListener("pointerdown", e => {
    const head = e.button === 0 && state.view === "calendar" && e.target.closest(".week-board-backlog-head");
    if (!head || e.target.closest("button, .week-board-backlog[data-closed]")) return;
    e.preventDefault();
    resize = { pointer: e.pointerId, y: e.clientY, height: backlogShown() };
    head.setPointerCapture(e.pointerId);
  });
  const resized = e => { if (resize?.pointer !== e.pointerId) return; resize = null; storage.set("week-board-backlog-height", backlogHeight); };
  // A release the page never heard of (outside the window, or after a redraw took the head) ends it too.
  document.addEventListener("pointermove", e => { if (resize?.pointer === e.pointerId) e.buttons ? setBacklogHeight(resize.height + resize.y - e.clientY) : resized(e); });
  document.addEventListener("pointerup", resized);
  document.addEventListener("pointercancel", resized);
  document.addEventListener("keydown", e => {
    const step = e.target.closest?.(".week-board-backlog-resize") && { ArrowUp: 16, ArrowDown: -16 }[e.key];
    if (!step) return;
    e.preventDefault(); e.stopPropagation();
    setBacklogHeight(backlogShown() + step * (e.shiftKey ? 4 : 1));
    storage.set("week-board-backlog-height", backlogHeight);
  });
  document.addEventListener("change", e => {
    if (e.target.id === "calendar-mode") { mode = e.target.value; recenter = true; pinned = null; slid = false; storage.set("calendar-mode", mode); renderView(true); }
    if (e.target.id === "week-board-rows") { boardRows = e.target.value; storage.set("week-board-rows", boardRows); renderView(true); }
    if (e.target.id === "calendar-days") { dayCount = Number(e.target.value); weekends = dayCount !== 5; storage.set("calendar-days", dayCount); recenter = true; slid = false; renderView(true); }
  });
  // The heading follows the month most in view, and more weeks load before either end is reached.
  function monthScrolled(sc) {
    scrollFrame = 0;
    if (mode !== "month" || state.view !== "calendar" || !sc.isConnected) return;
    // The month of the first week in view's last day: the week holding a 1st at the top names that month.
    const head = headBottom(sc), week = [...sc.querySelectorAll(".calendar-week")].find(w => w.getBoundingClientRect().bottom > head + 1);
    if (pinned && week?.dataset.week !== pinned) pinned = null;
    const shown = week && shiftDate(week.dataset.week, 6).slice(0, 7);
    if (!pinned && shown && shown !== anchor.slice(0, 7)) {
      anchor = shown === origin.slice(0, 7) ? origin : `${shown}-01`;
      showPeriod(new Date(`${anchor}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" }));
    }
  }
  // The heading without a redraw, as the view scrolls.
  function showPeriod(text) {
    const heading = document.querySelector(".planning-period h2");
    if (!heading) return;
    heading.firstChild.textContent = text;
    Object.assign(heading.querySelector("input"), { value: anchor });
    heading.querySelector("input").setAttribute("aria-label", text);
  }
  // Week (F0.24-73) and Planner (F0.24-83): the days in view are the first one and as many as Days says, whatever fits
  // on the screen.
  let turned = 0;
  const weekScroll = () => document.querySelector(".calendar-hours-scroll, .week-board-scroll");
  const COLUMN = ".calendar-hours-day, .week-board-day-head";
  const weekColumns = sc => [...(mode === "board" ? sc.querySelector(".week-board-head-row") : sc).querySelectorAll(COLUMN)];
  const columnWidth = sc => sc.querySelector(COLUMN).getBoundingClientRect().width;
  // How much the hours or the row names cover on the left.
  const weekNames = sc => sc.querySelector(".calendar-hour-labels, .week-board-corner").offsetWidth;
  // The all-day strip of these days. The cards in view take the first rows: a card weeks away must not leave an
  // empty row. `stripView` has the days in view when the strip was drawn.
  let stripView = [];
  const inView = (range, view) => !!range && range.start <= view.at(-1) && range.end >= view[0];
  const stripRows = (week, view) => Math.max(0, ...week.segments.filter(s => inView(s.range, view)).map(s => s.lane + 1));
  function stripWeek(cards, days, view) {
    const all = cards.filter(t => !timedCard(t)), seen = new Set(all.filter(t => inView(calendarRange(t), view)));
    return calendarWeeks([...seen, ...all.filter(t => !seen.has(t))], anchor, weekends, { days })[0];
  }
  // The columns and the all-day strip for the days of the run.
  function weekParts(draft) {
    const days = runDays(), view = stripView = shownDays(), cards = [...shownTasks, ...outside.between(days[0], days.at(-1)), ...(draft ? [draft.task] : [])];
    return { days, columns: calendarDaysHTML(cards, days, { ...ctx, titleHTML, draft, eventTile: outside.tile, view }), strip: weekHTML(stripWeek(cards, days, view), draft, view) };
  }
  // Puts the first day in view at the hours' edge.
  function weekPlace(sc) {
    weekStop(); swipe = null; // their goals are places among the days that were drawn
    const index = weekColumns(sc).findIndex(el => el.dataset.calendarDate === shownDays()[0]), width = columnWidth(sc);
    if (!width || index < 0) return; // a hidden page has no widths yet
    sc.scrollLeft = index * width;
    boardSpan = "";
    weekShow(sc, index, width);
    if (mode === "week") weekLanes(sc);
  }
  // A new width makes the columns wider or narrower, and the same day stays first.
  let weekWidth = 0;
  const weekSize = new ResizeObserver(([{ target, contentRect }]) => {
    if (contentRect.width === weekWidth) return;
    weekWidth = contentRect.width;
    if (target.isConnected && weekly()) weekPlace(target);
  });
  // A day out of view takes no focus, no press and no screen reader; a day partly in view does. The day with
  // the focus, or with the card of a drag, stays as it is. The title of an all-day card stays beside the hours.
  let boardSpan = "";
  function weekShow(sc, at, width) {
    const from = Math.floor(at + .02), to = Math.ceil(at - .02) + shownDays().length - 1;
    // The Planner has a cell for each row and day, and nothing changes in it between two days.
    if (boardSpan === `${from} ${to}`) return;
    boardSpan = mode === "board" ? `${from} ${to}` : "";
    const show = (el, first, last = first) => {
      const out = (last < from || first > to) && !el.contains(document.activeElement) && !el.contains(drag?.card ?? null);
      if (el.inert !== out) el.inert = out;
    };
    weekColumns(sc).forEach((el, i) => show(el, i));
    for (const row of sc.querySelectorAll(".week-board-row")) row.querySelectorAll(":scope > .week-board-cell").forEach((el, i) => show(el, i));
    sc.querySelectorAll(".calendar-all-day > .calendar-day").forEach((el, i) => show(el, i));
    for (const el of sc.querySelectorAll(".calendar-all-day > :is(.calendar-task, .calendar-week-draft)")) {
      const first = parseInt(el.style.gridColumnStart) - 1;
      show(el, first, (parseInt(el.style.gridColumnEnd) || first + 2) - 2);
      const cut = `${Math.max(0, Math.round((at - first) * width))}px`;
      if (!el.inert && el.style.getPropertyValue("--calendar-cut") !== cut) el.style.setProperty("--calendar-cut", cut);
    }
  }
  // The all-day strip has the rows of the days in view. The hours stay where they are on the screen.
  function weekLanes(sc) {
    const strip = sc.querySelector(".calendar-all-day"), box = strip.parentElement, before = box.offsetHeight, lanes = String(Math.max(0, ...[...strip.querySelectorAll(":scope > :is(.calendar-task, .calendar-week-draft):not([inert])")].map(el => parseInt(el.style.gridRowStart) - 1)));
    if (strip.style.getPropertyValue("--calendar-lanes") !== lanes) strip.style.setProperty("--calendar-lanes", lanes);
    return box.offsetHeight - before; // the part that shows: many cards scroll in it
  }
  function weekScrolled(sc) {
    scrollFrame = 0;
    const width = weekly() && state.view === "calendar" && sc.isConnected && columnWidth(sc);
    if (!width) return;
    const days = weekColumns(sc), at = sc.scrollLeft / width, first = days[Math.min(days.length - 1, Math.round(at))].dataset.calendarDate;
    if (first !== shownDays()[0]) {
      const monday = dateKey(weekStart(first));
      slid = dayCount >= 5 && first !== monday;
      anchor = dayCount >= 5 && !slid && dateKey(weekStart(origin)) === monday ? origin : first;
      const view = shownDays();
      showPeriod(daysText(view[0], view.at(-1)));
    }
    weekShow(sc, at, width);
    // A fast swipe on a trackpad can come to the last day drawn: more days come at once. A finger waits, as in Month.
    // A glide can go on past them, so they come before the last one is in view.
    const edge = glide ? 3 * width : 1;
    if ((wheeled || glide) && (sc.scrollLeft < edge || sc.scrollLeft > sc.scrollWidth - sc.clientWidth - edge)) weekSettled(sc, true);
  }
  // Week's own movement towards a day. A new goal keeps the speed, so turns of the wheel that follow each other
  // are one movement: the browser's smooth scroll starts again from a stop at each of them (F0.24-77).
  // `swipe`: how far the wheel or the trackpad went a moment ago, when, and the goal of the glide that it stopped.
  let glide = null, swipe = null;
  function weekStop() { glide?.sc.removeAttribute("data-gliding"); glide = null; }
  // `speed`: of the finger that lets the days go, in pixels for each millisecond. The days then only slow down.
  function weekGlide(sc, to, speed = 0) {
    swipe = null;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const end = Math.max(0, Math.min(sc.scrollWidth - sc.clientWidth, to));
      sc.scrollLeft = end;
      // Past the days drawn: more days come at once, or the next turn of a fast wheel is lost.
      if (to !== end) { weekScrolled(sc); sc.scrollLeft += to - end; }
      return;
    }
    if (glide?.sc === sc) { glide.to = to; return; }
    weekStop();
    const far = Math.abs(to - sc.scrollLeft), pull = speed ? Math.min(.05, Math.max(.006, Math.abs(speed) / far)) : .012;
    const g = glide = { sc, to, x: sc.scrollLeft, at: sc.scrollLeft, speed: Math.sign(speed) * Math.min(Math.abs(speed), pull * far), time: performance.now() };
    sc.setAttribute("data-gliding", "");
    requestAnimationFrame(function step(time) {
      if (glide !== g) return;
      // Another scroll, a press on a card or a redraw takes over.
      if (!sc.isConnected || drag || Math.abs(sc.scrollLeft - g.at) > 1) return weekStop();
      // It slows down towards its goal and does not go past it: most of the way in a quarter of a second.
      const ms = Math.min(50, Math.max(0, time - g.time)), fade = Math.exp(-pull * ms), far = g.x - g.to, push = g.speed + pull * far;
      g.time = time;
      g.x = g.to + (far + push * ms) * fade;
      g.speed = (g.speed - pull * push * ms) * fade;
      const there = Math.abs(g.x - g.to) < .5 && Math.abs(g.speed) < .02;
      sc.scrollLeft = there ? g.to : g.x;
      g.at = sc.scrollLeft;
      if (there) { weekStop(); settle(sc); } else requestAnimationFrame(step);
    });
  }
  // A scroll came to rest. Between two days a swipe goes on to the next one in its direction, and any other scroll
  // to the nearest. A finger that lets the days go does this itself (weekFling).
  function weekAlign(sc) {
    const width = weekly() && state.view === "calendar" && sc.isConnected && !drag && !touching && !glide && columnWidth(sc);
    if (width) {
      const at = sc.scrollLeft / width, from = swipe && performance.now() - swipe.time < 1000 ? swipe : {}, way = Math.abs(from.x) > Math.abs(from.y) ? from.x : 0;
      // The last place is not always at a day: there the days wait for more days. A glide adds them on its way.
      const to = !way && Number.isFinite(from.goal) ? Math.round(from.goal / width) * width : Math.min(sc.scrollWidth - sc.clientWidth, (!way ? Math.round(at) : way > 0 ? Math.ceil(at - .1) : Math.floor(at + .1)) * width);
      if (Math.abs(sc.scrollLeft - to) > 1) { weekGlide(sc, to); return true; }
    }
  }
  // A finger lets the days go: they go on as far as its speed takes them, and rest on a day.
  function weekFling(sc, speed) {
    const width = weekly() && state.view === "calendar" && sc.isConnected && columnWidth(sc);
    if (!width) return;
    const at = sc.scrollLeft / width, end = Math.round(at + speed * 325 / width);
    weekGlide(sc, (Math.abs(speed) < .1 ? Math.round(at) : speed > 0 ? Math.max(Math.ceil(at), end) : Math.min(Math.floor(at), end)) * width, speed);
  }
  // Shift and a notch of the wheel, or an arrow key, go a whole day on.
  function weekTurn(sc, days) {
    const width = columnWidth(sc);
    if (width) weekGlide(sc, (Math.round((glide ? glide.to : sc.scrollLeft) / width) + days) * width);
  }
  // A press in the middle of a movement: its day stays in view, or its new event or card would open out of view.
  const weekNear = (sc, day) => {
    const width = columnWidth(sc), i = weekColumns(sc).findIndex(el => el.dataset.calendarDate === day);
    const fit = Math.min(shownDays().length, Math.ceil((sc.clientWidth - weekNames(sc)) / width - .02));
    return Math.min(i, Math.max(i - fit + 1, Math.round((glide ? glide.to : sc.scrollLeft) / width))) * width;
  };
  function showDay(day) {
    const sc = weekScroll(), to = weekNear(sc, day);
    if (to >= 0 && Math.abs(sc.scrollLeft - to) > 1) { weekStop(); sc.scrollLeft = to; weekScrolled(sc); }
  }
  function weekWheel(sc, e) {
    const delta = (e.deltaX || e.deltaY) * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 120 : 1);
    // A notch is 120, less on a page that is zoomed in. Smaller steps, as of a trackpad, add up to one.
    const notch = Math.abs(delta) >= 60;
    turned = notch ? 0 : Math.sign(delta) === Math.sign(turned) ? turned + delta : delta;
    const days = notch ? Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / 120)) : Math.trunc(turned / 120);
    if (!days) return;
    turned = 0;
    weekTurn(sc, days);
  }
  // The same place among other days, also in the middle of a movement, which goes on. A write without need would stop a scroll.
  function weekShift(sc, left, by) {
    if (!by) return;
    sc.scrollLeft = left + by;
    if (swipe) swipe.goal += by;
    if (glide) Object.assign(glide, { x: glide.x + by, to: glide.to + by, at: sc.scrollLeft });
  }
  // What tells a button or a field from the others, also after its card is drawn again.
  const controlName = el => [el.closest(".week-board-row")?.dataset.row, el.name, el.className, el.getAttribute("aria-label"), el.dataset.date, el.dataset.calendarEvent, el.dataset.calendarEnd, el.closest("[data-calendar-card]")?.dataset.calendarCard].join();
  // Makes the children of an element these ones. What stays is the same element, so it keeps its focus.
  function keepChildren(parent, name, wanted) {
    const old = new Map([...parent.children].map(el => [name(el), el])), names = new Set(wanted.map(([key]) => key));
    for (const [key, el] of old) if (!names.has(key)) el.remove();
    let at = parent.firstElementChild;
    for (const [key, html] of wanted) {
      const el = old.get(key);
      if (el && el === at) at = at.nextElementSibling;
      else if (el) parent.insertBefore(el, at);
      else if (at) at.insertAdjacentHTML("beforebegin", html());
      else parent.insertAdjacentHTML("beforeend", html());
    }
  }
  // The Planner at rest: days are added near an end, and its rows and cards fit the days in view. While the days still
  // move they are only added, so no row changes its height then.
  function boardSettled(sc, width, going) {
    const table = sc.firstElementChild, old = weekColumns(sc).map(el => el.dataset.calendarDate), view = shownDays(), first = old.indexOf(view[0]), room = weekends ? 14 : 10;
    const days = first >= room && old.length - first - view.length >= room ? old : runDays();
    // While the days move, the rows keep their heights, also when the days that they fit leave the grid.
    if (going) table.style.gridTemplateRows ||= [...table.querySelectorAll(".week-board-corner, .week-board-row")].map(el => `${el.getBoundingClientRect().height}px`).join(" ");
    if (days === old && (going || view.join() === boardView.join())) { if (!going) table.style.gridTemplateRows = ""; return; }
    if (!going) boardView = view;
    const parts = boardDrawn = boardParts(days, boardView), left = sc.scrollLeft, held = sc.contains(document.activeElement), focus = held && controlName(document.activeElement);
    // The row at the top stays there, whatever the rows above it do.
    const edge = table.querySelector(".week-board-corner").getBoundingClientRect().bottom, top = () => kept?.firstElementChild.getBoundingClientRect().top;
    const kept = [...table.querySelectorAll(".week-board-row")].find(row => row.firstElementChild.getBoundingClientRect().bottom > edge + 1 && parts.rows.has(row.dataset.row)), before = top();
    const names = ["", () => ""];
    // The rows slide to their new places.
    slideMoves([...table.querySelectorAll(".week-board-row")], () => {
      keepChildren(table.firstElementChild, cellDay, [names, ...days.map(one => [one, () => parts.head(one)])]);
      keepChildren(table, el => el.dataset.row ?? "", [names, ...[...parts.rows].map(([key, row]) => [key, () => boardRow(row, days)])]);
      for (const el of table.querySelectorAll(".week-board-row")) {
        const row = parts.rows.get(el.dataset.row);
        keepChildren(el, cellDay, [names, ...days.map(one => [one, () => row.cell(one)])]);
        for (const cell of el.querySelectorAll(":scope > .week-board-cell")) {
          cell.toggleAttribute("data-far", !boardView.includes(cellDay(cell)));
          boardCell(cell, row);
        }
      }
      table.toggleAttribute("data-events", parts.rows.has("events"));
      table.style.setProperty("--week-board-run", days.length);
      if (!going) table.style.gridTemplateRows = "";
      document.querySelector(".week-board-empty").hidden = !parts.empty;
      const moved = kept && top() - before;
      if (moved) sc.scrollTop += moved;
    });
    weekShift(sc, left, (days.indexOf(view[0]) - first) * width);
    boardSpan = "";
    weekShow(sc, sc.scrollLeft / width, width);
    // The focus stays in the box that scrolls, so the arrow keys go on: on the same button of a card that is in another
    // cell now, if that is in view.
    if (held && !sc.contains(document.activeElement)) ([...sc.querySelectorAll(".week-board-cell :is(button, input, select)")].find(el => controlName(el) === focus && !el.closest("[inert]")) || sc).focus({ preventScroll: true });
  }
  // As in Month, days are added once a scroll settles. The columns that stay are the same elements, so they
  // keep their focus. A new event in view keeps the days as they are; out of view it goes with its day.
  // `going`: the days still move.
  function weekSettled(sc, going = false) {
    const width = weekly() && state.view === "calendar" && sc.isConnected && !drag && !touching && columnWidth(sc);
    if (!width) return;
    if (mode === "board") return boardSettled(sc, width, going);
    const shift = weekLanes(sc), old = weekColumns(sc), days = old.map(el => el.dataset.calendarDate), view = shownDays(), first = days.indexOf(view[0]);
    const room = weekends ? 14 : 10, strip = sc.querySelector(".calendar-all-day"), held = sc.contains(document.activeElement);
    // The rows of the strip are for the days in view when it was drawn: after a swipe some can be empty.
    // A strip with the focus waits, or the focus would move at each step of an arrow key.
    const gap = !strip.contains(document.activeElement) && stripRows(stripWeek([...shownTasks, ...outside.between(days[0], days.at(-1))], days, view), view) < Number(strip.style.getPropertyValue("--calendar-lanes"));
    if (first >= room && days.length - first - view.length >= room && !gap || view.includes(create.draftDay())) {
      // Every write stops a smooth scroll that a slow frame holds up, and would leave the week between two days.
      if (shift) { sc.scrollTop += shift; if (!glide) weekPlace(sc); }
      return;
    }
    const draft = create.weekDraft(runDays()), run = weekParts(draft), left = sc.scrollLeft, kept = new Map(old.map(el => [el.dataset.calendarDate, el]));
    for (const [day, el] of kept) if (!run.days.includes(day)) el.remove();
    let last = sc.querySelector(".calendar-hour-labels");
    run.days.forEach((day, i) => {
      if (!kept.has(day)) last.insertAdjacentHTML("afterend", run.columns[i]);
      last = last.nextElementSibling;
    });
    // The strip is drawn again, because a bar can go through all of it: its focus goes back to the same button.
    const focus = strip.contains(document.activeElement) && controlName(document.activeElement);
    strip.outerHTML = run.strip;
    sc.closest(".calendar-hourly").style.setProperty("--calendar-run", run.days.length);
    if (focus) [...sc.querySelectorAll(".calendar-all-day :is(button, input)")].find(el => controlName(el) === focus)?.focus({ preventScroll: true });
    sc.scrollTop += shift;
    weekShift(sc, left, (run.days.indexOf(view[0]) - first) * width);
    weekShow(sc, sc.scrollLeft / width, width);
    weekLanes(sc);
    now.restore();
    if (draft) create.restoreWeek();
    // The focus stays in the box that scrolls, so the arrow keys go on.
    if (held && !sc.contains(document.activeElement)) liveMatch(".calendar-all-day .calendar-day > button")?.focus({ preventScroll: true });
  }
  // Weeks are added once a scroll settles: iOS ignores a scroll position set while a fling runs, so
  // weeks added mid-fling moved the view by months, again and again (F0.22-99).
  function monthExtend(sc) {
    if (mode !== "month" || state.view !== "calendar" || !sc.isConnected || drag?.active || touching) return;
    const room = sc.clientHeight * .75, before = sc.scrollTop < room, after = sc.scrollHeight - sc.scrollTop - sc.clientHeight < room;
    if (!before && !after) return;
    // Only the new weeks are added (the far end is dropped past 60 weeks), so focus stays.
    const keep = monthPosition(), more = 13, cap = 60, old = span, oldFirst = dateKey(weekStart(old.from)), oldLast = shiftDate(oldFirst, (old.count - 1) * 7);
    span = before ? { from: shiftDate(oldFirst, -more * 7), count: old.count + more } : { ...old, count: old.count + more };
    if (span.count > cap) span = before ? { ...span, count: cap } : { from: shiftDate(dateKey(weekStart(span.from)), (span.count - cap) * 7), count: cap };
    const all = calendarWeeks(monthItems(), anchor, weekends, span), keys = new Set(all.map(w => w.days[0])), calendar = sc.querySelector(".calendar");
    const html = weeks => weeks.map(week => weekHTML(week)).join("");
    calendar.querySelectorAll(".calendar-week").forEach(w => { if (!keys.has(w.dataset.week)) w.remove(); });
    // The old edge week is redrawn too: a card running on past it changes which end has a grip.
    const edge = calendar.querySelector(`.calendar-week[data-week="${before ? oldFirst : oldLast}"]`), edgeWeek = all.find(w => w.days[0] === (before ? oldFirst : oldLast));
    if (edge && edgeWeek && !edge.contains(document.activeElement)) edge.outerHTML = html([edgeWeek]);
    if (before) sc.querySelector(".calendar-weekdays").insertAdjacentHTML("afterend", html(all.filter(w => w.days[0] < oldFirst)));
    else calendar.insertAdjacentHTML("beforeend", html(all.filter(w => w.days[0] > oldLast)));
    scrollToWeek(keep);
  }
  // A day chosen in the heading's picker is always shown, even the one it already holds (the picker
  // only reports a change); Month puts that day's week at the top.
  document.addEventListener("click", e => {
    const day = e.target.closest(".date-picker-popover [data-date-value]")?.dataset.dateValue;
    if (!day || mode === "agenda" || state.view !== "calendar" || !document.querySelector('.period-field [data-date-picker][aria-expanded="true"]')) return;
    setTimeout(() => { setAnchor(day, mode === "month" ? dateKey(weekStart(day)) : null); renderView(true); });
  }, true);
  // A finger resting mid-scroll is no settled scroll either: weeks wait for it to lift.
  let settled = 0, touching = false, wheeled = false;
  const settle = sc => { clearTimeout(settled); settled = setTimeout(() => {
    if (!weekly()) return monthExtend(sc);
    if (state.taskReordering) return settle(sc); // a row that a person drags keeps its place
    if (!glide && !weekAlign(sc)) { weekSettled(sc); weekAlign(sc); } // a glide settles at its end
  }, weekly() && wheeled ? 70 : 150); };
  document.addEventListener("scroll", e => {
    if (!(e.target instanceof Element && e.target.matches(".calendar-scroll, .calendar-hours-scroll"))) return;
    if (!scrollFrame) scrollFrame = requestAnimationFrame(() => (weekly() ? weekScrolled : monthScrolled)(e.target));
    settle(e.target);
  }, true);
  // A turn of the wheel starts a scroll before its first scroll event: days added in between would stop it.
  document.addEventListener("wheel", e => {
    const sc = weekScroll(); if (!sc?.contains(e.target)) return;
    wheeled = true; settle(sc);
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !state.toolDragging) { e.preventDefault(); weekWheel(sc, e); return; }
    // The last movement counts most: what went before fades in a tenth of a second.
    const time = performance.now(), old = swipe ?? { x: 0, y: 0, time, goal: NaN }, fade = Math.exp((old.time - time) / 100), aside = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    swipe = { x: old.x * fade + e.deltaX, y: old.y * fade + e.deltaY, time, goal: (glide ? glide.to : aside ? NaN : old.goal) + e.deltaX };
    weekStop();
  }, { capture: true, passive: false });
  document.addEventListener("keydown", e => {
    const sc = weekScroll(), days = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!days || e.defaultPrevented || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !sc?.contains(e.target) || e.target.matches("input, textarea, select")) return;
    e.preventDefault();
    wheeled = true;
    weekTurn(sc, days);
  });
  document.addEventListener("pointerdown", e => {
    const day = glide && e.target.closest?.(".calendar-hours-day, .week-board-cell[data-calendar-date]");
    if (day) weekGlide(glide.sc, weekNear(glide.sc, day.dataset.calendarDate));
  }, true);
  // A card that waits for its long press does not hold the finger yet.
  installAxisLockedScroll(".calendar-hours-scroll, .week-board-scroll", { sideways: true, busy: () => state.taskReordering || drag && (drag.armed || !drag.hold), release: weekFling });
  document.addEventListener("touchstart", e => { if (e.target instanceof Element && e.target.closest(".calendar-scroll")) { touching = true; wheeled = false; weekStop(); } }, { capture: true, passive: true });
  for (const type of ["touchend", "touchcancel"])
    document.addEventListener(type, e => {
      if (!touching || e.touches?.length) return;
      touching = false;
      const sc = weekScroll() || monthScroll();
      if (sc) settle(sc);
    }, { capture: true, passive: true });
  function click(action, el) {
    if (action === "calendar-today") {
      if (mode === "agenda") {
        // Tomorrow, Next week and Next month start after today: the same length of days, one back, holds it.
        const range = agendaRange({ quick }, localDate());
        picked = localDate() < range.from ? shiftAgendaRange(range, -1) : null;
        fromStart();
      } else setAnchor(localDate());
      renderView(true); return true;
    }
    if (action === "month-prev" || action === "month-next") {
      const direction = action === "month-prev" ? -1 : 1;
      if (mode === "agenda") picked = shiftAgendaRange(agendaRange({ quick, ...picked }, localDate()), direction);
      else if (weekly()) { const from = slid; setAnchor(shiftDate(anchor, direction * (dayCount < 5 ? dayCount : 7))); slid = from; }
      else { const date = new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + direction); setAnchor(dateKey(date.getTime())); }
      renderView(true); stepIn(document.querySelector("#view-content :is(.calendar-scroll, .calendar-agenda)"), direction); return true;
    }
    if (action === "date-task") {
      const defaults = { due: el.dataset.date };
      if (mode === "week") create.startWeek(defaults);
      else ctx.taskDialog(null, defaults);
      return true;
    }
    return false;
  }
  return { render, click };
}
