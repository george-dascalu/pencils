// Trackers: a card that holds entries over time, such as a weight, a workout or a habit. The person says what an entry holds.
// This module has the form, the Log panel, the part of the card with the chart, and the tiles of Overview.
import { PRESETS, TRACKER, addDays, dayCount, fieldText, isNumber, isTracker, lastChange, periods, readEntries, readFields, readLine, readValue, shownNumber, shownTrend, trackerFault, trend, writeLine } from "./tracker-model.js";
import { barChart, dayChart, lineChart } from "./tracker-chart.js";
import { anchoredPanel } from "./anchored-panel.js";
import { allowsTextAutofocus } from "./open-focus.js";
import { formatDayTitle } from "./format-date.js";
import { fromSource } from "./source-join.js";
import { localDate } from "./task-visibility.js";
import { typeIcon } from "./task-types.js";
import { randomUUID } from "./uuid.js";

const KINDS = [["number", "Number"], ["choice", "Choice"], ["scale", "Scale"], ["text", "Text"]];
const DETAIL = { number: "Unit", choice: "Run, Swim", scale: "1-5", text: "" };
const SHOWS = [["line", "Line"], ["total", "Total"], ["days", "Days"]];
const RANGES = [[30, "30 days"], [90, "90 days"], [365, "1 year"], [0, "All"]];
const NOW = { day: "today", week: "this week", month: "this month" };

