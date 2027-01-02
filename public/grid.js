import { confirmAction } from "./confirm-popover.js";
import { typeIcon, typeIconName } from "./task-types.js";
import { fieldOn } from "./card-fields.js";
import { priorityOptions, priorityLabels, priorityLabel } from "./task-priority.js";
import {cardName,readOnlyCard,sourceReadOnly,sourceLabel,statusName} from "./source-model.js";
import { tableResult, activeTableFilter } from "./table-model.js";
import { tableTools } from "./table-tools.js";
import { tableColumnDrag } from "./table-column-drag.js";
import { taskReorderHandle } from "./task-reorder.js";
import {
  nextStatuses,
  canTransition,
  transitionError,
} from "./workflow-model.js";
import { preparePaste } from "./table-paste.js";
import { assigneeOptions, projectPeople } from "./teams.js";
import { taskColorAttributes, refreshTaskControlColors } from "./task-colors.js";
import { taskAttachmentContent } from "./task-attachment-model.js";
import { configOf, home, noCards, projectName } from "./source-join.js";
export function grid(ctx) {
  const {
    state,
    esc,
    $,
    $$,
    options,
    label,
    task,
    patchTask,
    renderView,
    showDialog,
    closeDialog,
    dialogHead,
    toast,
  } = ctx;
  const tools = tableTools(ctx);
  const phone = matchMedia("(max-width: 600px)");
  phone.addEventListener("change", () => {
    if (state.view !== "table") return;
    const editing = document.activeElement?.closest(".spreadsheet input, .spreadsheet select");
    if (editing) editing.addEventListener("blur", () => requestAnimationFrame(() => state.view === "table" && renderView(true)), { once: true });
    else renderView(true);
  });
  const standard = ["type", "key", "title", "project", "assignee", "status", "priority", "start", "due", "body", "parent", "estimate", "tags"];
  let cells = [],
    anchor = null,
    focus = null,
    rowIds = [],
    columns = [];
  let matchingRows = [], dragging = false, pressed = false;
  // The rows a cell range spans, as in a spreadsheet: Bulk edit's "Selected rows" when there are two or more.
  const rangeRows = () => (anchor && focus ? rowIds.slice(Math.min(anchor[0], focus[0]), Math.max(anchor[0], focus[0]) + 1) : []);
  // A card grouped under several tags has a row in each; bulk edits reach it once.
  const bulkIds=()=> [...new Set($("#bulk-scope")?.value === "matching" ? matchingRows.map(t=>t.id) : $("#bulk-scope")?.value === "page" ? rowIds : rangeRows())];
  const bulkDescription = (count) => {
    const cards = `${count} ${count === 1 ? "card" : "cards"}`;
    return $("#bulk-scope")?.value === "matching" ? `all ${count} matching ${count === 1 ? "card" : "cards"}`
      : $("#bulk-scope")?.value === "page" ? `${cards} on this page` : `${count} selected ${count === 1 ? "card" : "cards"}`;
  };
  function bulkConfirmAnchor() {
    const menu = $("#grid-bulk")?.closest("details"), phoneOptions = menu?.closest(".mobile-view-options");
    if (menu) menu.open = false;
    state.headerMenu = null;
    if (phoneOptions) { phoneOptions.open = false; state.mobileViewOptions = false; }
    return (phoneOptions || menu)?.querySelector(":scope > summary");
  }
  function bulkMenu() {
    return `<details class="board-menu table-bulk-menu" data-board-menu="table-bulk" ${state.headerMenu === "table-bulk" ? "open" : ""}>
      <summary>Bulk edit<svg class="icon menu-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg></summary>
      <div class="board-menu-panel table-menu-panel" id="grid-bulk" role="group" aria-label="Bulk edit">
        <label class="field"><span>Apply to</span><select id="bulk-scope"><option value="selected" disabled>Selected rows</option><option value="page" selected>This page (${new Set(rowIds).size})</option><option value="matching">All matches (${matchingRows.length})</option></select></label>
        <label class="field"><span>Status</span><select id="bulk-status"><option value="">Choose status…</option>${options(state.config.statuses, "", ctx.statusNames)}</select></label>
        <div class="menu-footer"><button type="button" class="button small" data-feature="bulk-archive">${ctx.icon("archive")}Archive cards</button></div>
      </div></details>`;
  }
  const bulkAllowed=ids=>{if(ids.length>500) {toast("Use filters to get 500 cards or fewer. Then do the bulk change.",true);return false;}if(ids.some(id=>readOnlyCard(task(id)))) {toast("The selection has cards that come from Jira or from notes. Take them out of it first.",true);return false;}return ids.length>0;};
  const fieldValue = (t, key) =>
    key.startsWith("fields.") ? t.fields?.[key.slice(7)] : key === "project" ? projectName(state.config, t.project) : t[key];
  const fields = () => [
    ...standard.filter((key) => (key === "project" ? state.data_sources : fieldOn(state.config, key))),
    ...(state.config?.fields || []).map((f) => `fields.${f.id}`),
  ];
  const fieldName = (key) =>
    !key
      ? "Unmapped"
      : key === "key"
        ? "ID"
        : key === "project"
          ? "Data source"
        : key === "body"
          ? "Description"
          : key.startsWith("fields.")
            ? state.config.fields.find((f) => `fields.${f.id}` === key)?.name
            : label(key);
  const selectValue = (key, value, text) =>
    key === "type"
      ? `<span class="task-type ${esc(value)}">${typeIcon(ctx.icon, state.config, value)}</span>`
      : key === "assignee"
        ? ctx.assigneeHTML({ assignee: value })
        : key === "priority"
          ? ctx.icon(`priority-${value || "none"}`)
          : esc(text);
  function refreshSelect(select) {
    const wrapper = select.closest(".table-cell-select");
    if (!wrapper || !select.matches("select")) return;
    const text = select.selectedOptions[0]?.label || "";
    wrapper.title = text;
    wrapper.querySelector(".table-cell-value").innerHTML = selectValue(
      select.dataset.taskField, select.value, text,
    );
    refreshTaskControlColors(wrapper, state);
  }
  document.addEventListener("change", (event) => {
    if (event.target.matches(".table-cell-select > select")) refreshSelect(event.target);
  });
  tableColumnDrag(ctx, fieldName);
  // ID, Type and Assignee start just wide enough for their heading and values; ID grows for long
  // project keys, about 9px a character in its monospace font.
  const narrow = { type: 100, assignee: 128 };
  const columnWidth = key => key === "key"
    ? Math.min(160, Math.max(90, 26 + 9 * state.tasks.reduce((n, t) => Math.max(n, (t.key || "").length), 0)))
    : narrow[key] || (["title", "body"].includes(key) ? 300 : 160);
  function config() {
    const saved =
      state.tableColumns ||
      fields().map((key) => ({
        key,
        width: columnWidth(key),
        visible: true,
      }));
    const valid = saved.filter((c) => fields().includes(c.key));
    for (const key of fields()) {
      if (!valid.some((c) => c.key === key)) {
        const column = { key, width: columnWidth(key), visible: true };
        if (key === "body")
          valid.splice(valid.findIndex(c => c.key === "title") + 1, 0, column);
        else valid.push(column);
      }
    }
    return valid;
  }
  function descriptionText(body) {
    const source = taskAttachmentContent(body, state.project.id).description;
    if (!source.trim()) return "";
    const template = document.createElement("template");
    template.innerHTML = ctx.markdown(source);
    template.content.querySelectorAll("p,li,br,div,pre,blockquote,h1,h2,h3,h4,h5,h6,tr,td,th")
      .forEach(el => el.append(" "));
    template.content.querySelectorAll("img").forEach(el => el.replaceWith(el.alt || ""));
    return template.content.textContent.replace(/\s+/g, " ").trim();
  }
  const tableWidth = () =>
    `calc(${phone.matches ? "0px" : "var(--table-selection-width, 94px)"} + ${columns.map(column => phone.matches && column.key === "title" ? "var(--table-phone-title-width)" : `${column.width || 160}px`).join(" + ") || "0px"})`;
  function columnsMenu() {
    return `<details class="board-menu table-columns-menu" data-board-menu="table-columns" ${state.headerMenu === "table-columns" ? "open" : ""}><summary>Columns<svg class="icon menu-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg></summary><div class="board-menu-panel table-columns-panel" data-menu-keep-open><header><strong>Table columns</strong><button type="button" class="icon-button" data-feature="columns-close" aria-label="Close table columns">${ctx.icon("close")}</button></header><div id="column-list">${state.tableColumns.map((c, i) => `<div class="column-setting" data-column-setting="${esc(c.key)}"><label><input type="checkbox" data-column-visible="${esc(c.key)}" ${c.visible !== false ? "checked" : ""}><span>${esc(fieldName(c.key))}</span></label><button type="button" class="icon-button" data-feature="column-up" data-index="${i}" aria-label="Move ${esc(fieldName(c.key))} up" title="Move up" ${i === 0 ? "disabled" : ""}>${ctx.icon("priority-high")}</button><button type="button" class="icon-button" data-feature="column-down" data-index="${i}" aria-label="Move ${esc(fieldName(c.key))} down" title="Move down" ${i === state.tableColumns.length - 1 ? "disabled" : ""}>${ctx.icon("down")}</button></div>`).join("")}</div><small>Changes apply immediately. Drag a header to move it. Drag its edge to change its width. Alt + ← / → moves the header that has the focus.</small><footer class="table-columns-footer"><button type="button" class="button small" data-feature="table-export">${ctx.icon("download")}Export filtered CSV</button></footer></div></details>`;
  }
  function redrawColumns(key, action) {
    const top = $("#column-list")?.scrollTop || 0;
    const scroll = $(".table-scroll")?.scrollLeft || 0;
    state.headerMenu = "table-columns";
    renderView(true);
    $("#column-list").scrollTop = top;
    const table = $(".table-scroll");
    if (table) table.scrollLeft = scroll;
    const row = $(`[data-column-setting="${CSS.escape(key)}"]`);
    const target = action && row.querySelector(`[data-feature="${action}"]:not(:disabled)`);
    (target || row.querySelector("input")).focus({ preventScroll: true });
  }
  // Every card is a Parent choice, so a row holds only its own parent until its menu is used
  // (F0.22-44): a page of 100 rows of a 3,000-card project drew 300,000 options.
  function parentOptions(id, value, all) {
    const choices = all ? home(state, task(id)).tasks.filter((x) => x.id !== id) : state.tasks.filter((x) => x.id === value);
    return `<option value="">No parent</option>${choices.map((x) => `<option value="${esc(x.id)}" ${x.id === value ? "selected" : ""}>${esc(x.title)}</option>`).join("")}`;
  }
  function fillParents(event) {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement) || !select.hasAttribute("data-parent-options")) return;
    select.removeAttribute("data-parent-options");
    select.innerHTML = parentOptions(select.dataset.id, select.value, true);
  }
  // The shared menu announces itself before it reads the options; a typed letter or an arrow key
  // picks from them all. Not on focus: options changing under a press stop it opening the menu.
  document.addEventListener("selectopen", fillParents, true);
  document.addEventListener("keydown", (event) => { if (!["Tab", "Escape", "Shift", "Control", "Alt", "Meta"].includes(event.key) && !event.ctrlKey && !event.metaKey) fillParents(event); }, true);
  function render(input) {
    const preferences = tools.preferences();
    const parents=new Map(state.tasks.map(t=>[t.id,t]));
    const result = tableResult(input, preferences, state.config, state.tasks, {
      me: state.session?.user?.username || "",
    });
    matchingRows = [...new Map(result.tasks.map((t) => [t.id, t])).values()];
    state.tableGroupPaths = [...result.counts.keys()];
    const total = result.tasks.length;
    const pages = Math.max(1, Math.ceil(total / 100));
    state.page = Math.min(state.page || 0, pages - 1);
    const tasks = result.tasks.slice(state.page * 100, (state.page + 1) * 100);
    state.tableColumns = config();
    columns = state.tableColumns.filter((c) => c.visible !== false).map(c => ({ ...c }));
    // Phone identity comes first without rewriting the saved desktop layout.
    if (phone.matches) columns.sort((a, b) => Number(b.key === "title") - Number(a.key === "title"));
    let pinOffset = 0;
    for (const col of columns) {
      col.pinOffset = pinOffset;
      if (["key", "title"].includes(col.key)) pinOffset += col.width || 160;
    }
    rowIds = [];
    cells = [];
    anchor = null;
    focus = null;
    const custom = (key, config = state.config) =>
      config.fields.find((f) => `fields.${f.id}` === key);
    const cell = (t, key) => {
      const config = configOf(state.config, t), field = custom(key, config),
        value = fieldValue(t, key),
        attrs = `tabindex="-1" data-task-field="${esc(key)}" data-id="${esc(t.id)}" aria-label="${esc(fieldName(key))} for ${esc(t.title)}"`;
      const select = (choices, text, extra = "") => `<span class="table-cell-select" ${taskColorAttributes(state, key, value)} title="${esc(text)}"><select ${attrs} ${extra} ${taskColorAttributes(state, key, value)}>${choices}</select><span class="table-cell-value" aria-hidden="true">${selectValue(key, value, text)}</span><span class="table-cell-chevron" aria-hidden="true">${ctx.icon("chevron")}</span></span>`;
      const values =
        key === "type"
          ? config.types
          : key === "status"
            ? nextStatuses(config, t.status)
            : key === "priority"
              ? priorityOptions
              : field?.type === "select"
                ? field.options
                : null;
      if (key === "status" && !value) return '<span class="table-cell-readonly" title="The type of this card has no status."></span>';
      if(sourceReadOnly(t,key) && !["key","project","body"].includes(key)) {
        const names = { assignee: () => value || "Unassigned", type: () => label(value), status: () => statusName(t, ctx.statusNames), priority: () => priorityLabel(value), parent: () => parents.get(value)?.title, due: () => value && new Date(`${value}T12:00:00`).toLocaleDateString() };
        const text = (Object.hasOwn(names, key) ? names[key]() : Array.isArray(value) ? value.join(", ") : value) ?? "";
        const about = `title="${esc([text, "Managed by the connected source"].filter(Boolean).join(" · "))}"`, name = `role="img" aria-label="${esc(fieldName(key))}: ${esc(text)}. Managed by the connected source." ${about}`;
        if (["type", "assignee"].includes(key)) return `<span class="table-cell-readonly" ${name}>${selectValue(key, value, text)}</span>`;
        // The look of a cell that can change, without its control.
        if (["status", "priority"].includes(key)) return `<span class="table-cell-select" ${taskColorAttributes(state, key, value)} ${name}><span class="table-cell-value" aria-hidden="true">${selectValue(key, value, text)}</span></span>`;
        return `<span class="table-cell-readonly" ${about}><span class="table-cell-value">${esc(text)}</span>${key === "title" && !readOnlyCard(t) ? `<small class="source-badge">${esc(sourceLabel(t))}</small>` : ""}</span>`;
      }
      if (key === "key")
        return `<span class="task-id">${esc(t.key || "")}</span>`;
      if (key === "project" || (key.startsWith("fields.") && !field))
        return `<span class="table-cell-readonly" ${field || key === "project" ? "" : 'title="The project of this card does not have this field."'}>${esc(value ?? "")}</span>`;
      if (key === "body") {
        const preview = descriptionText(value), empty = readOnlyCard(t) ? "No description" : "Add a description…";
        return `<button type="button" class="table-description ${preview ? "" : "is-empty"}" tabindex="-1" data-action="task-open" data-id="${esc(t.id)}" aria-label="${readOnlyCard(t) ? "Open" : "Edit"} description for ${esc(t.title)}" title="${esc(preview || empty)}">${esc(preview.slice(0, 500) || empty)}</button>`;
      }
      if (key === "assignee")
        return select(assigneeOptions(home(state, t), value, esc), value || "Unassigned");
      if (key === "type")
        return select(values.map(type => `<option value="${esc(type)}" data-icon="${esc(typeIconName(config, type))}" ${type === value ? "selected" : ""}>${esc(label(type))}</option>`).join(""), label(value));
      if (values)
        return select(options(values, value, key === "status" ? ctx.statusNames : key === "priority" ? priorityLabels : undefined), key === "status" ? statusName(t, ctx.statusNames) || label(value) : key === "priority" ? priorityLabel(value) : label(value || values[0] || ""));
      if (key === "parent")
        return select(parentOptions(t.id, value, false), parents.get(value)?.title || "No parent", "data-parent-options");
      if (field?.type === "checkbox")
        return select(options(["false", "true"], String(value || false)), label(String(value || false)));
      return `<input ${attrs} type="${["start", "due"].includes(key) || field?.type === "date" ? "date" : key === "estimate" || field?.type === "number" ? "number" : "text"}" value="${esc(Array.isArray(value) ? value.join(", ") : (value ?? ""))}" ${key === "title" ? 'maxlength="300" required' : key === "start" && t.due ? `max="${esc(t.due)}"` : key === "due" && t.start ? `min="${esc(t.start)}"` : ""}>`;
    };
    // Phones have no column for the handle and the open button, so the title has the width.
    const lead = phone.matches ? 0 : 1;
    let previous = [],
      body = "";
    for (const t of tasks) {
      const path = result.groupPath(t);
      let hidden = false;
      for (let level = 0; level < path.length; level++) {
        const group = JSON.stringify(path.slice(0, level + 1));
        if (
          !hidden &&
          (previous.length === 0 ||
            path.slice(0, level + 1).some((v, i) => v !== previous[i]))
        ) {
          const collapsed = state.tableCollapsed?.has(group),
            key = preferences.groups[level];
          body += `<tr class="table-group-row"><td colspan="${columns.length + lead}"><button type="button" data-table-action="group-toggle" data-group="${esc(group)}" aria-expanded="${!collapsed}" style="padding-left:${12 + level * 20}px">${ctx.icon("chevron")}<span class="table-group-field">${esc(fieldName(key))}</span><strong>${esc(tools.display(key, path[level]))}</strong><span class="count">${result.counts.get(group)} cards</span><span class="table-group-summary">${result.summaries.get(group).estimate} h · ${result.summaries.get(group).done}/${result.counts.get(group)} complete${result.summaries.get(group).unestimated ? ` · ${result.summaries.get(group).unestimated} unestimated` : ""}</span></button></td></tr>`;
        }
        if (state.tableCollapsed?.has(group)) hidden = true;
      }
      previous = path;
      if (hidden) continue;
      const r = rowIds.length;
      rowIds.push(t.id);
      const parent = preferences.outline && t.parent ? `<small class="table-parent-context" style="padding-inline-start:${Math.min(12,result.depths.get(t.id)||0)*12+8}px">↳ ${esc(parents.get(t.parent)?.key || t.parent)}${!result.depths.get(t.id)?" · parent outside this group or filter":""}</small>` : "";
      body += `<tr data-table-task="${esc(t.id)}" data-task-order-row="${esc(t.id)}" data-card="${esc(t.id)}" data-task-order-group="${esc(JSON.stringify(path))}">${phone.matches ? "" : `<td class="task-row-controls"><div class="task-row-actions">${taskReorderHandle(t, esc)}<button class="table-open" data-action="task-open" data-id="${t.id}" aria-label="Open ${esc(t.title)}" title="Open card details">${ctx.icon("external")}</button></div></td>`}${columns.map((c, k) => `<td role="gridcell" tabindex="${r === 0 && k === 0 ? 0 : -1}" data-cell="${r},${k}" data-column-key="${esc(c.key)}" style="--pin-offset:${c.pinOffset}px">${c.key === "title" ? `<div class="table-title-line">${cell(t, c.key)}<button type="button" class="phone-table-key" tabindex="-1" data-action="task-open" data-id="${esc(t.id)}" aria-label="Open ${esc(cardName(t))}" title="Open card">${esc(t.key || "")}</button></div>${parent}` : cell(t, c.key)}</td>`).join("")}</tr>`;
    }
    // With no cards and no filter there is nothing to blame: say so as List does.
    const filtered = !!(state.search?.trim() || state.status !== "all" || state.type !== "all" || preferences.query
      || preferences.filters.some(activeTableFilter) || Object.values(state.extraFilters || {}).some((v) => v?.length || v === true || Object.values(v || {}).some(Boolean)));
    const empty = !state.tasks.length && !filtered;
    const controls = `${tools.html()}<div class="grid-tools">${columnsMenu()}<span id="grid-selection-count" class="sr-only" role="status"></span>${bulkMenu()}</div>`;
    if (empty) return { controls, html: `<div class="empty">${ctx.icon("leaf")}<h2>${noCards(state)?.[0] || "Create your first card"}</h2><p>${noCards(state)?.[1] || "Choose New → Card to add your first card."}</p></div>` };
    return { controls, html: `<div class="table-scroll" data-keep-scroll="table"><table class="task-table spreadsheet" style="width:${tableWidth()}" role="grid" aria-label="Cards spreadsheet"><colgroup>${phone.matches ? "" : '<col style="width:var(--table-selection-width)">'}${columns.map((c) => `<col data-table-col="${esc(c.key)}" style="width:${phone.matches && c.key === "title" ? "var(--table-phone-title-width)" : `${c.width || 160}px`}">`).join("")}</colgroup><thead><tr>${phone.matches ? "" : '<th><span class="sr-only">Row actions</span></th>'}${columns
      .map((c) => {
        const sort = preferences.sorts.findIndex((s) => s.field === c.key),
          active = preferences.filters.some(
            (f) => f.field === c.key && activeTableFilter(f),
          );
        return `<th data-column-key="${esc(c.key)}" style="--pin-offset:${c.pinOffset}px" aria-sort="${sort === 0 ? (preferences.sorts[sort].dir === 1 ? "ascending" : "descending") : sort > 0 ? "other" : "none"}"><div class="table-column-heading ${(c.width || 160) <= 128 ? "table-column-compact" : ""}"><button type="button" class="table-column-grip" data-column-drag="${esc(c.key)}" aria-label="Move ${esc(fieldName(c.key))} column" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="Drag to move ${esc(fieldName(c.key))}. Alt + Left/Right moves this column.">${ctx.icon("drag")}</button><button type="button" data-table-sort-column="${esc(c.key)}" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="Sort ${esc(fieldName(c.key))}: ascending, descending, then clear. Shift-click to add a sort." aria-label="Sort by ${esc(fieldName(c.key))}"><span class="table-column-name">${esc(fieldName(c.key))}</span>${sort >= 0 ? `<span class="table-sort-indicator">${preferences.sorts[sort].dir === 1 ? "↑" : "↓"}${preferences.sorts.length > 1 ? sort + 1 : ""}</span>` : ""}</button><details class="board-menu table-header-menu ${active ? "has-active-filter" : ""}"><summary aria-label="${esc(fieldName(c.key))} column actions${active ? ", filter active" : ""}">${ctx.icon("more")}</summary><div class="board-menu-panel"><header><strong>${esc(fieldName(c.key))}</strong><small>${esc(c.key.startsWith("fields.") ? custom(c.key)?.type || "text" : ["due", "start"].includes(c.key) ? "Date" : c.key === "estimate" ? "Number of hours" : "Card field")}</small></header>${[
          ["asc", "Sort ascending", "priority-high"],
          ["desc", "Sort descending", "down"],
          ["filter", "Filter column", "filter"],
          ["group", "Group by column", "group"],
          ["hide", "Hide column", "hide"],
        ]
          .map(
            ([action, title, glyph]) => {
              const applied = action === "group" ? preferences.groups.includes(c.key)
                : ["asc", "desc"].includes(action) && sort >= 0 && preferences.sorts[sort].dir === (action === "asc" ? 1 : -1);
              return `<button type="button" data-table-column-action="${action}" data-column="${esc(c.key)}" ${applied ? 'data-applied="true" aria-description="Applied now"' : ""}>${ctx.icon(glyph)}<span>${title}</span>${applied ? `<span class="column-action-check">${ctx.icon("check")}</span>` : ""}</button>`;
            },
          )
          .join(
            "",
          )}</div></details></div><span class="column-resizer" data-resize-column="${esc(c.key)}" role="separator" aria-orientation="vertical" aria-valuemin="90" aria-valuemax="900" aria-valuenow="${c.width || 160}" aria-valuetext="${c.width || 160} pixels" aria-label="Resize ${esc(fieldName(c.key))}" tabindex="0"></span></th>`;
      })
      .join(
        "",
      )}</tr></thead><tbody>${body || `<tr><td colspan="${columns.length + lead}"><div class="table-no-results">No cards match these filters. <button class="button soft" data-table-action="clear-filters">Clear column filters</button><button class="button small" data-action="filters-reset">Clear all filters</button></div></td></tr>`}</tbody></table></div><span class="sr-only" data-table-reorder-status role="status" aria-live="polite"></span>${pages > 1 ? `<div class="pagination"><button class="button small" data-feature="page-prev" ${!state.page ? "disabled" : ""}>← Previous</button><span>Page ${state.page + 1} of ${pages}</span><button class="button small" data-feature="page-next" ${state.page + 1 >= pages ? "disabled" : ""}>Next →</button></div>` : ""}` };
  }
  function paint() {
    if (!anchor || !focus) return;
    cells = [];
    $$("[data-cell]").forEach((el) => {
      const [r, c] = el.dataset.cell.split(",").map(Number),
        yes =
          r >= Math.min(anchor[0], focus[0]) &&
          r <= Math.max(anchor[0], focus[0]) &&
          c >= Math.min(anchor[1], focus[1]) &&
          c <= Math.max(anchor[1], focus[1]);
      el.classList.toggle("range-selected", yes);
      if (yes) cells.push([r, c]);
    });
    // Two or more rows in the range become Bulk edit's selected rows.
    const rows = rangeRows().length, option = $('#bulk-scope option[value="selected"]');
    if (!option) return;
    option.disabled = rows < 2;
    option.textContent = rows < 2 ? "Selected rows" : `Selected rows (${rows})`;
    $("#bulk-scope").value = rows < 2 ? ($("#bulk-scope").value === "selected" ? "page" : $("#bulk-scope").value) : "selected";
    $("#grid-selection-count").textContent = rows < 2 ? "" : `${rows} rows selected`;
  }
  function value(key, text) {
    const field = state.config.fields.find((f) => `fields.${f.id}` === key);
    if (key === "tags")
      return text
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
    if (key === "estimate" || field?.type === "number") {
      if (!text) return null;
      const number = Number(text);
      if (!Number.isFinite(number)) throw new Error("Enter a valid number.");
      return number;
    }
    if (field?.type === "checkbox") return text.toLowerCase() === "true";
    if (["start", "due", "parent"].includes(key) || field?.type === "date")
      return text || null;
    return text;
  }
  function patch(id, key, val) {
    return key.startsWith("fields.")
      ? { fields: { ...(task(id).fields || {}), [key.slice(7)]: val } }
      : { [key]: val };
  }
  const stopDragging = () => {
    if (dragging && state.toolDragging === "table-range") state.toolDragging = false;
    dragging = false;
  };
  // A right press inside the range keeps it, for the card menu's selected rows (card-menu.js).
  let keepRange = false;
  document.addEventListener("pointerdown", (event) => {
    stopDragging();
    const cell = event.target.closest("[data-cell]");
    const row = cell ? +cell.dataset.cell.split(",")[0] : -1;
    keepRange = event.button === 2 && rangeRows().length > 1 && row >= Math.min(anchor[0], focus[0]) && row <= Math.max(anchor[0], focus[0]);
    if (!cell || keepRange) return;
    const point = cell.dataset.cell.split(",").map(Number);
    if (!event.shiftKey || !anchor) anchor = point;
    focus = point;
    pressed = true;
    dragging = event.pointerType === "mouse" && event.button === 0;
    paint();
    if (event.shiftKey) event.preventDefault();
  });
  // Dragging the mouse across cells extends the range, as in a spreadsheet.
  document.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    if (!(event.buttons & 1)) return stopDragging();
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-cell]");
    if (!cell || cell.dataset.cell === String(focus)) return;
    focus = cell.dataset.cell.split(",").map(Number);
    // A repaint would drop the range, so refreshes wait (app.js refreshBlocked).
    state.toolDragging ||= "table-range";
    getSelection()?.removeAllRanges();
    paint();
  });
  for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { stopDragging(); keepRange = false; });
  document.addEventListener("focusin", (event) => {
    const cell = event.target.closest("[data-cell]");
    if (!cell) return;
    if (keepRange) return;
    focus = cell.dataset.cell.split(",").map(Number);
    // Tabbing in from outside the grid starts a new range; a press already set it.
    if (!anchor || (!pressed && !event.relatedTarget?.closest?.("[data-cell]"))) anchor = focus;
    pressed = false;
    paint();
    if (event.target.matches("input,select"))
      event.target.dataset.editStart = event.target.value;
  });
  document.addEventListener("copy", (event) => {
    if (state.view !== "table" || !cells.length || state.dialog) return;
    if (
      cells.length === 1 &&
      document.activeElement?.selectionStart !==
        document.activeElement?.selectionEnd
    )
      return;
    const rows = [];
    for (
      let r = Math.min(anchor[0], focus[0]);
      r <= Math.max(anchor[0], focus[0]);
      r++
    ) {
      const values = [];
      for (
        let c = Math.min(anchor[1], focus[1]);
        c <= Math.max(anchor[1], focus[1]);
        c++
      ) {
        const val = fieldValue(task(rowIds[r]), columns[c].key);
        values.push(
          String(Array.isArray(val) ? val.join(", ") : (val ?? "")).replace(
            /[\t\n\r]/g,
            " ",
          ),
        );
      }
      rows.push(values.join("\t"));
    }
    event.clipboardData.setData("text/plain", rows.join("\n"));
    event.preventDefault();
  });
  document.addEventListener("paste", async (event) => {
    if (
      state.view !== "table" ||
      state.dialog ||
      !focus ||
      !event.target.closest(".spreadsheet")
    )
      return;
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text)) return;
    event.preventDefault();
    // Into the range from its top-left cell, however it was picked.
    const start = [0, 1].map((i) => Math.min(anchor?.[i] ?? focus[i], focus[i]));
    const targets = rowIds.slice(start[0]).map(task),
      map = columns.slice(start[1]).map((c) => c.key);
    const count = Math.max(
      ...text
        .replace(/\r/g, "")
        .trimEnd()
        .split("\n")
        .map((row) => row.split("\t").length),
    );
    let plan;
    const build = () =>
      preparePaste(
        text,
        targets,
        map,
        state.config,
        state.tasks,
        // As the server: free-text names only while the organisation has nobody set up.
        (card) => {
          const own = home(state, card);
          return own.organisation?.people?.length || own.organisation?.teams?.length ? projectPeople(own).map((p) => p.name) : null;
        },
      );
    const preview = () => {
      plan = build();
      document.querySelector("#paste-preview").innerHTML =
        `<p>${plan.patches.size} cards to change · ${plan.rows.length} clipboard rows. The columns follow the clipboard order. Pencils saves each change separately. If the server rejects a save, it stays in Recovery.</p><div class="paste-mapping">${Array.from(
          { length: count },
          (_, i) =>
            `<label>Clipboard column ${i + 1}<select data-paste-map="${i}"><option value="">Choose column</option>${columns
              .filter((c) => !["key", "project"].includes(c.key))
              .map(
                (c) =>
                  `<option value="${esc(c.key)}" ${map[i] === c.key ? "selected" : ""}>${esc(fieldName(c.key))}</option>`,
              )
              .join("")}</select></label>`,
        ).join("")}</div>${
          plan.errors.length
            ? `<div role="alert"><strong>${plan.errors.length} problems — Pencils will save nothing</strong><ul>${plan.errors
                .slice(0, 50)
                .map((error) => `<li>${esc(error)}</li>`)
                .join("")}</ul></div>`
            : "<p>Pencils checked the values, date ranges, workflow moves and hierarchy. Review the values below.</p>"
        }<div class="table-scroll"><table><thead><tr><th>Card</th>${map
          .slice(0, count)
          .map((key) => `<th>${esc(fieldName(key) || "Unmapped")}</th>`)
          .join(
            "",
          )}</tr></thead><tbody>${plan.rows.map((row, i) => `<tr><th>${esc(targets[i]?.key || targets[i]?.title || "No row")}</th>${row.map((value) => `<td>${esc(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      document.querySelector("#paste-apply").disabled = !!plan.errors.length;
    };
    showDialog(
      `<dialog class="dialog wide-dialog">${dialogHead("Review pasted changes")}<div class="dialog-body" id="paste-preview"></div><div class="dialog-foot"><button class="button" id="paste-cancel">Cancel</button><button class="button primary" id="paste-apply">Apply changes</button></div></dialog>`,
      "paste",
    );
    preview();
    document
      .querySelector("#paste-preview")
      .addEventListener("change", (event) => {
        if (event.target.dataset.pasteMap != null) {
          map[+event.target.dataset.pasteMap] = event.target.value;
          preview();
        }
      });
    document.querySelector("#paste-cancel").onclick = () =>
      closeDialog(false, { confirmDirty: false });
    document.querySelector("#paste-apply").onclick = async (event) => {
      if (plan.errors.length) return;
      event.target.disabled = true;
      try {
        for (const [id, changes] of plan.patches)
          await patchTask(id, changes, false);
        closeDialog(true);
        renderView(true);
        toast(
          `Sent the changes for ${plan.patches.size} cards. Rejected saves stay in Recovery.`,
        );
      } catch (error) {
        toast(error.message, true);
        event.target.disabled = false;
      }
    };
  });

  document.addEventListener("keydown", (event) => {
    if (
      state.view !== "table" ||
      state.dialog ||
      (event.key === "Tab" && (event.ctrlKey || event.metaKey || event.altKey)) ||
      !event.target.closest(".spreadsheet")
    )
      return;
    const resize = event.target.closest("[data-resize-column]");
    if (resize && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
      event.preventDefault();
      const cols = config();
      const key = resize.dataset.resizeColumn;
      const column = cols.find((c) => c.key === key);
      column.width = Math.max(
        90,
        Math.min(900, (column.width || 160) +
          (event.key === "ArrowRight" ? 20 : -20)),
      );
      state.tableColumns = cols;
      renderView(true);
      $(`[data-resize-column="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const currentCell = event.target.closest("[data-cell]");
    if (!currentCell) return;
    const point = currentCell.dataset.cell.split(",").map(Number);
    const editing = event.target !== currentCell;
    if (event.key === "Enter" && event.target.matches(".table-description")) return;
    const directions = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    if (event.key === "Escape" && editing) {
      event.preventDefault();
      event.target.value = event.target.dataset.editStart ?? event.target.value;
      refreshSelect(event.target);
      currentCell.focus();
      return;
    }
    if (event.key === "Enter" && !editing) {
      event.preventDefault();
      const control = currentCell.querySelector("input,select,button");
      if (control) {
        if (control.matches(".table-description")) {
          control.click();
          return;
        }
        control.dataset.editStart = control.value;
        control.focus();
        if (control.type === "text") control.select();
      }
      return;
    }
    const move = (!editing || event.altKey) && directions[event.key];
    if (!move && event.key !== "Tab" && !(editing && event.key === "Enter"))
      return;
    // Shift+arrows move the range's far end, wherever the keyboard is; Shift+Tab and Shift+Enter
    // only move back.
    const extend = event.shiftKey && !!move;
    let next;
    if (event.key === "Tab") {
      const index =
        point[0] * columns.length + point[1] + (event.shiftKey ? -1 : 1);
      if (index < 0 || index >= rowIds.length * columns.length) return;
      next = [Math.floor(index / columns.length), index % columns.length];
    } else {
      const delta = move || [event.shiftKey ? -1 : 1, 0], from = extend && anchor && focus ? focus : point;
      next = [
        Math.max(0, Math.min(rowIds.length - 1, from[0] + delta[0])),
        Math.max(0, Math.min(columns.length - 1, from[1] + delta[1])),
      ];
    }
    event.preventDefault();
    if (editing)
      event.target.dispatchEvent(new Event("change", { bubbles: true }));
    if (!anchor) anchor = point;
    focus = next;
    if (!extend) anchor = next;
    paint();
    $$('[data-cell][tabindex="0"]').forEach((cell) => (cell.tabIndex = -1));
    const nextCell = $(`[data-cell="${next}"]`);
    if (nextCell) {
      nextCell.tabIndex = 0;
      nextCell.focus();
    }
  });
  let resize = null;
  document.addEventListener("pointerdown", (event) => {
    const el = event.target.closest("[data-resize-column]");
    if (!el) return;
    event.preventDefault();
    resize = {
      key: el.dataset.resizeColumn,
      x: event.clientX,
      width: el.closest("th").offsetWidth,
    };
    el.setPointerCapture(event.pointerId);
  });
  document.addEventListener("pointermove", (event) => {
    if (!resize) return;
    const width = Math.max(
      90,
      Math.min(900, resize.width + event.clientX - resize.x),
    );
    const cols = config();
    cols.find((c) => c.key === resize.key).width = width;
    state.tableColumns = cols;
    const index = columns.findIndex((c) => c.key === resize.key);
    if (index >= 0) columns[index].width = width;
    const col = $(`.spreadsheet col[data-table-col="${CSS.escape(resize.key)}"]`);
    if (col) col.style.width = `${width}px`;
    const table = $(".spreadsheet");
    if (table) table.style.width = tableWidth();
    const heading = $(`[data-resize-column="${CSS.escape(resize.key)}"]`)
      ?.closest("th").querySelector(".table-column-heading");
    heading?.classList.toggle("table-column-compact", width <= 128);
  });
  document.addEventListener("pointerup", () => {
    if (!resize) return;
    resize = null;
    renderView(true);
  });
  document.addEventListener("change", async (event) => {
    const el = event.target;
    if (el.id === "bulk-status" && el.value) {
      const ids=bulkIds();if(!bulkAllowed(ids)) {el.value="";return;}
      const blocked = ids
        .map(task)
        .find((t) => t && !canTransition(configOf(state.config, t), t.status, el.value));
      if (blocked) {
        toast(transitionError(configOf(state.config, blocked), blocked.status, el.value), true);
        el.value = "";
        return;
      }
      if (
        !(await confirmAction({ anchor: bulkConfirmAnchor(), title: "Change status?", message: `Set ${bulkDescription(ids.length)} to ${ctx.statusNames[el.value] || el.value}.`, confirmLabel: "Change status" }))
      ) {
        el.value = "";
        return;
      }
      for (const id of ids.filter((id) => task(id)))
        await patchTask(id, { status: el.value }, false);
      renderView(true);
    }
  });
  async function click(action, el) {
    if (action === "table-export") {
      const csv = (value) => {
        let text = String(
          Array.isArray(value) ? value.join(", ") : (value ?? ""),
        );
        if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replaceAll('"', '""') + '"';
      };
      const data = [
        columns.map((c) => csv(fieldName(c.key))).join(","),
        ...matchingRows.map((t) =>
          columns.map((c) => csv(fieldValue(t, c.key))).join(","),
        ),
      ].join("\r\n");
      const url = URL.createObjectURL(
        new Blob(["\ufeff", data], { type: "text/csv;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "matching-tasks.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Exported ${matchingRows.length} filtered cards from all pages.`);
      return true;
    }
    if (action === "column-up" || action === "column-down") {
      const i = Number(el.dataset.index),
        j = i + (action === "column-up" ? -1 : 1);
      if (j < 0 || j >= state.tableColumns.length) return true;
      const key = state.tableColumns[i].key;
      [state.tableColumns[i], state.tableColumns[j]] = [
        state.tableColumns[j],
        state.tableColumns[i],
      ];
      redrawColumns(key, action);
      return true;
    }
    if (action === "columns-close") {
      state.headerMenu = null;
      const menu = $(".table-columns-menu");
      menu.open = false;
      menu.querySelector("summary").focus({ preventScroll: true });
      return true;
    }
    if (action === "bulk-archive") {
      const ids=bulkIds();
      if(!bulkAllowed(ids)) return true;
      if(await confirmAction({ anchor: bulkConfirmAnchor(), title: "Archive these cards?", message: `Archive ${bulkDescription(ids.length)}. They stay available with Include archived.`, confirmLabel: "Archive" })) {
        for(const id of ids) if(task(id)) await patchTask(id,{archived:true},false);
        renderView(true);
      }
      return true;
    }
    return false;
  }
  document.addEventListener("change", (event) => {
    if (event.target.dataset.columnVisible) {
      state.tableColumns.find(
        (c) => c.key === event.target.dataset.columnVisible,
      ).visible = event.target.checked;
      redrawColumns(event.target.dataset.columnVisible);
    }
  });
  return {
    render,
    click,
    value,
    patch,
    preferences: tools.preferences,
    persist: tools.persist,
  };
}
