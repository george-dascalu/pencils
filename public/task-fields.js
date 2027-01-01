import { fieldOn } from "./card-fields.js";
import { formatShortDay } from "./format-date.js";
import { sourceReadOnly, statusName } from "./source-model.js";
import { taskColorAttributes } from "./task-colors.js";
import { priorityOptions as priorities, priorityLabels, priorityLabel } from "./task-priority.js";
import { repeatMarkHTML, repeatLabel } from "./task-time-fields.js";
import { assigneeOptions, shortName } from "./teams.js";
import { nextStatuses } from "./workflow-model.js";
import { configOf, home } from "./source-join.js";
// A card's assignee, status, priority and date. Other areas get these through the ctx of
// features.js, not by import, so scripts/affected.mjs lists this file in each area that draws them.
export function taskFields({ state, esc, icon, options, statusNames }) {
  // Each name fits its allotted field; the full name remains available to assistive technology.
  function assigneeHTML(t) {
    const name = t.assignee || "";
    return `<span class="task-assignee ${name ? "" : "unassigned"}" ${name ? `data-full-name="${esc(name)}" data-short-name="${esc(shortName(state, name))}" role="img" aria-label="${esc(name)}"` : ""} ${taskColorAttributes(state, "assignee", name)} title="${esc(name || "Unassigned")}">${name ? esc(name) : icon("person")}</span>`;
  }
  function priorityHTML(t) {
    return `<span class="field-chip field-chip-priority priority ${esc(t.priority)}" role="img" aria-label="Priority: ${esc(priorityLabel(t.priority))}" ${taskColorAttributes(state, "priority", t.priority)} title="${esc(priorityLabel(t.priority))} priority">${icon(`priority-${t.priority || "none"}`)}</span>`;
  }
  function dueHTML(t, text = formatShortDay(t.due)) {
    const today = new Date(),
      local = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    return t.due
      ? `<span class="due ${t.due < local && !configOf(state.config, t).done.includes(t.status) ? "overdue" : ""}">${esc(text)}</span>`
      : "";
  }
  function taskDateButton(t, className, summary = "") {
    const dueOn = fieldOn(state.config, "due"), startOn = fieldOn(state.config, "start"), shownDate = dueOn ? t.due : t.start;
    // The name says the day, and the year when the text shows month and year.
    const day = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(/'\d\d$/.test(formatShortDay(value)) && { year: "numeric" }) });
    const short = (dueOn ? dueHTML(t) : t.start && `<span class="due">${esc(formatShortDay(t.start))}</span>`) || `<span class="due no-date">${icon("calendar")}</span>`;
    const detail = summary && dueOn && startOn ? `<span class="row-date-summary">${dueHTML(t, summary) || `<span class="due">${esc(summary)}</span>`}</span><span class="row-date-short">${short}</span>` : short;
    const repeats = repeatLabel(t);
    return `<button type="button" class="${className}" data-row-dates="${esc(t.id)}" ${sourceReadOnly(t, "due") ? "disabled " : ""}aria-label="${esc(shownDate ? `${dueOn ? "Due" : "Start"} ${day(shownDate)}` : "Set dates")}${repeats && `, ${esc(repeats[0].toLowerCase() + repeats.slice(1))}`} — edit dates for ${esc(t.title)}" ${summary && dueOn && startOn ? `aria-description="${esc(summary)}"` : ""} aria-haspopup="dialog" aria-expanded="false" title="${esc([startOn && `Start: ${t.start ? [t.start, t.start_time].filter(Boolean).join(" ") : "Not set"}`, dueOn && `Due: ${t.due ? [t.due, t.due_time].filter(Boolean).join(" ") : "Not set"}`, repeats].filter(Boolean).join(" · "))}">${detail}${repeatMarkHTML(t, esc, icon)}</button>`;
  }
  function inlineTaskFields(t, extraClass = "", dateSummary = "") {
    const priority = t.priority || "none", assignee = t.assignee || "Unassigned";
    const control = (field, name) => `name="${field}" data-row-field="${field}" data-id="${esc(t.id)}" aria-label="${name} for ${esc(t.title)}" ${sourceReadOnly(t, field) ? 'disabled title="Managed by the connected source"' : ""}`;
    return `<div class="row-fields field-box ${esc(extraClass)}"><label class="row-assignee row-choice ${extraClass === 'kanban-fields' ? 'kanban-assignee' : ''}" title="${esc(assignee)}">${assigneeHTML(t)}<select ${control("assignee", "Assignee")}>${assigneeOptions(home(state, t), t.assignee, esc)}</select></label>
    ${extraClass === "kanban-fields" ? "" : `<label class="row-status row-choice" ${taskColorAttributes(state, "status", t.status)} title="${esc(statusName(t, statusNames))}"><span class="field-chip field-chip-status" aria-hidden="true">${esc(statusName(t, statusNames))}</span><select ${control("status", "Status")}>${options(nextStatuses(configOf(state.config, t), t.status), t.status, statusNames)}</select></label>`}
    <label class="row-priority row-choice" ${taskColorAttributes(state, "priority", priority)} title="${esc(priorityLabel(priority))} priority"><span class="field-chip field-chip-priority priority ${esc(priority)}" aria-hidden="true">${icon(`priority-${priority}`)}</span><select ${control("priority", "Priority")}>${options(priorities, priority, priorityLabels)}</select></label>${taskDateButton(t,"row-due",dateSummary)}</div>`;
  }
  return { assigneeHTML, priorityHTML, dueHTML, taskDateButton, inlineTaskFields };
}
