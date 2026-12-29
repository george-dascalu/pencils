import { observeKanbanLayout } from "./kanban-layout.js";
import { kanbanGroup, kanbanLanes, laneKey } from "./kanban-model.js";
import { sourceLabel } from "./source-model.js";
import { taskColorAttributes, taskColorDot } from "./task-colors.js";
import { priorityLabel } from "./task-priority.js";
import { typeIcon } from "./task-types.js";
// One listener for every card, so cards kept across redraws don't collect more.
const safariTap = () => {};
// Kanban's columns, lanes and cards. renderView in app.js calls these in turn when it draws the view.
export function kanbanBoard({ state, esc, icon, label, statusNames, inlineTaskFields }) {
  function kanbanCard(t) {
    return `<article class="kanban-card${state.config.done.includes(t.status) ? " card-done" : ""}" draggable="true" data-drag-task="${esc(t.id)}"><div class="card-top"><span class="task-type ${esc(t.type)}" role="img" aria-label="${esc(label(t.type))}" title="${esc(label(t.type))}">${typeIcon(icon, state.config, t.type)}</span><span class="task-id" title="${esc(t.source ? sourceLabel(t) : t.key || t.id)}">${esc(t.key || t.id)}</span><button class="task-title" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" aria-description="Alt + Up or Down reorders this card within its column." data-action="task-open" data-id="${esc(t.id)}">${esc(t.title)}</button></div><div class="card-bottom">${inlineTaskFields(t,"kanban-fields")}</div></article>`;
  }
  function kanbanView(tasks) {
    const { statuses } = state.config;
    const field = kanbanGroup(state.kanbanGroupBy);
    const header = (status, items, defaults = "") => `<div class="column-header"><span class="status-dot ${esc(status)}" ${taskColorAttributes(state, "status", status)}></span>${esc(statusNames[status])}<span class="count">${items.length}</span><button type="button" class="icon-button" data-action="task-new" data-status="${esc(status)}" ${defaults} aria-label="Add card to ${esc(statusNames[status])}" title="Add card">${icon("plus")}</button></div>`;
    const column = (status, items, value = "") => {
      const grouped = field !== "none";
      const key = grouped ? JSON.stringify([field, value, status]) : status;
      const limit = state.kanbanLimits?.[`${state.project.id}/${key}`] || 100;
      const defaults = grouped ? `data-kanban-field="${field}" data-kanban-value="${esc(value)}"` : "";
      return `<section class="kanban-column" data-drop-status="${esc(status)}" ${defaults} aria-label="${esc(statusNames[status])}">${grouped ? "" : header(status, items)}${items.slice(0, limit).map(t => kanbanCard(t)).join("")}${items.length > limit ? `<button class="button small" data-kanban-more="${esc(key)}">Show 100 more (${Math.min(limit, items.length)} shown)</button>` : ""}${grouped ? `<button class="add-row" data-action="task-new" data-status="${esc(status)}" ${defaults}>${icon("plus")}Add card</button>` : ""}</section>`;
    };
    if (field === "none") return `<div class="kanban" role="region" aria-label="Kanban board" tabindex="0" data-group="none">${statuses.map(status => column(status, tasks.filter(t => t.status === status))).join("")}</div>`;
    const lanes = kanbanLanes(tasks, field, state.config);
    return `<div class="kanban kanban-swimlanes" role="region" aria-label="Kanban board" tabindex="0" data-group="${field}" style="--kanban-columns:${statuses.length}"><div class="kanban-lanes-content"><div class="kanban-lanes-header">${statuses.map(status => header(status, tasks.filter(t => t.status === status))).join("")}</div>${lanes.map(([value, items], index) => {
      const key = laneKey(field, value), collapsed = (state.kanbanCollapsed || []).includes(key);
      const title = field === "assignee" ? value || "Unassigned" : field === "priority" ? priorityLabel(value) : field === "tags" ? value || "No tag" : label(value);
      return `<section class="kanban-lane" data-lane-value="${esc(value)}"><h2 class="kanban-lane-heading"><button type="button" data-kanban-collapse="${esc(key)}" aria-expanded="${!collapsed}" aria-controls="kanban-lane-${index}">${icon("chevron")}${["assignee", "priority"].includes(field) ? taskColorDot(state, field, value) : ""}<span>${esc(title)}</span><span class="count">${items.length}</span></button></h2><div class="kanban-lane-row" id="kanban-lane-${index}" ${collapsed ? "hidden" : ""}>${statuses.map(status => column(status, items.filter(t => t.status === status), value)).join("")}</div></section>`;
    }).join("")}</div></div>`;
  }
  function scroll(content) {
    const previousKanban = content.querySelector(".kanban");
    return previousKanban && { group: previousKanban.dataset.group, x: previousKanban.scrollLeft, y: previousKanban.scrollTop, columns: [...previousKanban.querySelectorAll(".kanban-column")].map(c => c.scrollTop) };
  }
  // Safari needs a local listener on non-button cards to send taps to the
  // shared click handler, including taps on their padding and metadata.
  function cardTaps(content) {
    content.querySelectorAll(".kanban-card").forEach((card) => {
      card.addEventListener("click", safariTap);
    });
  }
  function drawn(content, kanbanScroll) {
    const currentKanban = content.querySelector(".kanban");
    observeKanbanLayout(currentKanban);
    if (kanbanScroll && currentKanban?.dataset.group === kanbanScroll.group) {
      currentKanban.scrollTo(kanbanScroll.x, kanbanScroll.y);
      if (kanbanScroll.group === "none") [...currentKanban.children].forEach((c, i) => c.scrollTop = kanbanScroll.columns[i] || 0);
    }
  }
  return { html: kanbanView, scroll, cardTaps, drawn };
}
