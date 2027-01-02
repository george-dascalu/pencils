import { fieldOn } from "./card-fields.js";
import { cardKey, cardName, sourceLabel, sourceReadOnly, statusName } from "./source-model.js";
import { taskColorAttributes, taskColorDot } from "./task-colors.js";
import { listGroupToggle, listGroupState } from "./task-group-collapse.js";
import { groupHeadingLabel, groupReorderHandle } from "./task-group-order.js";
import { defaultPriority, priorityLabel } from "./task-priority.js";
import { taskReorderHandle } from "./task-reorder.js";
import { typeIcon } from "./task-types.js";
import { configOf } from "./source-join.js";
import { isDone } from "./workflow-model.js";
// The row that List and Tree share, and List's status groups.
export function listRows({ state, storage, esc, icon, label, statusNames, assigneeHTML, taskDateButton, inlineTaskFields }) {
  // group: the List group this row sits in, as a card with several tags sits in each tag's.
  function taskRow(t, depth = null, hasChildren = false, flat = false, group = null) {
    const config = configOf(state.config, t), done = isDone(config, t);
    const priority = t.priority || "none";
    const assignee = t.assignee || "Unassigned";
    const phoneField = (field, name, value, chip) => `<button type="button" class="phone-field" data-action="phone-field" data-field="${field}" data-id="${esc(t.id)}" aria-haspopup="listbox" aria-label="${name} for ${esc(t.title)}: ${esc(value)}" ${sourceReadOnly(t, field) ? "disabled" : ""}>${chip}</button>`;
    const fields = {
      assignee: () => phoneField("assignee", "Assignee", assignee, assigneeHTML(t)),
      status: (chip) => phoneField("status", "Status", statusName(t, statusNames), chip),
      priority: () => phoneField("priority", "Priority", priorityLabel(priority), `<span class="field-chip field-chip-priority phone-task-priority" ${taskColorAttributes(state, "priority", priority)}>${icon(`priority-${priority}`)}</span>`),
      date: () => taskDateButton(t, "phone-field phone-due"),
    };
    const phoneFields = (...shown) => `<span class="field-box phone-task-fields">${shown.join("")}</span>`;
    const openButton = (before = "") => `<button type="button" class="phone-task-open" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc(cardName(t))}">${before}<span class="phone-task-title ${done ? "done" : ""}">${esc(t.title)}</span></button>`;
    // A phone's List has one line for a card (F0.24-86): only the values that say something, and not what the heading of
    // the group says. In groups of another field, a dot before the title has the status.
    const phoneLine = () => {
      const by = state.groupBy || "status", key = cardKey(t);
      return `<div class="phone-task phone-line">${by === "status" ? "" : fields.status(taskColorDot(state, "status", t.status))}${openButton(`${t.type === "task" || by === "type" ? "" : typeIcon(icon, config, t.type)}${key ? `<span class="card-key">${esc(key)}</span>` : ""}`)}${phoneFields(t.assignee && by !== "assignee" ? fields.assignee() : "", priority === defaultPriority || by === "priority" ? "" : fields.priority(), (fieldOn(state.config, "due") ? t.due : t.start) ? fields.date() : "")}</div>`;
    };
    // The type icon and the ID open the card. A row that shows neither has the open button of Table (F0.25-35).
    const rowOpen = fieldOn(state.config, "type") || !document.documentElement.hasAttribute("data-ids-hidden") ? ""
      : `<button type="button" class="row-open row-task-link" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc(t.title)}" title="Open card details">${icon("external")}</button>`;
    return `<div data-task-order-row="${esc(t.id)}" data-card="${esc(t.id)}" data-task-order-group="${esc(group ?? (depth !== null || state.groupBy === "none" ? "" : t[state.groupBy || "status"] || ""))}" class="task-row ${depth !== null ? "tree-row" : ""}${flat ? " tree-flat" : ""} ${t.contextOnly ? "tree-context" : ""}" ${depth !== null ? `style="--depth:${Math.min(depth, 12)}"` : ""}>
    ${depth !== null ? `<button class="tree-toggle ${state.collapsed.has(t.id) ? "collapsed" : ""}" data-action="collapse" data-id="${esc(t.id)}" aria-label="${state.collapsed.has(t.id) ? "Expand" : "Collapse"} subtasks" ${hasChildren ? `aria-expanded="${!state.collapsed.has(t.id)}" title="${state.tasks.filter(c => c.parent === t.id).length} subtasks"` : "disabled"}>${hasChildren ? icon("chevron") : ""}</button>` : ""}
    ${taskReorderHandle(t, esc)}${rowOpen}
    <button type="button" class="task-type row-task-link ${esc(t.type)}" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc(t.title)} (${esc(label(t.type))})" title="${esc(label(t.type))} · Open card details">${typeIcon(icon, config, t.type)}</button>
    ${cardKey(t) ? `<button type="button" class="task-id row-task-link" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc(cardName(t))}" title="${esc(t.source ? sourceLabel(t) : cardKey(t))}">${esc(cardKey(t))}</button>` : '<span class="task-id"></span>'}
    <div class="row-title"><input class="task-title ${done ? "done" : ""}" data-row-field="title" data-id="${esc(t.id)}" aria-label="Title for ${esc(t.title)}" title="${esc(t.title)}" value="${esc(t.title)}" maxlength="300" required ${t.source ? 'readonly aria-description="Managed by the connected source"' : 'aria-description="Enter to save. Escape to cancel."'}>${t.contextOnly ? '<span class="context-badge">Ancestor context</span>' : ""}</div>
    ${inlineTaskFields(t)}
    ${depth === null ? phoneLine() : `<div class="phone-task">${openButton()}<span class="phone-task-meta">${typeIcon(icon, config, t.type)}<span>${esc(cardKey(t))}</span>${phoneFields(fields.assignee(), fields.status(`<span class="field-chip field-chip-status phone-task-status" ${taskColorAttributes(state, "status", t.status)}>${esc(statusName(t, statusNames))}</span>`), fields.priority(), fields.date())}</span></div>`}</div>`;
  }
  function listView(tasks, order = state.config.statuses) {
    return order
      .map(
        (status) =>
          `<section class="${tasks.some(t => t.status === status) ? 'list-group' : 'list-group-empty'}" ${tasks.some(t => t.status === status) ? '' : 'hidden'} data-task-drop-field="status" data-task-drop-value="${esc(status)}" ${listGroupState({ state, storage }, "status", status)}><h2 class="section-title" ${taskColorAttributes(state, "status", status)} ${groupHeadingLabel(statusNames[status], state.statusTotals?.[status] ?? tasks.filter((t) => t.status === status).length, esc)}>${groupReorderHandle(status, statusNames[status], esc)}${listGroupToggle({ state, storage, esc, icon }, "status", status, statusNames[status])}<span class="status-dot ${status}" ${taskColorAttributes(state, "status", status)}></span>${esc(statusNames[status])}<span class="count">${state.statusTotals?.[status] ?? tasks.filter((t) => t.status === status).length}</span></h2><div>${tasks
            .filter((t) => t.status === status)
            .map((t) => taskRow(t))
            .join(
              "",
            )}</div></section>`,
      )
      .join("");
  }
  return { taskRow, listView };
}