export function trackers(ctx) {
  const { state, esc, icon, api, route, task, toast, refresh, taskDialog, showDialog, closeDialog, dialogHead, flushTask, patchTask } = ctx;
  const panel = anchoredPanel(ctx), looks = new Map(); // what a person chose to see in a card: the field, the range, all entries
  const pills = (name, choices, chosen) => `<div class="tracker-pills">${choices.map(([value, text]) => `<label><input type="radio" name="${esc(name)}" value="${esc(value)}" ${String(value) === String(chosen) ? "checked" : ""}><span>${esc(text)}</span></label>`).join("")}</div>`;
  const group = (name, html) => `<fieldset class="field tracker-group"><legend>${esc(name)}</legend>${html}</fieldset>`;
  const openCard = (id) => document.querySelector("#task-form")?.dataset.id === id;

  function facts(card) {
    const fault = trackerFault(card), { log, show: shown, per: each, goal } = fault ? {} : card;
    const fields = readFields(log), look = looks.get(card.id) || {}, { entries, unread } = readEntries(card.body, fields), today = localDate();
    const numbers = fields.filter(isNumber), field = numbers.find(({ name }) => name === look.field) || numbers[0] || null;
    const show = shown || (field ? "line" : "days"), per = show === "days" && each === "day" ? "week" : each || "week";
    const points = field ? entries.filter(({ values }) => Object.hasOwn(values, field.name)).map(({ at, values }) => ({ at, value: values[field.name] })) : [], levels = trend(points);
    points.forEach((point, i) => { point.trend = levels[i]; });
    return { card, fault, fields, look, entries, unread, today, numbers, field, show, per, points, unit: field ? field.unit || "" : "", goal: goal ?? null };
  }
  // The number that a person looks for, and the words below it.
  function now({ show, per, points, field, entries, unit, goal, today }, short) {
    if (show === "line") {
      if (!points.length) return ["–", unit, "No entries yet"];
      const { value, trend: level } = points.at(-1), since = lastChange(points), change = since ? `${since.value >= 0.05 ? "+" : ""}${shownTrend(since.value)} in ${since.days} days` : "";
      return [shownNumber(value), field.kind === "scale" ? `of ${field.max}` : unit, short ? change : [points.length > 1 && `Trend ${shownTrend(level)}${unit ? ` ${unit}` : ""}`, change].filter(Boolean).join(", ")];
    }
    const value = show === "days" ? dayCount(entries, per, today) : periods(entries, field, per, 1, today)[0].value, one = value === 1;
    return [shownNumber(value), show === "days" ? (one ? "day" : "days") : field ? unit : one ? "entry" : "entries", `${goal ? `of ${shownNumber(goal)} ` : ""}${NOW[per]}`];
  }
  function chart({ card, show, per, points, field, entries, unit, goal, today, look }, small = false) {
    const name = `${card.title}: ${show === "line" ? `${field.name} over time` : show === "total" ? `${field ? field.name : "entries"} for each ${per}` : "days with an entry"}`;
    if (show === "days") return dayChart({ days: new Set(entries.map(({ at }) => at.slice(0, 10))), today, name, small });
    if (show === "total") return barChart({ list: periods(entries, field, per, small ? 8 : per === "day" ? 30 : 12, today), goal, unit: field ? unit : "", name, small });
    const range = small ? 90 : look.range ?? 90, from = range ? addDays(today, 1 - range) : points[0]?.at.slice(0, 10) || today, seen = points.filter(({ at }) => at.slice(0, 10) >= from);
    const to = seen.length && seen.at(-1).at.slice(0, 10) > today ? seen.at(-1).at.slice(0, 10) : today;
    return seen.length ? lineChart({ points: seen, from, to, goal, unit, name, small }) : small ? "" : `<p class="field-hint">${points.length ? "No entry in this time." : "The line starts with your first entry."}</p>`;
  }
  const when = (at) => `${formatDayTitle(`${at.slice(0, 10)}T12:00`)}${at.length > 10 ? ` ${at.slice(11)}` : ""}`;
  const said = ({ values }, fields) => fields.filter(({ name }) => Object.hasOwn(values, name)).map(({ name, unit }) => `${typeof values[name] === "number" ? shownNumber(values[name]) : values[name]}${unit ? ` ${unit}` : ""}`).join(", ") || (fields.length ? "" : "Done");
  const nowHTML = (one, short = false) => { const [value, unit, words] = now(one, short); return `<div class="tracker-now"><div><strong>${esc(value)}</strong>${unit ? ` <span>${esc(unit)}</span>` : ""}</div><small>${esc(words)}</small></div>`; };
  // On Overview the button has an address, so the focus finds it again after a log, and a name of its own.
  const logButton = (tile = null) => `<button type="button" class="button${tile ? `" id="log-${esc(tile.id)}" aria-label="Log ${esc(tile.title)}"` : ' primary"'} data-tracker="log" aria-haspopup="dialog" aria-expanded="false">${icon("plus")}Log</button>`;
  const choices = (key, list, chosen, name) => `<div class="tracker-choices" role="group" aria-label="${esc(name)}">${list.map(([value, text]) => `<button type="button" data-tracker="look" data-key="${key}" data-value="${esc(value)}" aria-pressed="${value === chosen}">${esc(text)}</button>`).join("")}</div>`;

  // A file that a person changed by hand can have a wrong setting. The form corrects it.
  const faultHTML = (fault) => `<p class="field-hint" role="note">${esc(fault)}</p><button type="button" class="button" data-tracker="edit">${icon("settings")}Correct</button>`;

  // The part of an open card between its fields and its text.
  function cardHTML(card) {
    const one = facts(card);
    if (one.fault) return `<section class="tracker" data-tracker-card="${esc(card.id)}" aria-label="Entries">${faultHTML(one.fault)}</section>`;
    const { fields, entries, unread, numbers, field, show, look, points } = one, last = [...entries].reverse(), rows = look.all ? last : last.slice(0, 5);
    return `<section class="tracker" data-tracker-card="${esc(card.id)}" aria-label="Entries">
      <div class="tracker-head">${nowHTML(one)}<button type="button" class="icon-button" data-tracker="edit" aria-label="Change this tracker" title="Change this tracker">${icon("settings")}</button>${logButton()}</div>
      ${show !== "days" && numbers.length > 1 ? choices("field", numbers.map(({ name }) => [name, name]), field.name, "Field of the chart") : ""}
      ${show === "line" && points.length ? `<div class="tracker-tools">${choices("range", RANGES, look.range ?? 90, "Time of the chart")}<div class="tracker-key" aria-hidden="true"><span><i class="line"></i>Trend</span><span><i class="dot"></i>${esc(field.name)}</span></div></div>` : ""}
      ${chart(one)}
      ${rows.length ? `<ul class="tracker-entries">${rows.map((entry) => `<li><button type="button" data-tracker="entry" data-line="${esc(entry.raw)}" aria-haspopup="dialog" aria-expanded="false" title="Change this entry"><strong>${esc(said(entry, fields))}</strong><span>${esc(entry.note)}</span><time datetime="${esc(entry.at.replace(" ", "T"))}">${esc(when(entry.at))}</time></button></li>`).join("")}</ul>` : ""}
      ${last.length > 5 ? `<button type="button" class="text-link" data-tracker="look" data-key="all" data-value="${look.all ? "" : "1"}">${look.all ? "Show fewer" : `Show all ${last.length} entries`}</button>` : ""}
      ${unread.length ? `<p class="field-hint tracker-unread" role="note">${unread.length === 1 ? "1 line is" : `${unread.length} lines are`} not read. Correct ${unread.length === 1 ? "it" : "them"} in the text: ${unread.slice(0, 3).map((line) => `<code>${esc(line)}</code>`).join(", ")}</p>` : ""}
    </section>`;
  }
  // The trackers of this project, first on Overview.
  function tilesHTML() {
    const list = state.tasks.filter((card) => isTracker(card) && !card.archived && !fromSource(state, card)).sort((a, b) => (a.created < b.created ? -1 : 1)); // a new one comes last
    return list.length ? `<div class="tracker-tiles">${list.map((card) => {
      const one = facts(card), last = one.entries.at(-1);
      return `<section class="tracker-tile" data-tracker-card="${esc(card.id)}" aria-label="${esc(card.title)}"><header><button type="button" data-action="task-open" data-id="${esc(card.id)}" title="Open the card">${typeIcon(icon, state.config, card.type)}<span>${esc(card.title)}</span></button><small>${last ? esc(when(last.at)) : ""}</small></header>${one.fault ? faultHTML(one.fault) : `<div class="tracker-middle">${nowHTML(one, true)}<div class="tracker-small">${chart(one, true)}</div></div>${logButton(card)}`}</section>`;
    }).join("")}</div>` : "";
  }

  // The text of the open card is saved: a line that a person typed there is an entry too.
  function cardSaved(id) {
    const card = task(id), section = openCard(id) && document.querySelector(".task-dialog .tracker");
    if (section && isTracker(card) && !panel.element && !section.contains(document.activeElement)) section.outerHTML = cardHTML(card);
  }
  // One change of the entries goes to the server, which changes that line in the file of now.
  async function save(id, url, change) {
    const form = openCard(id) && document.querySelector("#task-form");
    if (form) form.inert = true; // words typed now would be saved with the text from before, without the new line
    try {
      if (form && !(await flushTask())) throw new Error("The text of this card is not saved yet. Save it, and then log again.");
      await api(url, { method: "POST", body: change });
      panel.close(true);
      await refresh();
    } finally { if (form) form.inert = false; }
    if (!openCard(id)) return;
    taskDialog(id, {}, true);
    if (allowsTextAutofocus()) document.querySelector('.tracker [data-tracker="log"]')?.focus({ preventScroll: true });
  }
  let told = null; // the last message: a new one takes its place, so there is one Undo
  const undo = (id, url, change) => ({ label: "Undo", run: () => save(id, url, change).catch((error) => toast(error.message, true)) });

  function logPanel(button, card, entry = null) {
    const url = `${route("tasks", card.id)}/log`, fields = readFields(card.log), { entries } = readEntries(card.body, fields), moment = new Date(), day = entry ? entry.at.slice(0, 10) : localDate(moment);
    const time = entry ? entry.at.slice(11) : `${String(moment.getHours()).padStart(2, "0")}:${String(moment.getMinutes()).padStart(2, "0")}`;
    // A new entry starts with the last number and choice. A person gives a new answer to a scale and a text.
    const value = (field) => entry ? entry.values[field.name] ?? "" : ["scale", "text"].includes(field.kind) ? "" : entries.findLast(({ values }) => Object.hasOwn(values, field.name))?.values[field.name] ?? "";
    const control = (field, i) => {
      const { name, kind, unit, options, min, max } = field, now = value(field);
      if (kind === "choice" || (kind === "scale" && max - min <= 10)) return group(name, pills(`value-${i}`, kind === "choice" ? options.map((one) => [one, one]) : Array.from({ length: max - min + 1 }, (_, n) => [min + n, min + n]), now));
      return `<label class="field"><span>${esc(name)}</span><span class="tracker-input"><input name="value-${i}" value="${esc(now)}" autocomplete="off" ${kind === "text" ? 'maxlength="300"' : 'inputmode="decimal"'}>${unit ? `<em>${esc(unit)}</em>` : ""}</span></label>`;
    };
    const el = panel.show(button, card.title, `<form class="tracker-log"><div class="tracker-values">${fields.map(control).join("")}</div>
      <div class="tracker-when"><label class="field"><span>Day</span><input type="date" name="day" value="${esc(day)}" required></label><label class="field"><span>Time</span><input type="time" name="time" value="${esc(time)}"></label></div>
      <label class="field"><span>Note</span><input name="note" value="${esc(entry?.note || "")}" maxlength="500" autocomplete="off"></label>
      <p class="form-error hidden" role="alert"></p>
      <div class="tracker-log-foot">${entry ? `<button type="button" class="button" data-tracker-delete>${icon("trash")}Delete</button>` : ""}<button type="submit" class="button primary">${entry ? "Save" : "Log"}</button></div></form>`, 340, { at: button.getBoundingClientRect() }); // it can lie over its button, so a phone shows it whole
    if (!el) return;
    const form = el.querySelector("form"), first = form.querySelector('.tracker-values input:not([type="radio"])');
    if (first && allowsTextAutofocus()) { first.focus({ preventScroll: true }); first.select(); }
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
      if (!entry && entries.some((one) => writeLine(one, fields) === line)) throw new Error("This entry is there already. Change its time, or close this panel.");
      return line;
    };
    const send = async (change, message, back) => {
      const buttons = el.querySelectorAll(".tracker-log-foot button"), fault = form.querySelector(".form-error");
      for (const one of buttons) one.disabled = true;
      try { await save(card.id, url, change()); told?.(); told = toast(message, false, false, undo(card.id, url, back())); }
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

  const rowHTML = (field = { name: "", kind: "number", unit: "" }) => `<div class="tracker-field"><input name="field-name" value="${esc(field.name)}" maxlength="40" aria-label="Name of the field" placeholder="Name" autocomplete="off"><select name="field-kind" aria-label="Kind of the field">${KINDS.map(([value, text]) => `<option value="${value}" ${value === field.kind ? "selected" : ""}>${text}</option>`).join("")}</select><input name="field-detail" value="${esc(field.kind === "choice" ? field.options.join(", ") : field.kind === "scale" ? `${field.min}-${field.max}` : field.unit || "")}" maxlength="380" aria-label="Unit or choices" placeholder="${DETAIL[field.kind]}" ${field.kind === "text" ? "disabled" : ""} autocomplete="off"><button type="button" class="icon-button" data-tracker="field-remove" aria-label="Remove this field" title="Remove this field">${icon("close")}</button></div>`;
  const perHTML = (show, per) => (show === "days" ? ["week", "month"] : ["day", "week", "month"]).map((one) => `<option value="${one}" ${one === per ? "selected" : ""}>each ${one}</option>`).join("");
  // The same form makes a tracker and changes one.
  function form(card = null) {
    const old = card && facts(card), fields = readFields(card ? card.log : PRESETS.Empty.log), per = old?.per || "week";
    const show = old && !old.fault ? old.show : fields.some(isNumber) ? "line" : "days";
    const own = card ? [] : state.tasks.filter((one) => isTracker(one) && one.log && !one.archived);
    showDialog(`<dialog class="dialog tracker-dialog" aria-label="${card ? "Change tracker" : "New tracker"}"><form id="tracker-form" data-id="${esc(card?.id || "")}">${dialogHead(card ? "Change tracker" : "New tracker")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
      ${card ? "" : group("Start from", `${pills("start", Object.keys(PRESETS).map((name) => [name, name]), "Empty")}${own.length ? `<select name="copy" class="tracker-copy" aria-label="Start from one of your trackers"><option value="">One of your trackers…</option>${own.map((one) => `<option value="${esc(one.id)}">${esc(one.title)}</option>`).join("")}</select>` : ""}`)}
      <label class="field">Name<input name="title" value="${esc(card?.title || "")}" required maxlength="300" autocomplete="off" autofocus></label>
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
  }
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
      const given = el.elements.goal.value.trim(), goal = given ? readValue({ name: "", kind: "number" }, given) : null;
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
    else if (tracker === "field-add") { const list = document.querySelector("[data-tracker-fields]"); list.insertAdjacentHTML("beforeend", rowHTML()); if (allowsTextAutofocus()) list.lastElementChild.querySelector("input").focus(); }
    else if (tracker === "field-remove") { el.closest(".tracker-field").remove(); document.querySelector('[data-tracker="field-add"]').focus(); }
    else if (!card) return;
    else if (tracker === "log") logPanel(el, card);
    else if (tracker === "entry") logPanel(el, card, readLine(el.dataset.line, readFields(card.log)));
    else if (tracker === "edit") void Promise.resolve(!openCard(card.id) || flushTask()).then((saved) => (saved ? form(task(card.id)) : toast("The text of this card is not saved yet. Save it, and then try again.", true)));
    else if (tracker === "look") {
      const { key, value } = el.dataset;
      looks.set(card.id, { ...looks.get(card.id), [key]: key === "field" ? value : Number(value) });
      section.outerHTML = cardHTML(card);
      document.querySelector(`.tracker [data-key="${key}"]${key === "all" ? "" : `[data-value="${CSS.escape(value)}"]`}`)?.focus({ preventScroll: true });
    }
  });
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
    if (!title.value || title.value === el.dataset.named) title.value = el.dataset.named = PRESETS[target.value] && target.value !== "Empty" ? target.value : "";
    followShow();
  });
  return { cardHTML, tilesHTML, cardSaved };
}
