// Trackers: a card that holds entries over time, such as a weight, a workout or a habit. The person says what an entry holds.
// This module has the form, the Log panel, the part of the card with the chart, and the tiles of Overview.
import { PRESETS, TRACKER, addDays, dayCount, daysOf, entryText, fieldText, isNumber, isOffered, isTracker, lastChange, logTrackers, periods, readEntries, readFields, readLine, readValue, shownNumber, shownTrend, trackerFault, trackerFor, trend, writeLine, yearly } from "./tracker-model.js";
import { barChart, dayChart, lineChart } from "./tracker-chart.js";
import { weekPlans } from "./tracker-week.js";
import { anchoredPanel } from "./anchored-panel.js";
import { allowsTextAutofocus } from "./open-focus.js";
import { formatDayTitle } from "./format-date.js";
import { fromSource } from "./source-join.js";
import { localDate } from "./task-visibility.js";
import { typeIcon } from "./task-types.js";
import { randomUUID } from "./uuid.js";

const KINDS = [["number", "Number"], ["choice", "Choice"], ["scale", "Scale"], ["text", "Text"]];
const DETAIL = { number: "Unit", choice: "Run, Swim", scale: "1-5", text: "" };
const SHOWS = [["line", "Line"], ["total", "Total"], ["days", "Days"], ["week", "Week"]];
const RANGES = [[30, "30 days"], [90, "90 days"], [365, "1 year"], [0, "All"]];
const MANY = 8; // more choices than this are a list with a search, not buttons
const THERE = "This entry is there already. Change its time, or close this panel.";
const NOW = { day: "today", week: "this week", month: "this month" };

export function trackers(ctx) {
  const { state, esc, icon, api, route, task, toast, refresh, taskDialog, showDialog, closeDialog, dialogHead, flushTask, patchTask } = ctx;
  const panel = anchoredPanel(ctx), looks = new Map(); // what a person chose to see in a card: the choice, the field, the range, all entries
  const pills = (name, choices, chosen) => `<div class="tracker-pills">${choices.map(([value, text]) => `<label><input type="radio" name="${esc(name)}" value="${esc(value)}" ${String(value) === String(chosen) ? "checked" : ""}><span>${esc(text)}</span></label>`).join("")}</div>`;
  const list = (attributes, choices, chosen, name) => `<select ${attributes} aria-label="${esc(name)}" ${choices.length > MANY ? 'data-select-search="Search…"' : ""}>${choices.map(([value, text]) => `<option value="${esc(value)}" ${value === chosen ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`;
  const group = (name, html) => `<fieldset class="field tracker-group"><legend>${esc(name)}</legend>${html}</fieldset>`;
  const openCard = (id) => document.querySelector("#task-form")?.dataset.id === id;
  const unreadHTML = (unread) => (unread.length ? `<p class="field-hint tracker-unread" role="note">${unread.length === 1 ? "1 line is" : `${unread.length} lines are`} not read. Correct ${unread.length === 1 ? "it" : "them"} in the text: ${unread.slice(0, 3).map((line) => `<code>${esc(line)}</code>`).join(", ")}</p>` : "");
  const plans = weekPlans({ ...ctx, openCard, unreadHTML });

  function facts(card) {
    const fault = trackerFault(card), { log, show: shown, per: each, goal } = fault ? {} : card;
    const fields = readFields(log, shown), look = looks.get(card.id) || {}, { entries: every, unread } = readEntries(card.body, fields), today = localDate();
    const numbers = fields.filter(isNumber), field = numbers.find(({ name }) => name === look.field) || numbers[0] || null;
    const show = shown || (field ? "line" : "days"), per = show === "days" && each === "day" ? "week" : each || "week";
    // The first choice says what an entry is about, such as the exercise. A line of two exercises says nothing, so it
    // has the newest one until a person takes another. A total and the days have all of them.
    const choice = fields.find(({ kind }) => kind === "choice"), about = (entry) => entry?.values[choice.name] ?? "", found = new Set(choice ? every.map(about) : []), used = choice ? choice.options.filter((one) => found.has(one)) : [];
    const pick = used.length < 2 ? "" : look.pick === "" || used.includes(look.pick) ? look.pick : show === "line" ? about(every.findLast(about)) : "", entries = pick ? every.filter((entry) => about(entry) === pick) : every;
    const points = field ? entries.filter(({ values }) => Object.hasOwn(values, field.name)).map(({ at, values }) => ({ at, value: values[field.name] })) : [], levels = trend(points);
    points.forEach((point, i) => { point.trend = levels[i]; });
    const usual = !points.length || points.at(-1).at.slice(0, 10) > addDays(today, -90) ? 90 : 0, range = look.range ?? usual;
    // The goal of a total is for all the entries together.
    return { card, fault, fields, look, every, entries, unread, today, choice, used, pick, numbers, field, show, per, points, usual, range, unit: field ? field.unit || "" : "", goal: pick && show !== "line" ? null : goal ?? null };
  }
  // The number that a person looks for, and the words below it.
  function now({ show, per, points, field, entries, unit, goal, today, pick }, short) {
    const words = (...parts) => [short && pick, ...parts].filter(Boolean).join(", ");
    if (show === "line") {
      if (!points.length) return ["–", unit, words(entries.length ? `No ${field.name} yet` : "No entries yet")];
      const { value, trend: level } = points.at(-1), since = lastChange(points), change = since ? `${since.value >= 0.05 ? "+" : ""}${shownTrend(since.value)} in ${since.days} days` : "";
      return [shownNumber(value), field.kind === "scale" ? `of ${field.max}` : unit, words(!short && points.length > 1 && `Trend ${shownTrend(level)}${unit ? ` ${unit}` : ""}`, change)];
    }
    const value = show === "days" ? dayCount(entries, per, today) : periods(entries, field, per, 1, today)[0].value, one = value === 1;
    return [shownNumber(value), show === "days" ? (one ? "day" : "days") : field ? unit : one ? "entry" : "entries", words(`${goal ? `of ${shownNumber(goal)} ` : ""}${NOW[per]}`)];
  }
  function chart({ card, show, per, points, field, entries, unit, goal, today, pick, ...one }, small = false) {
    const name = `${card.title}${pick ? `, ${pick}` : ""}: ${show === "line" ? `${field.name} over time` : show === "total" ? `${field ? field.name : "entries"} for each ${per}` : "days with an entry"}`;
    if (show === "days") return dayChart({ days: new Set(entries.map(({ at }) => at.slice(0, 10))), today, name, small });
    if (show === "total") return barChart({ list: periods(entries, field, per, small ? 8 : per === "day" ? 30 : 12, today), goal, unit: field ? unit : "", name, small });
    const range = small ? one.usual : one.range, from = range ? addDays(today, 1 - range) : points[0]?.at.slice(0, 10) || today, seen = points.filter(({ at }) => at.slice(0, 10) >= from);
    const to = seen.length && seen.at(-1).at.slice(0, 10) > today ? seen.at(-1).at.slice(0, 10) : today;
    return seen.length ? lineChart({ points: seen, from, to, goal, unit, name, small }) : small ? "" : `<p class="field-hint">${points.length ? "No entry in this time." : `The line starts with your first ${entries.length ? field.name : "entry"}.`}</p>`;
  }
  const when = (at) => `${formatDayTitle(`${at.slice(0, 10)}T12:00`)}${at.length > 10 ? ` ${at.slice(11)}` : ""}`;
  const nowHTML = (one, short = false) => { const [value, unit, words] = now(one, short); return `<div class="tracker-now"><div><strong>${esc(value)}</strong>${unit ? ` <span>${esc(unit)}</span>` : ""}</div><small>${esc(words)}</small></div>`; };
  // On Overview the button has an address, so the focus finds it again after a log, and a name of its own.
  const logButton = (tile = null) => `<button type="button" class="button${tile ? `" id="log-${esc(tile.id)}" aria-label="Log ${esc(tile.title)}"` : ' primary"'} data-tracker="log" aria-haspopup="dialog" aria-expanded="false">${icon("plus")}Log</button>`;
  const choices = (key, list, chosen, name) => `<div class="tracker-choices" role="group" aria-label="${esc(name)}">${list.map(([value, text]) => `<button type="button" data-tracker="look" data-key="${key}" data-value="${esc(value)}" aria-pressed="${value === chosen}">${esc(text)}</button>`).join("")}</div>`;

  // A file that a person changed by hand can have a wrong setting. The form corrects it.
  const faultHTML = (fault) => `<p class="field-hint" role="note">${esc(fault)}</p><button type="button" class="button" data-tracker="edit">${icon("settings")}Correct</button>`;

  const entriesHTML = (list, fields, time, pick = "") => `<ul class="tracker-entries">${list.map((entry) => `<li><button type="button" data-tracker="entry" data-line="${esc(entry.raw)}" aria-haspopup="dialog" aria-expanded="false" title="Change this entry"><strong>${esc(entryText(entry, fields) || pick)}</strong><span>${esc(entry.note)}</span><time datetime="${esc(entry.at.replace(" ", "T"))}">${esc(time(entry.at))}</time></button></li>`).join("")}</ul>`;

  // The part of an open card between its fields and its text.
  function cardHTML(card) {
    const one = facts(card);
    if (one.fault) return `<section class="tracker" data-tracker-card="${esc(card.id)}" aria-label="Entries">${faultHTML(one.fault)}</section>`;
    if (one.show === "week") return plans.html(card, true);
    const { entries, unread, numbers, field, show, look, points, range, choice, used, pick } = one, fields = pick && one.fields.length > 1 ? one.fields.filter((field) => field !== choice) : one.fields, last = [...entries].reverse(), rows = look.all ? last : last.slice(0, 5);
    return `<section class="tracker" data-tracker-card="${esc(card.id)}" aria-label="Entries">
      <div class="tracker-head">${nowHTML(one)}<button type="button" class="icon-button" data-tracker="edit" aria-label="Change this tracker" title="Change this tracker">${icon("settings")}</button>${logButton()}</div>
      ${used.length > 1 ? list("data-tracker-pick", [["", `${choice.name}: all`], ...used.map((name) => [name, name])], pick, choice.name) : ""}
      ${show !== "days" && numbers.length > 1 ? choices("field", numbers.map(({ name }) => [name, name]), field.name, "Field of the chart") : ""}
      ${show === "line" && points.length ? `<div class="tracker-tools">${choices("range", RANGES, range, "Time of the chart")}<div class="tracker-key" aria-hidden="true"><span><i class="line"></i>Trend</span><span><i class="dot"></i>${esc(field.name)}</span></div></div>` : ""}
      ${chart(one)}
      ${rows.length ? entriesHTML(rows, fields, when, pick) : ""}
      ${last.length > 5 ? `<button type="button" class="text-link" data-tracker="look" data-key="all" data-value="${look.all ? "" : "1"}">${look.all ? "Show fewer" : `Show all ${last.length} entries`}</button>` : ""}
      ${unreadHTML(unread)}
    </section>`;
  }
  // New has a Log for each tracker, the last used one first. On Overview the button is on the tile.
  function menuHTML() {
    const last = (card) => daysOf(card).entries.at(-1)?.at || "", list = state.view === "overview" ? [] : logTrackers(state, localDate());
    return list.sort((a, b) => (last(a) > last(b) ? -1 : 1)).map((card) => `<button type="button" data-tracker="log" data-tracker-card="${esc(card.id)}" aria-haspopup="dialog">${typeIcon(icon, state.config, card.type)}Log ${esc(yearly(card.title).name)}</button>`).join("");
  }
  // The trackers of this project, first on Overview. That of a past year leaves when a later one is there.
  function tilesHTML() {
    const today = localDate(), list = state.tasks.filter((card) => isTracker(card) && !card.archived && !fromSource(state, card) && (yearly(card.title).year > today || isOffered(card, state.tasks, today))).sort((a, b) => (a.created < b.created ? -1 : 1)); // a new one comes last
    const week = (card) => card.show === "week" && !trackerFault(card), rest = list.filter((card) => !week(card));
    return list.filter(week).map((card) => plans.html(card)).join("") + (rest.length ? `<div class="tracker-tiles">${rest.map((card) => {
      const one = facts(card), last = one.entries.at(-1);
      return `<section class="tracker-tile" data-tracker-card="${esc(card.id)}" aria-label="${esc(card.title)}"><header><button type="button" data-action="task-open" data-id="${esc(card.id)}" title="Open the card">${typeIcon(icon, state.config, card.type)}<span>${esc(card.title)}</span></button><small>${last ? esc(when(last.at)) : ""}</small></header>${one.fault ? faultHTML(one.fault) : `<div class="tracker-middle">${nowHTML(one, true)}<div class="tracker-small">${chart(one, true)}</div></div>${logButton(card)}`}</section>`;
    }).join("")}</div>` : "");
  }

  // The text of the open card is saved: a line that a person typed there is an entry too.
  function cardSaved(id) {
    const card = task(id), section = openCard(id) && document.querySelector(".task-dialog .tracker");
    if (section && isTracker(card) && !panel.element && !plans.busy() && !section.contains(document.activeElement)) section.outerHTML = cardHTML(card);
  }
  // One change of the entries goes to the server, which changes that line in the file of now.
  async function save(id, url, change) {
    const form = openCard(id) && document.querySelector("#task-form");
    if (form) form.inert = true; // words typed now would be saved with the text from before, without the new line
    try {
      if (form && !(await flushTask())) throw new Error("The text of this card is not saved yet. Save it, and then log again.");
      await api(url, { method: "POST", body: change });
      // A card that shows one choice goes to the choice of this entry, so the person sees it there. After a change of project the card is not here.
      const card = change.add && task(id), { pick, choice, fields, show, look } = card ? facts(card) : {};
      if (pick || (choice && show === "line" && look.pick !== "")) looks.set(id, { ...look, pick: readLine(change.add, fields).values[choice.name] ?? "" });
      panel.close(true);
      await refresh();
    } finally { if (form) form.inert = false; }
    if (!openCard(id)) return;
    taskDialog(id, {}, true);
    if (allowsTextAutofocus()) document.querySelector('.tracker [data-tracker="log"]')?.focus({ preventScroll: true });
  }
  let told = null; // the last message: a new one takes its place, so there is one Undo
  const undo = (id, url, change) => ({ label: "Undo", run: () => save(id, url, change).catch((error) => toast(error.message, true)) });

  // The entries of one day, from its line in the Calendar.
  function dayPanel(button, card, day) {
    const { fields, days } = daysOf(card), log = logTrackers(state, day).includes(card);
    const el = panel.show(button, `${yearly(card.title).name}, ${formatDayTitle(`${day}T12:00`)}`, `<div class="tracker-day" data-tracker-card="${esc(card.id)}">${entriesHTML(days.get(day) || [], fields, (at) => at.slice(11))}<div class="tracker-log-foot"><button type="button" class="button" data-action="task-open" data-id="${esc(card.id)}">Open the card</button>${log ? `<button type="button" class="button primary" data-tracker="log" data-day="${esc(day)}" aria-haspopup="dialog">${icon("plus")}Log</button>` : ""}</div></div>`, 340);
    el?.querySelector('[data-action="task-open"]').addEventListener("click", () => panel.close(true)); // the card then gives the focus back to the line
  }
  function logPanel(button, card, entry = null, given = "") {
    const url = route("tasks", card.id), { fields, every: entries, choice, pick } = facts(card), moment = new Date(), today = localDate(moment), day = entry ? entry.at.slice(0, 10) : given || today;
    // The time of now says nothing about another day.
    const time = entry ? entry.at.slice(11) : day !== today ? "" : `${String(moment.getHours()).padStart(2, "0")}:${String(moment.getMinutes()).padStart(2, "0")}`;
    // A new entry starts with the values of the last one, and of the last one of the same choice, such as the load of
    // this exercise. A scale and a text with words start empty, because old words are not true today. "12/12/10" has none.
    const about = (one) => one?.values[choice?.name] ?? "", start = (chosen) => {
      const last = entries.findLast((one) => about(one) === chosen);
      return fields.map(({ name, kind }) => { const old = name === choice?.name ? chosen : last?.values[name] ?? ""; return kind === "scale" || (kind === "text" && /\p{L}/u.test(old)) ? "" : old; });
    };
    const filled = entry ? fields.map(({ name }) => entry.values[name] ?? "") : start(pick || about(entries.findLast(about)));
    const control = (field, i) => {
      const { name, kind, unit, options, min, max } = field, now = filled[i];
      if (kind === "choice" && options.length > MANY) return `<label class="field tracker-group"><span>${esc(name)}</span>${list(`name="value-${i}"`, [["", "–"], ...options.map((one) => [one, one])], now, name)}</label>`;
      if (kind === "choice" || (kind === "scale" && max - min <= 10)) return group(name, pills(`value-${i}`, kind === "choice" ? options.map((one) => [one, one]) : Array.from({ length: max - min + 1 }, (_, n) => [min + n, min + n]), now));
      return `<label class="field"><span>${esc(name)}</span><span class="tracker-input"><input name="value-${i}" value="${esc(now)}" autocomplete="off" ${kind === "text" ? 'maxlength="300"' : 'inputmode="decimal"'}>${unit ? `<em>${esc(unit)}</em>` : ""}</span></label>`;
    };
    const el = panel.show(button, card.title, `<form class="tracker-log"><div class="tracker-values">${fields.map(control).join("")}</div>
      <div class="tracker-when"><label class="field"><span>Day</span><input type="date" name="day" value="${esc(day)}" required></label><label class="field"><span>Time</span><input type="time" name="time" value="${esc(time)}"></label></div>
      <p class="field-hint" data-tracker-year role="status"></p>
      <label class="field"><span>Note</span><input name="note" value="${esc(entry?.note || "")}" maxlength="500" autocomplete="off"></label>
      <p class="form-error hidden" role="alert"></p>
      <div class="tracker-log-foot">${entry ? `<button type="button" class="button" data-tracker-delete>${icon("trash")}Delete</button>` : ""}<button type="submit" class="button primary">${entry ? "Save" : "Log"}</button></div></form>`, 340, { at: button.getBoundingClientRect() }); // it can lie over its button, so a phone shows it whole
    if (!el) return;
    const form = el.querySelector("form"), first = form.querySelector('.tracker-values input:not([type="radio"])');
    if (first && allowsTextAutofocus()) { first.focus({ preventScroll: true }); first.select(); }
    // Another choice has its own last values. What a person gave stays.
    if (choice && !entry) form.addEventListener("change", ({ target }) => {
      if (target.name !== `value-${fields.indexOf(choice)}`) return;
      const data = new FormData(form);
      start(target.value).forEach((next, i) => {
        if (fields[i] === choice || String(data.get(`value-${i}`) ?? "") !== String(filled[i])) return;
        filled[i] = next;
        for (const one of form.querySelectorAll(`[name="value-${i}"]`)) if (one.type === "radio") one.checked = one.value === String(next); else one.value = next;
      });
    });
    const read = () => {
      const data = new FormData(form), values = {}, text = (name) => String(data.get(name) ?? "").trim();
      fields.forEach((field, i) => {
        const given = text(`value-${i}`);
        if (!given) return;
        const value = readValue(field, given);
        if (value === undefined) throw new Error(`Pencils cannot read “${given}” as ${field.name}. ${field.kind === "scale" ? `Write a number from ${field.min} to ${field.max}.` : "Write a number such as 1234 or 12.5."}`);
        if (field.kind === "text" && given.includes(",")) throw new Error(`Use no comma in ${field.name}.`);
        values[field.name] = value;
      });
      if (fields.length && !Object.keys(values).length) throw new Error("Give a value.");
      const next = { at: `${text("day")} ${text("time")}`.trim(), values, note: text("note") }, line = writeLine(next, fields), back = readLine(line, fields);
      if (!back || back.unread.length || back.note !== next.note || JSON.stringify(back.values) !== JSON.stringify(values)) throw new Error("Pencils cannot read this entry back. Write the value or the note in a different way.");
      if (!entry && entries.some((one) => writeLine(one, fields) === line)) throw new Error(THERE);
      return line;
    };
    // An entry goes to the tracker of its year (F0.25-27). The first one of a new year starts that tracker, with the same fields.
    const { name, year } = yearly(card.title), inYear = () => {
      const on = form.elements.day.value, wanted = on.slice(0, 4);
      if (entry || !year || wanted === year) return { to: card, starts: "" };
      const to = trackerFor(card, state.allTasks, on), found = yearly(to.title).year === wanted, starts = !found && wanted > year && wanted <= today.slice(0, 4);
      return { to: found || starts ? to : card, starts: starts ? `${name} ${wanted}` : "" };
    };
    const hint = form.querySelector("[data-tracker-year]"), follow = () => { const { starts } = inYear(); hint.textContent = starts ? `This starts “${starts}”.` : ""; };
    form.elements.day.addEventListener("input", follow);
    follow();
    const holder = async (line) => {
      const { to, starts } = inYear();
      if (!same(to.log, card.log)) throw new Error(`“${to.title}” has other fields. Log this day there.`);
      if (to !== card && !starts && daysOf(to).entries.some((one) => writeLine(one, fields) === line)) throw new Error(THERE);
      // One name for the request: a second try, or another device, gets the same tracker.
      return starts ? api(url.slice(0, -card.id.length - 1), { method: "POST", body: { title: starts, type: TRACKER, log: to.log, show: to.show, goal: to.goal, per: to.per, tags: to.tags, creation_request: `after-${to.id}-${starts.slice(-4)}` } }) : to;
    };
    const send = async (change, message, back) => {
      const buttons = el.querySelectorAll(".tracker-log-foot button"), fault = form.querySelector(".form-error");
      for (const one of buttons) one.disabled = true;
      try {
        const next = change(), to = await holder(next.add), log = `${url.slice(0, -card.id.length)}${to.id}/log`;
        await save(to.id, log, next);
        told?.();
        told = toast(to === card ? message : `Logged in “${to.title}”.`, false, false, undo(to.id, log, back()));
      }
      catch (error) { if (panel.element !== el) toast(error.message, true); fault.textContent = error.message; fault.classList.remove("hidden"); }
      finally { for (const one of buttons) one.disabled = false; }
    };
    const old = entry && writeLine(entry, fields);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      let line;
      send(() => { line = read(); return { add: line, ...(entry && { remove: entry.raw }) }; }, entry ? "The entry is changed." : "Logged.", () => ({ remove: line, ...(entry && { add: old }) }));
    });
    el.querySelector("[data-tracker-delete]")?.addEventListener("click", () => send(() => ({ remove: entry.raw }), "The entry is deleted.", () => ({ add: old })));
  }

  const rowHTML = (field = { name: "", kind: "number", unit: "" }) => `<div class="tracker-field"><input name="field-name" value="${esc(field.name)}" maxlength="40" aria-label="Name of the field" placeholder="Name" autocomplete="off"><select name="field-kind" aria-label="Kind of the field">${KINDS.map(([value, text]) => `<option value="${value}" ${value === field.kind ? "selected" : ""}>${text}</option>`).join("")}</select><input name="field-detail" value="${esc(field.kind === "choice" ? field.options.join(", ") : field.kind === "scale" ? `${field.min}-${field.max}` : field.unit || "")}" maxlength="2600" aria-label="Unit or choices" placeholder="${DETAIL[field.kind]}" ${field.kind === "text" ? "disabled" : ""} autocomplete="off"><button type="button" class="icon-button" data-tracker="field-remove" aria-label="Remove this field" title="Remove this field">${icon("close")}</button></div>`;
  const perHTML = (show, per) => (["days", "week"].includes(show) ? ["week", "month"] : ["day", "week", "month"]).map((one) => `<option value="${one}" ${one === per ? "selected" : ""}>each ${one}</option>`).join("");
  // The same form makes a tracker and changes one.
  function form(card = null) {
    const old = card && facts(card), fields = readFields(card ? card.log : PRESETS.Empty.log), per = old?.per || "week";
    const show = old && !old.fault ? old.show : fields.some(isNumber) ? "line" : "days";
    const own = card ? [] : state.tasks.filter((one) => isTracker(one) && one.log && !one.archived);
    showDialog(`<dialog class="dialog tracker-dialog" aria-label="${card ? "Change tracker" : "New tracker"}"><form id="tracker-form" data-id="${esc(card?.id || "")}">${dialogHead(card ? "Change tracker" : "New tracker")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
      ${card ? "" : group("Start from", `${pills("start", Object.keys(PRESETS).map((name) => [name, name]), "Empty")}${own.length ? `<select name="copy" class="tracker-copy" aria-label="Start from one of your trackers"><option value="">One of your trackers…</option>${own.map((one) => `<option value="${esc(one.id)}">${esc(one.title)}</option>`).join("")}</select>` : ""}`)}
      <label class="field">Name<input name="title" value="${esc(card?.title || "")}" required maxlength="300" autocomplete="off" autofocus></label>
      ${card ? "" : '<p class="field-hint tracker-year-hint">A tracker can have one year: write the year at the end of its name. The first entry of the next year then starts a new tracker. Without a year, one tracker has all the years.</p>'}
      <div class="field tracker-what" role="group" aria-labelledby="tracker-what"><span id="tracker-what">What do you log?</span><div data-tracker-fields>${fields.map(rowHTML).join("")}</div><button type="button" class="button small" data-tracker="field-add">${icon("plus")}Add a field</button><p class="field-hint">${card ? "Entries from before keep their old names and units. An entry that no longer fits stays in the text." : "With no field, each entry only says that you did it."}</p></div>
      ${group("Show", pills("show", SHOWS, show))}
      <div class="field tracker-goal-row" role="group" aria-labelledby="tracker-goal"><span id="tracker-goal">Goal, if you have one</span><div><input name="goal" value="${esc(Number.isFinite(card?.goal) ? card.goal : "")}" inputmode="decimal" aria-label="Goal" autocomplete="off"><select name="per" aria-label="Goal for each">${perHTML(show, per)}</select></div></div>
    </div><div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">${card ? "Save" : "Create tracker"}</button></div></form></dialog>`, "tracker");
    followShow();
  }
  function followShow() {
    const el = document.querySelector("#tracker-form"), show = el.elements.show.value, { per } = el.elements;
    per.innerHTML = perHTML(show, show === "days" && per.value === "day" ? "week" : per.value);
    per.closest(".tracker-goal-row").toggleAttribute("data-line", show === "line");
    per.closest(".tracker-goal-row").hidden = show === "week"; // a plan has no goal
  }
  // The name of a new tracker has the year of now. A plan goes on through the years, and a tracker that has all the years
  // gives no name. Two trackers never start with one name.
  const nameNow = (from) => {
    const { name, year } = yearly(from), preset = PRESETS[from];
    const next = from === "Empty" || (!preset && !year) ? "" : preset?.show === "week" ? name : `${name} ${localDate().slice(0, 4)}`;
    return state.tasks.some((one) => isTracker(one) && one.title.toLowerCase() === next.toLowerCase()) ? "" : next;
  };
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  async function submit(el) {
    const fault = el.querySelector(".form-error"), button = el.querySelector('[type="submit"]'), { id } = el.dataset;
    button.disabled = true;
    try {
      const log = [...el.querySelectorAll(".tracker-field")].map((row) => [...row.querySelectorAll("input, select")].map((one) => one.value.trim())).filter(([name, , detail]) => name || detail)
        .map(([name, kind, detail]) => {
          const text = kind === "choice" ? `${name}: ${detail.split(",").map((one) => one.trim()).filter(Boolean).join(" | ")}${detail.includes(",") ? "" : " |"}` : kind === "scale" ? `${name}: ${/^\d+ ?[-–] ?\d+$/.test(detail) ? detail : "0-0"}` : fieldText({ name, kind, unit: detail }), [read] = readFields([text]);
          if (read.kind !== kind || read.name !== name) throw new Error(`Write the name or the unit of “${name}” in a different way. A name has no colon.`);
          return text;
        });
      const given = el.elements.show.value === "week" ? "" : el.elements.goal.value.trim(), goal = given ? readValue({ name: "", kind: "number" }, given) : null;
      if (goal === undefined) throw new Error(`Pencils cannot read “${given}” as the goal. Write a number such as 1234 or 12.5.`);
      const data = { title: el.elements.title.value.trim(), log, show: el.elements.show.value, goal, per: el.elements.per.value }, wrong = trackerFault(data);
      if (wrong) throw new Error(wrong);
      // The save queue joins a change with what came from another device while the form was open.
      const saved = id ? await patchTask(id, Object.fromEntries(Object.entries(data).filter(([key, value]) => !same(value, task(id)[key]))), false) : await api(route("tasks"), { method: "POST", body: { ...data, type: TRACKER, creation_request: el.dataset.request ||= randomUUID() } });
      closeDialog(true);
      await refresh();
      taskDialog(saved.id);
    } catch (error) {
      if (!el.isConnected) return toast(error.message, true); // the change waits in the save queue
      fault.textContent = error.message;
      fault.classList.remove("hidden");
      fault.scrollIntoView({ block: "nearest" });
    } finally { button.disabled = false; }
  }

  document.addEventListener("click", (event) => {
    const el = event.target.closest?.("[data-tracker]");
    if (!el) return;
    const { tracker } = el.dataset, section = el.closest("[data-tracker-card]"), card = section && task(section.dataset.trackerCard);
    if (tracker === "new") { el.closest("details")?.removeAttribute("open"); form(); }
    else if (tracker === "field-add") { const list = document.querySelector("[data-tracker-fields]"); list.insertAdjacentHTML("beforeend", rowHTML(list.closest("form").elements.show.value === "week" ? { name: "", kind: "text" } : undefined)); if (allowsTextAutofocus()) list.lastElementChild.querySelector("input").focus(); }
    else if (tracker === "field-remove") { el.closest(".tracker-field").remove(); document.querySelector('[data-tracker="field-add"]').focus(); }
    else if (!card) return;
    else if (tracker === "log") { const menu = el.closest("details"); menu?.removeAttribute("open"); logPanel(menu?.querySelector("summary") || el, card, null, el.dataset.day); }
    else if (tracker === "day" && card.show === "week") { plans.at(card.id, el.dataset.day); taskDialog(card.id); }
    else if (tracker === "day") dayPanel(el, card, el.dataset.day);
    else if (tracker === "entry") logPanel(el, card, readLine(el.dataset.line, readFields(card.log)));
    else if (tracker === "edit") void Promise.resolve(!openCard(card.id) || flushTask()).then((saved) => (saved ? form(task(card.id)) : toast("The text of this card is not saved yet. Save it, and then try again.", true)));
    else if (tracker === "look") {
      const { key, value } = el.dataset;
      looks.set(card.id, { ...looks.get(card.id), [key]: key === "field" ? value : Number(value) });
      section.outerHTML = cardHTML(card);
      document.querySelector(`.tracker [data-key="${key}"]${key === "all" ? "" : `[data-value="${CSS.escape(value)}"]`}`)?.focus({ preventScroll: true });
    }
  });
  // The choice above a chart is no field of the card. The form of the card must not see it, because it saves each change.
  for (const type of ["input", "change"]) document.addEventListener(type, (event) => {
    if (!event.target.matches?.("[data-tracker-pick]")) return;
    event.stopPropagation();
    const section = event.target.closest("[data-tracker-card]"), card = task(section.dataset.trackerCard);
    if (type === "input" || !card) return;
    looks.set(card.id, { ...looks.get(card.id), pick: event.target.value });
    section.outerHTML = cardHTML(card);
    if (allowsTextAutofocus()) document.querySelector(".tracker [data-tracker-pick]")?.focus({ preventScroll: true }); // iOS opens its own list on a select with the focus
  }, true);
  document.addEventListener("submit", (event) => { if (event.target.id === "tracker-form") { event.preventDefault(); void submit(event.target); } });
  document.addEventListener("change", (event) => {
    const { target } = event, el = target.closest?.("#tracker-form");
    if (!el) return;
    if (target.name === "show") followShow();
    if (target.name === "field-kind") { const detail = target.closest(".tracker-field").querySelector('[name="field-detail"]'); detail.placeholder = DETAIL[target.value]; detail.value = ""; detail.disabled = target.value === "text"; }
    if (!["start", "copy"].includes(target.name) || !target.value) return;
    const from = PRESETS[target.value] || facts(task(target.value)), { title, start, copy } = el.elements;
    if (target === copy) for (const one of start) one.checked = false; else if (copy) copy.value = "";
    el.querySelector("[data-tracker-fields]").innerHTML = readFields(from.card ? from.card.log : from.log).map(rowHTML).join("");
    el.querySelector(`[name="show"][value="${from.show}"]`).checked = true;
    el.elements.per.value = from.per;
    if (!title.value || title.value === el.dataset.named) title.value = el.dataset.named = nameNow(from.card?.title || target.value);
    followShow();
  });
  return { cardHTML, tilesHTML, menuHTML, cardSaved };
}
