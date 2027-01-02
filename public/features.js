import { listGroupToggle, listGroupState, installListGroupCollapse } from "./task-group-collapse.js";
import { readRepeat } from "./task-time-fields.js";
import { installDates, installTitle } from "./task-editor-fields.js";
import { finishPopupExits } from "./popup-motion.js";
import { confirmAction } from "./confirm-popover.js";
import { deferredController } from "./deferred-controller.js";
import { hasUnsentWork } from "./unsent-work.js";
import { DEFAULT_TASK_TYPES } from "./task-types.js";
import { kanbanGroup, kanbanGroups } from "./kanban-model.js";
import { priorityLabel, priorityOptions } from "./task-priority.js";
import { matchesProjectFilters, assigneeFilterValue } from "./project-filters.js";
import { randomUUID } from "./uuid.js";
import {projectAutomations} from "./project-automations.js";
import { projectSettings } from "./project-settings.js";
import { installHome } from "./home.js";
import {projectSources} from "./project-sources.js";
import { showSchedulePreview } from "./schedule-preview.js";
import { localDate } from "./task-visibility.js";
import { draftAutosave } from "./draft-autosave.js";
import { installHotkeys } from "./hotkeys.js";
import { installBottomBar } from "./bottom-bar.js";
import { installSearchItems, markWords } from "./search-items.js";
import { taskAutosave } from "./task-autosave.js";
import { boardComments, changeComments } from "./board-comments.js";
import { workflowEditor } from "./workflow-editor.js";
import { projectCreateSteps } from "./project-create.js";
import { organisationTeams, projectPeopleControls, projectPeople } from "./teams.js";
import { cardContext, configOf, fromSource, projectName } from "./source-join.js";
import { taskModalControls } from "./task-modal.js";
import { projectTags } from "./project-tags.js";
import { containPanelScroll } from "./scroll-gestures.js";
import { parseTags } from "./task-tags.js";
import { taskAttachments } from "./task-attachments.js";
import { taskRelationshipsEditor } from "./task-relationships.js";
import { taskDocumentsEditor } from "./task-documents.js";
import { documentReference } from "./document-model.js";
import { taskNotes } from './task-notes.js';
import { taskDescription } from "./task-description.js";
import { taskSectionTabs } from "./task-section-tabs.js";
import { projectLayout } from "./project-layout.js";
import { personalSettings } from "./personal-settings.js";
import { planning } from "./planning.js";
import { grid } from "./grid.js";
import { taskReorder } from "./task-reorder.js";
import { groupPreference, saveGroupPreference, orderGroups, naturalGroups, groupReorderHandle, groupHeadingLabel, taskGroupDrag, tagGroups } from "./task-group-order.js";
import { taskRowEditor } from "./task-row-editor.js";
import { recoveryUI } from "./recovery-ui.js";
import { clearDebugLog } from "./debug-log.js";
import { hasTypedText } from "./app-version.js";
import { contextualPopoverSelector } from "./toolbar-scroll.js";
import { forgetOfflineCopies, offlineCopy } from "./offline-copy.js";
import { fieldOn, viewOn, cardsOn } from "./card-fields.js";
import { isDone, statusLabel } from "./workflow-model.js";
import { installCardMenu, cardCopy } from "./card-menu.js";

export function installFeatures(ctx) {
  const {
    state,
    storage,
    sync,
    api,
    route,
    esc,
    icon,
    label,
    viewLabel,
    options,
    $,
    $$,
    toast,
    task,
    board,
    renderApp,
    renderView,
    refresh,
    openProject,
    taskDialog,
    showDialog,
    closeDialog,
    dialogHead,
    patchTask,
    clearProject,
  } = ctx;
  const documentFeature = deferredController(() => import("./project-documents.js").then(m => m.projectDocuments(ctx)));
  const documents = documentFeature.controller;
  let settings;
  const settingsContext = (section) => ({ ...ctx,
    openSettings: (detail = "", opts) => settings.open(section, detail, opts),
    presentSettings: (html, kind) => settings.present(html, kind, section),
    settingsSaved: () => settings.clean(),
    settingsCurrent: () => settings.current(section),
    openDiagnostics: () => settings.open("diagnostics"),
  });
  const sources = projectSources(settingsContext("sources")),
    automations = projectAutomations(settingsContext("automation")),
    drawingFeature = deferredController(() => import("./drawing-view.js").then(m => m.drawingView(ctx)), { ready: false }, ["enter", "settled"]),
    drawings = drawingFeature.controller;
  settings = projectSettings(ctx, { sources, automations, personal: () => personal, organisationEditor: (form) => dialogOpened("organisation", form) });
  const home = installHome({ ...ctx, commands });
  // Boards lead their own right-click menu with its card rows (board-context-menu.js).
  ctx.cardMenu = installCardMenu(ctx);
  ctx.refreshBlocked = refreshBlocked;
  const plan = planning(ctx),
    sheet = grid(ctx),
    recovery = recoveryUI(ctx),
    layout = projectLayout(ctx),
    canvasFeature = deferredController(() => import("./canvas.js").then(m => m.canvasFeatures({ ...ctx, layout, openBoard: drawings.enter })), { visible: () => [], edges: "", busy: false, click: false }),
    canvas = canvasFeature.controller,
    bottomBar = (ctx.bottomBar = installBottomBar({ ...ctx, commands })),
    searchItems = (ctx.searchItems = installSearchItems({ ...ctx, commands, changed: () => void searchResults($("#global-search-input")?.value || "") })),
    hotkeys = (ctx.hotkeys = installHotkeys({ ...ctx, commands, run: binding => click(binding.type === "command" ? "command-run" : "search-open", { dataset: binding.type === "command" ? { command: binding.id } : binding }) })),
    personal = personalSettings(ctx);
  taskReorder(ctx, sheet);
  taskGroupDrag(ctx);
  installListGroupCollapse(ctx);
  taskRowEditor(ctx);
  const formBases = new WeakMap();
  // For each form: its ID, the storage key of its browser draft, the draft on offer that waits for an answer, and the
  // function that ends its own draft after a save.
  const formDrafts = new WeakMap();
  let reloadWorkflow = null,
    reloadTeams = null,
    taskModal = null,
    taskEditor = null,
    attachments = null,
    relationships = null,
    documentsEditor = null,
    notesEditor = null,
    sectionTabs = null,
    autosave = null,
    taskComments = null,
    boot,
    events,
    refreshTimer,
    refreshInteraction = 0,
    lastVersion = -1,
    refreshing = false;
  const button = (key, title, extra = "") =>
    `<button type="button" class="button small" data-feature="${key}" ${extra}>${title}</button>`;
  const field = (name, title, value = "", type = "text", extra = "") =>
    `<label class="field">${esc(title)}<input name="${esc(name)}" type="${type}" value="${esc(value ?? "")}" ${extra}></label>`;
  function config() {
    return (
      state.config || {
        statuses: ["backlog", "todo", "in-progress", "review", "done"],
        types: [...DEFAULT_TASK_TYPES],
        done: ["done"],
        fields: [],
      }
    );
  }
  function progress() {
    const active = state.allTasks.filter((t) => !t.archived && t.status && !fromSource(state, t)),
      parents = new Set(active.map((t) => t.parent)),
      leaves = active.filter((t) => !parents.has(t.id)),
      done = leaves.filter((t) => isDone(state.rules, t)),
      weight = (t) => (t.estimate > 0 ? t.estimate : 1);
    return {
      done: done.length,
      total: leaves.length,
      percent: leaves.length
        ? Math.round(
            (done.reduce((s, t) => s + weight(t), 0) /
              leaves.reduce((s, t) => s + weight(t), 0)) *
              100,
          )
        : 0,
    };
  }
  function filter(t) {
    return matchesProjectFilters(t, state.extraFilters || {}, { config: config(), taskById: task });
  }
  function fieldFilters(f) {
    const names = [...new Set([...projectPeople(state).map(person => person.name), ...state.tasks.map(task => task.assignee)].filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    const assignee = f.assignee || '', legacy = assignee && assignee !== '@unassigned' && !assignee.startsWith('@person:');
    if (assignee.startsWith('@person:') && !names.includes(assignee.slice(8))) names.push(assignee.slice(8));
    const people = `<label class="field">Assignee<select id="filter-assignee" aria-label="Filter by assignee"><option value="">Anyone</option><option value="@unassigned" ${assignee === '@unassigned' ? 'selected' : ''}>Unassigned</option>${legacy ? `<option value="${esc(assignee)}" selected>${esc(assignee)} (text match)</option>` : ''}${names.map(name=>`<option value="${esc(assigneeFilterValue(name))}" ${assignee === assigneeFilterValue(name) ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
    const selectedTags = Array.isArray(f.tags) && f.tags.length ? [...f.tags] : f.tag ? [...new Set(state.tasks.flatMap(task=>task.tags || []))].filter(tag=>tag.toLocaleLowerCase().includes(f.tag.toLocaleLowerCase())) : [];
    if (f.tag && !selectedTags.length) selectedTags.push(f.tag);
    const tags = [...new Set([...projectTags(state.config, state.tasks).map(tag=>tag.name), ...selectedTags])].sort((a,b)=>a.localeCompare(b));
    const tagPicker = `<label class="field">Tags<select id="filter-tag" aria-label="Tags" multiple hidden data-checkbox-menu>${tags.map(tag=>`<option value="${esc(tag)}" ${selectedTags.includes(tag) ? 'selected' : ''}>${esc(tag)}</option>`).join('')}</select><button type="button" class="button filter-multiselect" data-multi-select="filter-tag" aria-label="Filter by tags" aria-haspopup="dialog" aria-expanded="false" title="${esc(selectedTags.length ? selectedTags.join(', ') : 'Any tag')}"><span>${esc(selectedTags.length ? selectedTags.length === 1 ? selectedTags[0] : `${selectedTags.length} selected` : 'Any tag')}</span>${icon('chevron')}</button></label>`;
    const priority = `<label class="field">Priority<select id="filter-priority" aria-label="Filter by priority"><option value="">Any priority</option>${priorityOptions.map(value=>`<option value="${value}" data-icon="priority-${value}" ${f.priority === value ? 'selected' : ''}>${priorityLabel(value)}</option>`).join('')}</select></label>`;
    const custom = config().fields.map(field=>{
      const value = f.fields?.[field.id] ?? '', attrs = `id="filter-custom-${esc(field.id)}" data-filter-custom="${esc(field.id)}" aria-label="Filter by ${esc(field.name)}"`;
      const choices = field.type === 'checkbox' ? [['','Any value'],['true','Yes'],['false','No']] : [['','Any value'],...(field.options || []).map(option=>[option,option])];
      const control = ['select','checkbox'].includes(field.type) ? `<select ${attrs}>${choices.map(([key,name])=>`<option value="${esc(key)}" ${String(value) === key ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>` : `<input ${attrs} type="${field.type === 'number' || field.type === 'date' ? field.type : 'text'}" ${field.type === 'number' ? 'step="any"' : ''} value="${esc(value)}" placeholder="${field.type === 'text' ? 'Text to find…' : 'Any value'}">`;
      return `<label class="field">${esc(field.name)}${control}</label>`;
    }).join('');
    const project = state.data_sources ? `<label class="field">Data source<select id="filter-project" aria-label="Filter by data source"><option value="">Any data source</option>${state.data_sources.map((dataSource) => `<option value="${esc(dataSource.id)}" ${dataSource.id === f.project ? "selected" : ""}>${esc(dataSource.title)}</option>`).join("")}</select></label>` : "";
    return project + people + tagPicker + priority + custom;
  }
  async function saveProject(changes) {
    const fresh = await api(route());
    const result = await api(route(), {
      method: "PATCH",
      body: { ...changes, revision: fresh.project.revision },
    });
    state.project = result;
    return result;
  }
  // Group by's select, with the toggle that reverses its groups beside it.
  function groupByField() {
    const reversed = groupPreference(storage, state.project.id, state.groupBy || "status").dir === -1;
    return `<div class="field group-by-field"><label for="group-by">Group by</label><span class="group-by-control"><select id="group-by">${options(["status", "type", "assignee", "priority", "tags", ...(state.data_sources ? ["project"] : []), "none"].filter((field) => fieldOn(state.config, field)), state.groupBy || "status", { project: "Data source", status: "Status", type: "Type", assignee: "Assignee", priority: "Priority", tags: "Tag", none: "No groups" })}</select><button type="button" id="group-direction" class="icon-button group-direction" data-feature="group-direction" data-menu-keep-open aria-pressed="${reversed}" aria-label="Reverse group order" title="${reversed ? "Groups reversed · click to restore" : "Reverse group order"}" ${state.groupBy === "none" ? "disabled" : ""}>${icon("sort")}</button></span></div>`;
  }
  function viewToolbar() {
    $(".advanced-filters")?.remove();
    const host = $("#view-toolbar");
    if (!host) return;
    const f = state.extraFilters || {};
    host.insertAdjacentHTML(
      "afterbegin",
      `${["board", "drawing", "overview"].includes(state.view) ? "" : `<div class="advanced-filters">${fieldFilters(f)}<label class="field">Deadline<select id="filter-due">${options(["", "overdue", "week", "none"], f.due || "", { "": "Any deadline", overdue: "Overdue", week: "Next 7 days", none: "No deadline" })}</select></label><label class="field">Completion<select id="filter-completion">${options(["", "open", "done"], f.completion || "", { "": "Any completion", open: "Open", done: "Completed" })}</select></label>${state.view === "list" ? groupByField() : ""}<div class="filter-checks"><label><input type="checkbox" id="filter-blocked" ${f.blocked ? "checked" : ""}> Blocked</label><label><input type="checkbox" id="filter-archived" ${f.archived ? "checked" : ""}> Include archived</label></div><div class="menu-footer"><button type="button" class="button" data-action="filters-reset">Clear filters</button></div></div>`}`,
    );
    if (state.view === "table") {
      $(".toolbar-right")?.setAttribute("hidden", "");
    } else $(".toolbar-right")?.removeAttribute("hidden");
    if (["calendar", "timeline", "capacity"].includes(state.view)) {
      // Planning views have their own ordering; task sort does not apply.
      $("#sort")?.setAttribute("hidden", "");
      $(".toolbar-right")?.setAttribute("hidden", "");
    }
    $(".kanban-group-control")?.remove();
    if (state.view === "kanban") {
      $(".toolbar-right")?.insertAdjacentHTML("afterbegin", `<label class="kanban-group-control">Swimlanes<select id="kanban-group" class="filter" aria-label="Kanban swimlanes">${options(kanbanGroups.filter((field) => (field === "project" ? state.data_sources : fieldOn(state.config, field))), kanbanGroup(state.kanbanGroupBy), { project: "Data source", none: "None", assignee: "Assignee", priority: "Priority", type: "Card type", tags: "Tag" })}</select></label>`);
    }
    layout.projectHeader();
  }
  // Tree pages hold whole hierarchies, so their count comes with them (F0.22-44).
  function pagination(total, pages = Math.ceil(total / 100)) {
    $("#pagination")?.remove();
    if (
      pages <= 1 ||
      [
        "calendar",
        "timeline",
        "capacity",
        "kanban",
        "board",
        "overview",
      ].includes(state.view)
    )
      return;
    $("#view-content")?.insertAdjacentHTML(
      "beforeend",
      `<div id="pagination" class="pagination">${button("page-prev", `${icon("chevron-left")}<span>Previous</span>`, state.page ? "" : "disabled")}<span>Page ${(state.page || 0) + 1} of ${pages} · ${total} ${state.view === "tree" ? "root groups" : "cards"}</span>${button("page-next", `<span>Next</span>${icon("chevron-right")}`, (state.page || 0) + 1 >= pages ? "disabled" : "")}</div>`,
    );
  }
  document.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-kanban-collapse]");
    if (toggle && state.view === "kanban") {
      const key = toggle.dataset.kanbanCollapse;
      const collapsed = new Set(state.kanbanCollapsed || []);
      if (collapsed.has(key)) collapsed.delete(key); else collapsed.add(key);
      state.kanbanCollapsed = [...collapsed];
      storage.set(`kanban-collapsed:${state.project.id}`, state.kanbanCollapsed);
      renderView(true);
      [...document.querySelectorAll("[data-kanban-collapse]")].find(el => el.dataset.kanbanCollapse === key)?.focus({ preventScroll: true });
      return;
    }
    const el = event.target.closest("[data-kanban-more]");
    if (!el || state.view !== "kanban") return;
    state.kanbanLimits ||= {};
    const key = `${state.project.id}/${el.dataset.kanbanMore}`;
    state.kanbanLimits[key] = (state.kanbanLimits[key] || 100) + 100;
    renderView(true);
  });
  document.addEventListener("change", (event) => {
    if (event.target.id === "filter-completion") {
      state.extraFilters ||= {};
      state.extraFilters.completion = event.target.value;
      state.page = 0;
      renderView(true);
    }
  });
  function afterRender() {
    if (state.view !== "board") drawings.reset();
    connectEvents();
    personal.render();
    if (!state.project && !state.directoryPage && !state.helpArticle)
      plan.dashboard(lastVersion).catch((e) => toast(e.message, true));
    const metric = $(".stats-strip");
    if (metric)
      metric.title =
        "Progress counts only cards without child cards. The weight of a card is its estimate, or 1 if it has none. Parent cards do not count two times.";
    ctx.updateEdges();
  }
  function taskData(form) {
    const data = new FormData(form),
      id = form.dataset.id,
      t = task(id) || formBases.get(form) || {},
      fields = { ...(t.fields || {}) };
    const comment = String(data.get("new-comment") || "").trim();
    return {
      start: data.get("start") || null,
      start_time: data.has("start_time") ? data.get("start_time") || null : t.start_time || null,
      due_time: data.has("due_time") ? data.get("due_time") || null : t.due_time || null,
      estimate: t.estimate ?? null,
      dependencies: data.getAll("dependencies"),
      related_records: data.getAll("related_records"),
      documents: data.getAll("documents"),
      boards: data.getAll("boards"),
      notes: JSON.parse(data.get('notes') || '[]'),
      tags: data.has("tags") ? parseTags(data.get("tags")) : t.tags || [],
      recurrence: readRepeat(form),
      fields,
      comments: [
        ...(t.comments || []),
        ...(comment
          ? [
              {
                id: `c-${Date.now()}`,
                author: state.session?.user?.username || "Workspace",
                created: new Date().toISOString(),
                text: comment,
              },
            ]
          : []),
      ],
    };
  }
  function draftKey(form) {
    // Organisation drafts (people and teams) belong to the organisation, whichever project is open.
    const scope = form.id === "organisation-form" ? state.organisation?.id : state.project?.id || state.organisation?.id;
    return `draft:${state.session?.user?.username || "shared"}:${scope || "workspace"}:${form.id}:${form.dataset.draftNode ? `board:${form.dataset.board}:draft:${form.dataset.draftNode}` : form.dataset.id || form.dataset.edit || "new"}`;
  }
  const openForm = () => $("dialog form") || $("#project-form") || $("#organisation-form");
  const openDraft = () => formDrafts.get($("#dialogs > dialog") ? $("#dialogs > dialog form") : openForm());
  // A card has one place in the storage for its drafts. So a newer draft carries the others that wait for an answer
  // (`kept`), and each has the ID of its form (`form`): another window can have a draft of the same card.
  const sameDraft = (a, b) => JSON.stringify(a.data) === JSON.stringify(b.data);
  const withoutDraft = (draft, gone) => !draft ? null : gone(draft) ? withoutDraft(draft.kept, gone) : { ...draft, kept: withoutDraft(draft.kept, gone) };
  // An older draft is on offer the next time that the form opens.
  function answerDraft(slot) {
    slot.offer = null;
    $(".draft-notice")?.remove();
  }
  function dialogOpened(kind, pageForm) {
    finishPopupExits();
    relationships?.destroy();
    relationships = null;
    documentsEditor?.destroy();
    documentsEditor = null;
    autosave?.destroy();
    autosave = null;
    taskComments?.destroy();
    taskComments = null;
    taskModal?.destroy();
    taskModal = null;
    attachments?.destroy();
    attachments = null;
    notesEditor?.destroy();
    notesEditor = null;
    sectionTabs?.destroy();
    sectionTabs = null;
    taskEditor?.destroy();
    taskEditor = null;
    const form = pageForm || $("dialog form"),
      slot = form && { id: randomUUID(), key: draftKey(form), offer: null, end: endDraft };
    reloadWorkflow = null;
    let own = ctx; // for a card: the rules, the cards and the files of its own project (source-join.js)
    reloadTeams =
      kind === "organisation" && form
        ? organisationTeams(
            form,
            form.dataset.id ? state.organisation : null,
            esc,
            ctx.icon,
          )
        : kind === "project" && form
          ? projectPeopleControls(form, state, esc)
          : null;
    if (kind === "organisation" && form?.dataset.id)
      formBases.set(form, structuredClone(state.organisation));
    if (kind === "task" && form) {
      const t = task(form.dataset.id) || state.dialogTask || {};
      own = cardContext(ctx, t);
      formBases.set(form, structuredClone(t));
      installTitle(form);
      installDates(form);
      sources.decorateTask(form,t);
      const description = taskDescription(form, own.markdown, ctx.icon, own.state.project.id);
      taskEditor = {...description, flush() { description.flush(); notesEditor?.flush(); }, reload() { description.reload(); notesEditor?.reload(); }};
      attachments = taskAttachments(own, form, taskEditor);
      taskModal = taskModalControls(own, form, async (version) => {
        if (
          !(await confirmAction({ title: "Restore this version?", message: "Pencils first saves your current edits in history.", confirmLabel: "Restore" }))
        )
          return;
        if (autosave && !(await autosave.flush())) return;
        await api("/history", {
          method: "POST",
          body: { file: t.file, version, revision: form.dataset.revision },
        });
        clearDraft();
        await refresh(false);
        if (!task(t.id)) return closeDialog(true); // the project can leave the restored version out, for example a done one
        taskDialog(t.id, {}, true);
        await taskModal.history();
      });
    }
    if (kind === "task" && form?.dataset.draftNode) {
      autosave = draftAutosave(ctx, form, taskEditor, {
        readExtra: () => taskData(form),
        onSaved: ({ disposed }) => {
          endDraft();
          if (!disposed) state.dirty = false;
        },
        refreshNode: (id) => canvas.nodeSaved(id),
      });
    }
    if (kind === "task" && form?.dataset.id) {
      const id = form.dataset.id,
        url = route("tasks", id),
        projectId = state.project.id;
      const editor = taskEditor;
      const read = () => {
        const data = new FormData(form);
        const result = { ...taskData(form) };
        delete result.comments;
        for (const key of [
          "title",
          "body",
          "type",
          "status",
          "priority",
          "assignee",
          "parent",
          "due",
        ])
          result[key] =
            data.get(key) || (["parent", "due"].includes(key) ? null : "");
        result.title = result.title.trim();
        return result;
      };
      autosave = taskAutosave(form, {
        read,
        flushEditor: () => editor.flush(),
        task: () => task(id),
        sync,
        url,
        onSaved: ({ disposed }) => {
          endDraft();
          if (state.project?.id !== projectId || !task(id)) return;
          if (["board", "drawing"].includes(state.view)) canvas.taskSaved(id);
          else if (state.view !== "settings") renderView(true);
          if (disposed) return;
          formBases.set(form, structuredClone(task(id)));
          state.dirty = false;
          taskModal?.refreshStatuses();
          ctx.cardSaved(id);
          canvas.saved();
        },
      });
      const trigger = form.querySelector('[data-feature="task-comments"]');
      taskComments = boardComments(
        own,
        () => state.session?.user?.username || "Workspace",
        (prefix) => `${prefix}-${randomUUID()}`,
        {
          host: form.closest("dialog"),
          mount: form.querySelector(".task-editor-content"),
          onOpen: () =>
            form.closest("dialog").classList.add("with-task-comments"),
          item: () => (state.project?.id === projectId ? task(id) : null),
          title: () => task(id)?.title || "Card",
          change: (mutate) => {
            const base = changeComments(task(id), mutate);
            void sync.enqueue(url, base, { comments: task(id).comments });
          },
          onClose: (focus) => {
            trigger.setAttribute("aria-expanded", "false");
            form.closest("dialog")?.classList.remove("with-task-comments");
          },
          trigger: '[data-feature="task-comments"]',
        },
      );
    }
    if (kind === "task" && form && !form.dataset.draftNode) {
      relationships = taskRelationshipsEditor(own, form, {
        flush: () => (form.dataset.id ? autosave?.flush() || Promise.resolve(false) : Promise.resolve(true)),
        changed: (id) => {
          if (["board", "drawing"].includes(state.view)) canvas.taskSaved(id);
          else if (state.view !== "settings") renderView(true);
        },
      });
      documentsEditor = taskDocumentsEditor({ ...ctx, features: {
        openDocument: (id) => documentFeature.load().then(() => documents.openDocument(id)),
        openBoard: (id) => drawingFeature.load().then(() => drawings.enter(id)),
      } }, form, {
        flush: () => (form.dataset.id ? autosave?.flush() || Promise.resolve(false) : Promise.resolve(true)),
      });
    }
    if (kind === 'task' && form && fieldOn(own.state.config, 'notes')) notesEditor = taskNotes(own, form);
    if (kind === 'task' && form) sectionTabs = taskSectionTabs(form, ctx.storage);
    if (kind === "project" && form) {
      const c =
        form.dataset.edit === "true"
          ? config()
          : {
              statuses: ["backlog", "todo", "in-progress", "review", "done"],
              done: ["done"],
              types: [...DEFAULT_TASK_TYPES],
              fields: [],
            };
      form.dataset.schema = JSON.stringify(c);
      reloadWorkflow = workflowEditor(
        form,
        c,
        form.dataset.edit === "true" ? state.tasks : [],
        ctx,
      );
      if (form.closest(".project-create-dialog")) {
        const reload = reloadWorkflow, reloadSteps = projectCreateSteps(form, ctx);
        reloadWorkflow = () => { reload(); reloadSteps(); };
      }
    }
    if (kind === "project" && form?.dataset.edit === "true")
      $(".dialog-body", form).insertAdjacentHTML(
        "beforeend",
        `<div class="task-actions">${button("project-history", "Version history")}${button("project-archive", state.project.archived ? "Unarchive project" : "Archive project")}${button("project-delete", "Delete project")}</div>`,
      );
    if (!form || !["task", "project", "organisation"].includes(kind)) return;
    formDrafts.set(form, slot);
    const stored = storage.get(slot.key, null);
    slot.offer = withoutDraft(stored, (draft) => shows(draft) || Date.now() - draft.time >= 30 * 86400000);
    // A draft that the form already shows is no offer. It stays while a save is on its way, as the draft of this form:
    // the server can refuse it.
    if (stored && !sync.entries.size) storage.set(slot.key, slot.offer);
    else if (stored && shows(stored)) storage.set(slot.key, { ...stored, form: slot.id, kept: slot.offer });
    if (slot.offer) {
      $(".dialog-body", form)?.insertAdjacentHTML(
        "afterbegin",
        `<div class="draft-notice">A browser draft is available. ${button("form-restore", "Restore draft")}${button("form-discard", "Discard draft")}</div>`,
      );
    }
    function formData() {
      const data = {};
      for (const input of form.elements) {
        if (!input.name) continue;
        data[input.name] =
          input.type === "checkbox"
            ? input.checked
            : input.multiple
              ? [...input.selectedOptions].map((o) => o.value)
              : input.value;
      }
      if (kind === 'task') {
        const values = new FormData(form);
        for (const key of ['documents', 'boards']) data[key] = values.getAll(key);
      }
      return data;
    }
    function shows(draft) {
      return JSON.stringify(draft.data) === JSON.stringify(formData());
    }
    const save = () => storage.set(slot.key, { form: slot.id, time: Date.now(), data: formData(), base: formBases.get(form), kept: withoutDraft(storage.get(slot.key, null), (draft) => draft.form === slot.id) });
    form.addEventListener("input", save);
    form.addEventListener("change", save);
    // A save ends the draft of this form and each draft with the same text, never another one that waits for an answer.
    // The form can be closed by then, and the card can be open again with that text on offer.
    function endDraft() {
      storage.set(slot.key, withoutDraft(storage.get(slot.key, null), (draft) => draft.form === slot.id || shows(draft)));
      const open = openDraft();
      if (open?.key === slot.key && open.offer && shows(open.offer)) answerDraft(open);
    }
  }
  // Without a form: the one that is open. A form that is saved can be closed already.
  function clearDraft(form) {
    (form ? formDrafts.get(form) : openDraft())?.end();
  }
  // A sign-out lasts without a connection too: the mark stays until the server has ended the session,
  // and until then every start, and every other tab of this browser, shows the sign-in page.
  const SIGNED_OUT = "pencils:signed-out";
  // One request at a time: the answer of a second one could come after a new sign-in and clear its cookie.
  let endingNow = null;
  function endSession() {
    return (endingNow ||= api("/session", { method: "DELETE", body: {} }).then(() => localStorage.removeItem(SIGNED_OUT)).finally(() => { endingNow = null; }));
  }
  // One timer: a call while it runs does not start it again (a copy calls every 5 seconds).
  let ending = null;
  function endSessionLater() {
    ending ||= setTimeout(() => { ending = null; if (localStorage.getItem(SIGNED_OUT)) endSession().catch(endSessionLater); }, 10_000);
  }
  window.addEventListener("online", () => { if (localStorage.getItem(SIGNED_OUT)) endSession().catch(endSessionLater); });
  // The mark can be gone again when this tab hears of it, so the tab asks the server.
  window.addEventListener("storage", (event) => { if (event.key === SIGNED_OUT && event.newValue) sessionEnded(true).catch(() => {}); });
  // What the way to the sign-in page waits for. The save queue keeps its edits in this browser, but
  // text that nothing keeps yet stays in its field.
  // An edit that the browser's storage could not keep is in this tab alone, too.
  const signInHeld = () => state.dirty || refreshBlocked({ leaving: true, queue: false }) || hasTypedText() || (sync.storageError && sync.entries.size);
  // A page that waits says so, one time and in the header's warning: it must not stay on old data
  // without a word. The message stays until the person dismisses it, because an open card can cover
  // the header (a phone, a card's own window).
  let endedNote = null;
  function waitsForSignIn(waits) {
    if (!!state.sessionOver === waits) return;
    state.sessionOver = waits;
    ctx.updateSaveState();
    endedNote?.();
    endedNote = waits ? toast("Your session ended. Finish or close what is open here. Then sign in.", true, true) : null;
  }
  // This page's session may have ended without it: a sign-out in another tab (the mark), or a server
  // that refuses for a missing session, as after a restart (`refused`, or an edit that waits for a
  // sign-in). If so, the sign-in page comes when that loses nothing. The 30-second check in app.js
  // asks again.
  async function sessionEnded(refused = false) {
    // The start got no answer about the session: when the server answers, the page starts again.
    if (!state.session) {
      await api("/session", { live: true });
      return location.reload();
    }
    if (!state.session.user) return;
    if (!localStorage.getItem(SIGNED_OUT)) {
      const waits = [...sync.entries.values()].some((entry) => entry.signIn);
      // The server refuses the live events of a session that it does not know, and the browser then
      // closes them for good (2 is EventSource.CLOSED).
      const closed = events?.readyState === 2;
      // A page that said that its session ended asks until that is settled.
      if (!refused && !waits && !closed && !state.sessionOver) return;
      const now = await api("/session", { live: true });
      if (now.user?.username === state.session.user.username) {
        // The same person is signed in (again, perhaps in another tab). First the page stops its
        // wait, because a page that waits sends nothing (`request` in app.js). Then the edits that
        // waited go, and the live events come back (if a new connection did not come meanwhile).
        waitsForSignIn(false);
        if (waits) sync.signedIn();
        if (events?.readyState === 2) { events = null; connectEvents(); }
        return;
      }
      // Another person, or nobody: a new start, which sends none of this person's edits.
    }
    // The server has not heard of the sign-out, and still takes the cookie. The tab that signed out
    // can be gone, so this tab tells the server too, if the mark is still there in 10 seconds.
    else endSessionLater();
    if (signInHeld()) waitsForSignIn(true);
    else signInPage();
  }
  // The sign-in page comes by a new start of the page: that alone removes what the page holds in
  // memory. The queue's edits wait in this browser's storage, so the browser does not ask about them
  // (beforeunload in app.js), and a stored draft stays. Until that start the page asks and draws
  // nothing (`signedOut` in app.js), also when the person chooses to stay for unsaved text.
  function signInPage(answer = { required: true, user: null }) {
    state.session = answer;
    connectEvents();
    location.reload();
  }
  async function session() {
    // A sign-out that the server has not heard of ends first. Without the server, nobody is signed in here.
    const out = localStorage.getItem(SIGNED_OUT) && await endSession().then(() => null, () => ({ required: true, user: null }));
    state.session = out || await api("/session");
    if (state.session.required && !state.session.user) {
      if (localStorage.getItem(SIGNED_OUT)) endSessionLater();
      connectEvents();
      forgetOfflineCopies();
      offlineCopy.clear();
      $("#app").innerHTML =
        `<main class="login"><img src="/icon.svg" alt="Pencils"><h1>Welcome to Pencils</h1><form id="login-form">${field("username", "Username", "", "text", 'autocomplete="username" required')}${field("password", "Password", "", "password", 'autocomplete="current-password" required')}<p id="login-error" role="alert"></p><button type="submit" class="button primary">Sign in</button></form><p>Ask your workspace administrator for access.</p></main>`;
      return false;
    }
    sync.load(state.session.user?.username || "shared");
    ctx.bookmarks.load();
    bottomBar.load();
    searchItems.load();
    hotkeys.load().catch(error => toast(error.message, true));
    return true;
  }
  function start(fn) {
    boot = fn;
    for (const event of ["pointerdown", "keydown"])
      document.addEventListener(event, () => refreshInteraction++, true);
    // A component that already used the key (the document editor's Ctrl/⌘ K link) keeps it.
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !e.defaultPrevented) {
        e.preventDefault();
        searchDialog();
      }
    });
    connectEvents();
  }
  let eventProject = null;
  function connectEvents(){
    // Nobody is signed in: no live events. A connection may have opened with a cookie that the server
    // still accepted, and its messages would make the page ask for data.
    if (ctx.signedOut()) { events?.close(); events = eventProject = null; return; }
    const project=state.project?.id || "";
    // A hidden tab or window holds no connection (F0.23-71): see the listener below.
    if (document.hidden) { eventProject = project; return; }
    if(events && eventProject===project)return;eventProject=project;events?.close();
    events = new EventSource(`/api/events${project?`?project=${project}`:""}`);
    events.onmessage = (e) => {
      const version = JSON.parse(e.data).version;
      if (version !== lastVersion) {
        lastVersion = version;
        if (version !== state.snapshotVersion) scheduleRefresh();
      }
    };
    events.onerror = () => {};
  }
  // Each open tab held a live-event connection, and a browser gives one host six connections on
  // HTTP/1.1: with six tabs open, a seventh could not load and no tab could save. A hidden tab
  // draws nothing, so it closes its connection; shown again, it connects, and the server's first
  // message says if something changed meanwhile.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { events?.close(); events = null; }
    else if (eventProject !== null) connectEvents();
  });
  // What a background redraw waits for, the event stream's and the 30-second check's alike
  // (F0.22-42): a redraw would drop an edit, a press, a drag or an open menu. Add new ones here.
  // A reload for a new release waits for the same things (`leaving`), except a hidden tab and a
  // focused field, which it wants and checks by their text; a clean card window reopens its card.
  // `queue` says if the save queue holds it back: all of its edits, unless the caller knows better.
  // A save that waits for the person (a review or a refusal) can wait for days. It holds back only a reload: the page shows
  // its edits over the new data (catchUp in sync.js). In Obsidian on a phone, one such save stopped the whole Calendar.
  const sending = () => [...sync.entries.values()].some((entry) => !entry.blocked && !entry.conflict);
  function refreshBlocked({ leaving = false, cardWindow = false, queue = state.boardSaves || (leaving ? sync.entries.size : sending()) } = {}) {
    return (
      queue ||
      state.loading ||
      state.settingsDirty ||
      state.settingsSaving ||
      (!cardWindow && (state.dialog || state.boardTaskEditor)) ||
      state.canvasEditing ||
      canvas.busy() ||
      state.headerMenu ||
      state.selectionToolbarOpen ||
      state.kanbanDragging ||
      state.timelineSelecting ||
      state.taskReordering ||
      state.toolDragging ||
      state.cameraAnimating ||
      ctx.boardDragging() ||
      // A page that waits for the sign-in page loads nothing more (a sign-out that the server has
      // not heard of leaves the cookie good).
      (!leaving && (state.sessionOver || document.hidden || document.activeElement?.matches(
        "input,textarea,select,[contenteditable=true]",
      ))) ||
      // Open popovers (a sketch pad) and inline editors hold work of their own.
      (leaving && (hasUnsentWork() || document.querySelector(`${contextualPopoverSelector},[data-calendar-create]`))) ||
      document.querySelector(
        "#shared-select-menu,#attachment-preview,button:active,summary:active,.board-node:active,[data-edge]:active",
      ) ||
      (["board", "drawing"].includes(state.view) && !["cursor", "hand"].includes(state.tool))
    );
  }
  // A burst of events waits for the first one's deadline, not the last's, so a steady stream of
  // changes still shows; `again` re-arms while something holds redraws back.
  function scheduleRefresh(wait = 100, again = false) {
    if (refreshTimer && !again) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      refreshTimer = null;
      // A save response may already have applied the event's version while
      // this timer waited. Do not replace focused controls with identical DOM.
      if (lastVersion === state.snapshotVersion || offlineCopy.active) return;
      // While something holds redraws back, look again less often.
      if (refreshing || refreshBlocked()) {
        scheduleRefresh(700, true);
        return;
      }
      refreshing = true;
      const interaction = refreshInteraction;
      try {
        await refresh(true, () => {
          if (refreshBlocked() || interaction !== refreshInteraction) {
            scheduleRefresh(700, true);
            return false;
          }
          return true;
        }, { quiet: true });
      } catch {
      } finally {
        refreshing = false;
      }
      // A short wait gathers a burst of changes into one redraw (F0.22-41; it was 700 ms).
    }, wait);
  }
  // Replaces a page that shows copies with the server's data: every list and the page, or it stays a
  // read-only copy and tries again. Nothing else ends that state.
  let leaving = false, leaveTimer = null;
  function leaveCopy(wait = 5000) {
    if (leaveTimer && wait) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(async () => {
      leaveTimer = null;
      try {
        // A hidden tab asks nothing: it tries when it is shown again.
        if (!leaving && !refreshing && offlineCopy.active && !document.hidden && !ctx.signedOut()) await replaceCopy();
      } catch { /* The server is still away: the next try follows. */ }
      if (offlineCopy.active) {
        // Held back: the page says if the server answers (copyBanner in save-state.js).
        ctx.updateSaveState();
        leaveCopy();
      }
    }, wait);
  }
  // The edits that hold a copy back: those that go by themselves when the server answers, and a board
  // conflict, which keeps the boards as they are (refresh in app.js). An edit that the server refused
  // waits for the person, on a live page as after a reload.
  const copyHeld = () => refreshBlocked({ queue: state.boardConflict || sending() });
  // What is open on the page itself and holds a copy back: the page names it (copyBanner in save-state.js).
  const copyHeldHere = () => !!(refreshBlocked({ queue: false }) || signInHeld());
  async function replaceCopy() {
    leaving = true;
    const live = { live: true }, answers = offlineCopy.answers;
    try {
      // A sign-out that the server has not heard of: its answer would still name this person.
      if (localStorage.getItem(SIGNED_OUT)) return await sessionEnded();
      // The session first: without one, no edit goes and nothing else answers.
      const now = await api("/session", live);
      if (now.user?.username !== state.session?.user?.username) {
        // A new start waits for text that nothing keeps yet. The save queue keeps its edits in this
        // browser and sends them after the sign-in.
        if (signInHeld()) return waitsForSignIn(true);
        // The session ended (a restart of the server ends them all), or another person signed in
        // here: the new start shows the sign-in page or that person's page.
        return signInPage();
      }
      // The server's answer about this person is newer than the copy's.
      state.session = now;
      waitsForSignIn(false);
      if (copyHeld()) return;
      const lists = await Promise.all([ctx.bookmarks.load(live), bottomBar.load(live), searchItems.load(live), hotkeys.load(live), home.reload(live)]);
      if (!lists.every(Boolean) || !(await refresh(false, () => !copyHeld()))) return;
      // A copy that came meanwhile is on the page too.
      if (answers !== offlineCopy.answers) return;
      offlineCopy.leave();
      plan.forgetOverview();
      renderApp();
      ctx.updateSaveState();
      scheduleRefresh();
    } catch (error) {
      if (error.status !== 404 || !state.project) throw error;
      // The open project was deleted meanwhile: the next try replaces the rest.
      clearProject();
      renderApp();
      toast("This project is no longer available.", true);
    } finally {
      leaving = false;
    }
  }
  window.addEventListener("online", () => { if (offlineCopy.active) leaveCopy(0); });
  let searchViewport;
  // Search is for typing, so its field takes focus at once, on touch screens too: opened within the
  // tap, so phones show the keyboard. Phones get a compact sheet with the field at the bottom.
  function searchDialog() {
    showDialog(
      `<dialog class="dialog wide-dialog search-dialog" aria-label="Search and commands"><div class="dialog-body"><div class="search-dialog-field"><label class="field"><span>Search</span><input id="global-search-input" type="search" placeholder="Search or type a command…" autofocus></label><button type="button" class="icon-button search-dialog-clear" aria-label="Close search" title="Close search">${icon("close")}</button></div><div class="search-dialog-results"><div id="bookmark-results"></div><div id="command-results"></div><div id="global-search-results"></div></div></div><div class="dialog-foot"><button class="button" data-action="dialog-close">Close</button></div></dialog>`,
      "search",
    );
    const dialog = $("dialog.search-dialog");
    if (!dialog) return; // the open card kept its dialog (for example, a cleared title)
    const input = $("#global-search-input"), clear = dialog.querySelector(".search-dialog-clear");
    // A drag on the sheet scrolls its results or nothing, never the page behind (iOS pans it with the keyboard open).
    containPanelScroll(dialog, () => dialog.querySelector(".search-dialog-results"));
    // Without preventScroll iOS pans the page to the field while the sheet moves above the keyboard.
    input.focus({ preventScroll: true });
    // The ✕ clears the text, or closes the sheet when there is none.
    const name = () => {
      const label = input.value ? "Clear search" : "Close search";
      clear.setAttribute("aria-label", label);
      clear.title = label;
    };
    input.addEventListener("input", name);
    clear.addEventListener("click", () => {
      if (!input.value) return closeDialog();
      input.value = "";
      name();
      input.focus();
      clearTimeout(searchTimer);
      searchResults("");
    });
    // A press that starts and ends outside closes it; a drag out of the field (selecting text) doesn't.
    const outside = (event) => {
      const r = dialog.getBoundingClientRect();
      return event.target === dialog && (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom);
    };
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (event) => { pressedOutside = outside(event); });
    dialog.addEventListener("click", (event) => { if (pressedOutside && outside(event)) closeDialog(); });
    // iOS keeps the layout viewport tall under the keyboard: keep the sheet in the visible part.
    // The listeners end with the next search or once the sheet is gone.
    const viewport = window.visualViewport;
    searchViewport?.abort();
    searchViewport = new AbortController();
    const fit = () => {
      if (!dialog.isConnected) return searchViewport.abort();
      dialog.style.setProperty("--search-bottom", `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`);
      dialog.style.setProperty("--search-height", `${viewport.height}px`);
      dialog.style.setProperty("--search-top", `${viewport.offsetTop}px`);
    };
    if (viewport) {
      fit();
      viewport.addEventListener("resize", fit, { signal: searchViewport.signal });
      viewport.addEventListener("scroll", fit, { signal: searchViewport.signal });
    }
    bookmarked = ctx.bookmarks.list().catch(() => []);
    searchItems.load(); // fresh, in case another device changed the order
    clearTimeout(searchTimer); // a search typed in the last dialog doesn't fill this one
    searchResults("");
  }
  // The commands that work here, or all of them (for choosing the bottom bar's buttons).
  function commands(all = false) {
    return [
      { id: "today", title: "Today's note", run: () => document.querySelector('.sidebar [data-action="today"]')?.click() },
      ...(all || (state.project && !state.project.personal)
        ? [
            ...(cardsOn(state.project && state.config) ? [{ id: "new-task", title: "New card", run: () => taskDialog(null) }] : []),
            ...[["workflow", "Statuses"], ["import", "Import notes"], ["templates", "Card templates"], ["quick-capture", "Quick capture"]].map(([id, title]) => ({ id, title, run: () => click(id) })),
            ...[
              "overview",
              "list",
              "tree",
              "table",
              "kanban",
              "board",
              "calendar",
              "timeline",
              "capacity",
            ].filter((view) => viewOn(state.project && state.config, view)).map((view) => ({
              id: `view-${view}`,
              title: `Open ${viewLabel(view)} view`,
              run: () => ctx.openView(view),
            })),
            {
              id: "project-settings",
              title: "Project settings",
              run: () => settings.open("general"),
            },
          ]
        : []),
      {
        id: "recovery",
        title: "Recovery and backups",
        run: () => click("recovery", {}),
      },
      {
        id: "personal",
        title: "Your settings",
        run: () => settings.open("personal"),
      },
    ];
  }
  let searchSequence=0, bookmarked=Promise.resolve([]);
  const searchKinds = { card: ["Card", "task"], doc: ["Document", "file"], board: ["Board", "board"] };
  // Excerpts arrive with \u0002 and \u0003 around each match; everything else is escaped.
  const excerptHTML = (text) => esc(text).replace(/\u0002/g, "<mark>").replace(/\u0003/g, "</mark>");
  const where = (r) => [state.organisations.find((o) => o.id === r.organisation)?.title, r.project_title].filter(Boolean).map(esc).join(" / ");
  const resultTitle = (r) => r.kind === "view" ? viewLabel(r.id) : r.title;
  function resultHTML(r, words) {
    const schema = state.projects.find((p) => p.id === r.project)?.schema || {};
    const [kind, glyph] = searchKinds[r.kind] || ["View", r.id];
    return `<button class="search-result" data-feature="search-open" data-kind="${r.kind}" data-id="${esc(r.id)}" data-project="${esc(r.project)}" data-key="${esc(r.key || "")}" data-title="${esc(resultTitle(r))}">${icon(glyph)}<strong>${r.key ? `<small>${esc(r.key)}</small> ` : ""}${markWords(esc, resultTitle(r), words)}</strong><span>${kind} · ${where(r)}${r.status && fieldOn(schema, "status") ? ` · ${esc(statusLabel(schema, r.status))}` : ""}${r.archived ? " · Archived" : ""}</span>${r.excerpt ? `<span class="search-excerpt">${excerptHTML(r.excerpt)}</span>` : ""}</button>`;
  }
  async function searchResults(query) {
    if (!$("#command-results")) return; // closed while the search waited
    const sequence=++searchSequence;
    await searchItems.loaded();
    if (sequence !== searchSequence || !$("#command-results")) return;
    const words = query.toLowerCase().trim().split(/\s+/);
    const found = (text) => words.every((word) => text.toLowerCase().includes(word));
    // Bookmarks and Commands in the person's own order, without the ones they removed (search-items.js).
    const matches = searchItems.shown("commands", commands()).filter((command) => found(command.title));
    const settingsFound = settings.searchHTML(query);
    $("#command-results").innerHTML =
      `${matches.length || !settingsFound ? '<p class="field-hint">Commands</p>' : ""}${matches.length ? searchItems.list("commands", matches.map((command) => searchItems.row(`<button class="search-result command-result" data-feature="command-run" data-command="${esc(command.id)}">${esc(command.title)}</button>`, command, command.title)).join("")) : settingsFound ? "" : "<p>No commands match.</p>"}${settingsFound}`;
    // Bookmarks first, in their own list as soon as they arrive: all of them before typing, the
    // ones matching the query's plain words as you type (quotes dropped; -word, #tag and in: are
    // left to the server).
    const plain = query.toLowerCase().replace(/"/g, " ").split(/\s+/).filter((word) => word && !/^(-|#|in:)/.test(word));
    void bookmarked.then((all) => {
      if (sequence !== searchSequence || !$("#bookmark-results")) return;
      const marks = searchItems.shown("bookmarks", all).filter((b) => plain.every((word) => `${b.key || ""} ${resultTitle(b)} ${b.project_title}`.toLowerCase().includes(word)));
      $("#bookmark-results").innerHTML = marks.length ? `<p class="field-hint">Bookmarks</p>${searchItems.list("bookmarks", marks.map((b) => searchItems.row(resultHTML(b, plain), b, resultTitle(b))).join(""))}` : "";
    });
    if (!query.trim()) { $("#global-search-results").innerHTML = ""; return; }
    // One ranked list from the server: cards, documents and boards in every project you can open.
    let data;try{data=await api(`/search?q=${encodeURIComponent(query)}`);}catch(error){if(sequence===searchSequence && $("#global-search-results"))$("#global-search-results").textContent=error.message;return;}
    if(sequence!==searchSequence || !$("#global-search-results"))return;
    $("#global-search-results").innerHTML = `<p class="field-hint">Cards, documents and boards</p>${
      data.results.map((r) => resultHTML(r, plain)).join("") || (data.suggestion ? `<p class="search-suggestion">No results. Did you mean <button type="button" class="text-link" data-feature="search-suggestion" data-query="${esc(data.suggestion)}">${esc(data.suggestion)}</button>?</p>` : "<p>No results.</p>")
    }<p class="field-hint">Enter opens · Alt+Enter links it in the open document · "phrase", -word, #tag, in:cards, in:docs, in:boards</p>`;
  }
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented || // a row moved with Alt+Up/Down (search-items.js)
      state.dialog !== "search" ||
      !["ArrowDown", "ArrowUp", "Enter"].includes(event.key)
    )
      return;
    const results = [
      ...document.querySelectorAll(
        "#bookmark-results .search-result, #command-results .search-result, #global-search-results button",
      ),
    ];
    if (!results.length) return;
    // From a Bookmark's or Command's own tools, its result (search-items.js).
    const index = results.indexOf(document.activeElement?.closest?.(".search-item")?.querySelector(".search-result") || document.activeElement);
    // Alt+Enter: a [[link]] to the focused (or first) result at the open document's caret.
    if (event.key === "Enter" && event.altKey) {
      const chosen = document.activeElement?.closest?.('[data-feature="search-open"]') || $('#global-search-results [data-feature="search-open"]');
      if (!chosen) return;
      event.preventDefault();
      const { kind, id, project, key, title } = chosen.dataset;
      // Documents resolve links to cards and documents of their own project only.
      if (kind === "board" || kind === "view" || project !== state.project?.id) { toast("Alt+Enter links cards and documents of this project.", true); return; }
      const link = kind === "card" ? `[[${key || id}]]` : `[[${documentReference((state.documents || []).find((one) => one.id === id) || { id })}|${title.replace(/[[\]|]/g, "")}]]`;
      closeDialog();
      if (!documents.insertText(link)) toast("Open a document to insert a link.", true);
    } else if (event.key === "Enter" && event.target.id === "global-search-input") {
      event.preventDefault();
      // An empty field has no first result to open: Enter there once ran the first command.
      if (event.target.value.trim()) results[0].click();
    } else if (event.key !== "Enter") {
      event.preventDefault();
      // From the field, ArrowDown goes to the first result and ArrowUp to the last.
      const step = event.key === "ArrowDown" ? 1 : -1;
      results[index < 0 ? (step > 0 ? 0 : results.length - 1) : (index + step + results.length) % results.length].focus();
    }
  });
  function templates() {
    showDialog(
      `<dialog class="dialog">${dialogHead("Card templates")}<div class="dialog-body"><p>Save a card as a template from its editor. Templates belong to this project.</p>${(state.project.templates || []).map((t, i) => `<div class="recovery-item"><strong>${esc(t.name)}</strong>${button("template-use", "Use template", `data-index="${i}"`)}${button("template-delete", "Delete", `data-index="${i}"`)}</div>`).join("") || "<p>No templates yet.</p>"}</div><div class="dialog-foot"><button class="button" data-action="dialog-close">Close</button></div></dialog>`,
      "templates",
    );
  }
  async function accounts() {
    const data = await api("/accounts");
    showDialog(
      `<dialog class="dialog wide-dialog"><form id="account-form">${dialogHead("Accounts & organisation access")}<div class="dialog-body"><p>Admins can manage every organisation and restore the vault. Editors can change their assigned organisations. Viewers can only read.</p><div>${data.accounts.map((u) => `<button type="button" class="button small" data-feature="account-edit" data-account="${esc(u.username)}">${esc(u.username)}${u.admin ? " · Admin" : ""}</button>`).join("")}</div>${field("username", "Username", "", "text", 'required autocomplete="off"')}${field("password", "New password (12+ characters); blank keeps the current one", "", "password", 'autocomplete="new-password"')}<label><input name="admin" type="checkbox"> Administrator</label><h3>Organisation membership</h3>${state.organisations.map((o) => `<label class="field">${esc(o.title)}<select name="org:${o.id}">${options(["", "viewer", "editor"], "", { "": "No access" })}</select></label>`).join("")}<div class="form-error" role="alert"></div></div><div class="dialog-foot"><button type="submit" class="button primary">Save account</button></div></form></dialog>`,
      "accounts",
    );
    state.accounts = data.accounts;
  }
  async function click(action, el) {
    // Before any wait, so the field's focus stays within the tap that opened it.
    if (action === "global-search") return searchDialog();
    if (
      (await recovery.click(action, el)) ||
      (await sheet.click(action, el)) ||
      (await canvas.click(action, el)) ||
      plan.click(action, el)
    )
      return;
    if (action === "group-direction") {
      const field = state.groupBy || "status", preference = groupPreference(storage, state.project.id, field);
      saveGroupPreference(storage, state.project.id, field, { ...preference, dir: -preference.dir });
      renderView(true);
      $('[data-feature="group-direction"]')?.focus({ preventScroll: true });
      return;
    }
    if (action === "dashboard") {
      clearProject();
      renderApp();
    }
    if (action === "schedule-preview") {
      if (autosave && !(await autosave.flush())) return;
      showSchedulePreview(ctx);
    }
    if (action === "command-run") {
      const command = commands().find(
        (command) => command.id === el.dataset.command,
      );
      closeDialog();
      if (!state.dialog) await command?.run();
    }
    if (action === "setting-open") {
      closeDialog();
      if (!state.dialog) settings.open(el.dataset.section, "", { setting: el.dataset.setting });
    }
    if (action === "search-open") {
      closeDialog();
      if (state.dialog) return;
      const { kind, id, project } = el.dataset;
      if (state.project?.id !== project && !(await openProject(project))) return;
      if (kind === "card") taskDialog(id);
      else if (kind === "view") ctx.openView(id);
      else if (kind === "board") await drawings.enter(id);
      else {
        await documentFeature.load();
        await documents.openDocument(id);
      }
    }
    if (action === "search-suggestion") {
      const input = $("#global-search-input");
      input.value = el.dataset.query;
      input.focus();
      await searchResults(input.value);
    }
    if (action === "global-open" || action === "note-open") {
      closeDialog();
      if (state.dialog) return;
      // A card of a data source opens in this project.
      if (state.project?.id !== el.dataset.project && (el.dataset.kind === "document" || !task(el.dataset.id)))
        await openProject(el.dataset.project);
      if (el.dataset.kind === "document") {
        await documentFeature.load();
        await documents.openDocument(el.dataset.id);
      } else taskDialog(el.dataset.id);
    }
    if (action === "quick-capture")
      showDialog(`<dialog class="dialog">${dialogHead("Quick capture")}<form id="quick-capture" class="dialog-body"><label class="field">Title<input name="title" aria-label="Card title" placeholder="Card title…" required maxlength="300" autofocus></label><button class="button primary" type="submit">Add card</button></form></dialog>`, "quick-capture");
    if (action === "workflow") settings.open("workflow");
    if (action === "page-prev" || action === "page-next") {
      state.page = Math.max(
        0,
        (state.page || 0) + (action === "page-next" ? 1 : -1),
      );
      renderView(true);
    }
    if (action === "form-restore") {
      const form = openForm(), slot = formDrafts.get(form), draft = slot?.offer;
      // The draft of this form now, in the place of what was typed since.
      if (draft) storage.set(slot.key, { ...draft, form: slot.id, kept: withoutDraft(storage.get(slot.key, null), (other) => other.form === slot.id || sameDraft(other, draft)) });
      // The draft can be for another project that this one shows: the form needs the statuses and the people of that one.
      const project = draft?.data.project, choice = form.elements.project;
      if (project && choice && choice.value !== project && [...choice.options].some((option) => option.value === project)) {
        taskDialog(null, { project }, true);
        return $('[data-feature="form-restore"]')?.click();
      }
      if (draft) {
        answerDraft(slot);
        for (const input of form.elements) {
          if (!(input.name in draft.data)) continue;
          if (form.id === 'task-form' && ['documents', 'boards'].includes(input.name)) continue;
          if (input.type === "checkbox")
            input.checked = draft.data[input.name] === true;
          else if (input.multiple) {
            for (const o of input.options)
              o.selected = draft.data[input.name].includes(o.value);
          // The project of the draft can be out of this one now. The draft then goes to the chosen one, with its statuses.
          } else if (input.tagName !== "SELECT" || [...input.options].some((option) => option.value === draft.data[input.name])) input.value = draft.data[input.name];
        }
        if (form.id === 'task-form') for (const key of ['documents', 'boards']) {
          if (!Object.hasOwn(draft.data, key)) continue;
          for (const input of form.querySelectorAll(`input[name="${key}"]`)) input.remove();
          const values = Array.isArray(draft.data[key]) ? draft.data[key] : [draft.data[key]];
          for (const value of values.filter(value => typeof value === 'string' && value)) {
            const input = document.createElement('input');
            input.type = 'hidden'; input.name = key; input.value = value; form.append(input);
          }
        }
        // A Settings form saves the restored draft at once, against the revision the draft started
        // from, so a change made elsewhere since still conflicts.
        const settings = form.hasAttribute("data-autosave");
        if (draft.base) {
          formBases.set(form, draft.base);
          if ((form.id === "organisation-form" || settings) && draft.base.revision)
            form.dataset.revision = draft.base.revision;
        }
        taskEditor?.reload();
        form.elements.repeat_unit?.dispatchEvent(new Event("input", { bubbles: true }));
        taskModal?.reload();
        relationships?.refresh();
        documentsEditor?.refresh();
        reloadTeams?.();
        reloadWorkflow?.();
        if (settings) state.settingsDirty = true;
        state.dirty = true;
        autosave?.schedule();
        // Settings save as they change, so a restored draft saves now.
        if (settings) form.dispatchEvent(new Event("change", { bubbles: true }));
        toast(
          autosave || settings
            ? "Browser draft restored. Changes save automatically."
            : "Browser draft restored. Save to update the vault.",
        );
      }
    }
    if (action === "form-discard") {
      const slot = formDrafts.get(openForm());
      if (slot?.offer) {
        storage.set(slot.key, withoutDraft(storage.get(slot.key, null), (draft) => sameDraft(draft, slot.offer)));
        answerDraft(slot);
      }
    }
    // A second tap on the open pane returns to the details: wide screens have no Info button.
    // Read before the save below, which may wait, and skip it when only closing the pane.
    if (["task-comments", "task-history", "task-board"].includes(action) && el?.getAttribute("aria-pressed") === "true") action = "task-details";
    if (
      [
        "task-duplicate",
        "task-archive",
        "task-history",
      ].includes(action) &&
      autosave &&
      !(await autosave.flush())
    )
      return;
    // The card's board (F0.21-76): its details as fixed panels over the app; the other sections leave it.
    if (["task-board", "task-details", "task-history", "task-comments"].includes(action)) $(".task-dialog")?.classList.toggle("card-board", action === "task-board");
    if (action === "draft-finalise") {
      if (!autosave || !(await autosave.flush())) return;
      const id = $("#task-form")?.dataset.draftNode;
      if (!id || id === "new") return;
      closeDialog(false, { confirmDirty: false });
      await canvas.finaliseDraft(id);
      return;
    }
    const currentTask = task($("#task-form")?.dataset.id);
    if (["task-details", "task-board"].includes(action) && currentTask) {
      taskComments?.close();
      taskModal?.hideHistory();
      el?.focus({ preventScroll: true });
    }
    if (action === "task-comments" && currentTask) {
      taskModal?.hideHistory();
      taskComments?.open(currentTask);
      $("[data-feature=task-comments]")?.setAttribute("aria-expanded", "true");
    }
    if (action === "task-duplicate" && currentTask) {
      const copy = await api(route("tasks"), { method: "POST", body: cardCopy(currentTask) });
      closeDialog(true);
      await refresh();
      taskDialog(copy.id);
    }
    if (action === "task-history" && currentTask) {
      taskComments?.close();
      await taskModal?.history();
    }
    if (action === "project-history") {
      closeDialog();
      if (!state.dialog) await recovery.history(state.project);
    }
    if (action === "canvas-history") await recovery.history(board());
    if (action === "task-archive" && currentTask) {
      await patchTask(
        currentTask.id,
        { archived: !currentTask.archived },
        false,
      );
      closeDialog(true);
      renderApp();
    }
    // Archive asks first: the project leaves the Projects list. Bringing one back needs no question.
    if (
      action === "project-archive" &&
      (state.project.archived || (await confirmAction({ anchor: el, title: "Archive this project?", message: `${state.project.title} leaves the Projects list. Its cards, documents and boards stay. To open it again, turn on Archived projects in Settings → Bars & lists.`, confirmLabel: "Archive project" })))
    ) {
      const { title, archived } = state.project;
      await saveProject({ archived: !archived });
      closeDialog(true);
      await refresh();
      toast(archived ? `${title} is back in the Projects list.` : `${title} is archived.`);
    }
    if (
      action === "project-delete" &&
      (await confirmAction({ anchor: el, title: "Move this project to Trash?", message: `${state.project.title} and all its cards and boards move to Trash. Restore it from Settings → Backups & accounts.`, confirmLabel: "Move to Trash", danger: true }))
    ) {
      await api(route(), {
        method: "DELETE",
        body: { revision: state.project.revision },
      });
      closeDialog(true);
      clearProject();
      await refresh();
    }
    if (
      action === "canvas-delete" &&
      board() &&
      (await confirmAction({ anchor: el, title: "Delete this board?", message: `${board().title} stays in Settings → Trash for 30 days, then is deleted for good.`, confirmLabel: "Delete board", danger: true }))
    ) {
      await api(route("boards", board().id), {
        method: "DELETE",
        body: { revision: board().revision },
      });
      await refresh();
    }
    if (action === "templates") templates();
    if (action === "template-use") {
      const template = state.project.templates[Number(el.dataset.index)];
      closeDialog(true);
      taskDialog(null, template.task);
      const form = $("#task-form");
      for (const [key, value] of Object.entries(template.task.fields || {})) {
        const input = $(`[name="custom:${key}"]`, form);
        if (input) input.value = String(value);
      }
    }
    if (action === "template-delete") {
      await saveProject({
        templates: state.project.templates.filter(
          (_, i) => i !== Number(el.dataset.index),
        ),
      });
      templates();
    }
    if (action === "import") {
      settings.open("import");
      return;
    }
    if (action === "accounts") await accounts();
    if (action === "account-edit") {
      const account = state.accounts.find(
          (u) => u.username === el.dataset.account,
        ),
        form = $("#account-form");
      form.elements.username.value = account.username;
      form.elements.admin.checked = account.admin;
      for (const o of state.organisations)
        form.elements[`org:${o.id}`].value = account.organisations[o.id] || "";
    }
    if (action === "logout") {
      // First: without a connection the request below fails, and the copies must still go.
      await forgetOfflineCopies();
      // Full storage does not keep the person signed in: the request below still goes.
      try { localStorage.setItem(SIGNED_OUT, "1"); } catch { /* the sign-out then needs the server */ }
      await endSession().catch(() => {});
      // The next person in this tab doesn't see what failed for this one (Settings → Debug).
      clearDebugLog();
      signInPage();
    }
  }
  document.addEventListener("click", (event) => {
    const el = event.target.closest("[data-feature]");
    if (el) click(el.dataset.feature, el).catch((e) => toast(e.message, true));
    const note = event.target.closest('[data-action="note-open"]');
    if (note) click("note-open", note).catch((e) => toast(e.message, true));
  });
  // Searches start once typing pauses; searchSequence drops answers that arrive late.
  let searchTimer;
  document.addEventListener("input", (event) => {
    if (event.target.id !== "global-search-input") return;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchResults(event.target.value), 150);
  });
  document.addEventListener("change", (event) => {
    const el = event.target;
    if (
      [
        "filter-assignee",
        "filter-project",
        "filter-tag",
        "filter-priority",
        "filter-due",
        "filter-blocked",
        "filter-archived",
      ].includes(el.id) || el.hasAttribute('data-filter-custom')
    ) {
      state.extraFilters ||= {};
      if (el.id === 'filter-tag') {
        state.extraFilters.tags = [...el.selectedOptions].map(option=>option.value);
        delete state.extraFilters.tag;
      } else if (el.hasAttribute('data-filter-custom')) {
        (state.extraFilters.fields ||= {})[el.dataset.filterCustom] = el.value;
      } else state.extraFilters[el.id.slice(7)] = el.type === "checkbox" ? el.checked : el.value;
      state.page = 0;
      renderView(true);
    }
    if (el.id === "kanban-group") {
      state.kanbanGroupBy = kanbanGroup(el.value);
      storage.set(`kanban-group:${state.project.id}`, state.kanbanGroupBy);
      renderView(true);
      $("#kanban-group")?.focus({ preventScroll: true });
    }
    if (el.id === "group-by") {
      state.groupBy = el.value;
      storage.set(`group-by:${state.project.id}`, state.groupBy);
      renderView(true);
    }
    if (el.id === "show-archived-projects") {
      state.showArchived = el.checked;
      if (state.dialog === "personal") state.dirty = false;
      renderApp();
    }
  });
  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.hasAttribute("data-settings-form")) return;
    if (
      ![
        "quick-capture",
        "account-form",
        "login-form",
      ].includes(form.id)
    )
      return;
    event.preventDefault();
    const submit = $('[type="submit"]', form);
    if (submit) submit.disabled = true;
    try {
      const data = new FormData(form);
      if (form.id === "login-form") {
        // A sign-out that the server has not heard of yet: the old session ends before the new one starts.
        clearTimeout(ending);
        ending = null;
        if (localStorage.getItem(SIGNED_OUT)) await endSession().catch((error) => { endSessionLater(); throw error; });
        await api("/session", {
          method: "POST",
          body: Object.fromEntries(data),
        });
        location.reload();
      }
      if (form.id === "quick-capture") {
        await api(route("tasks"), {
          method: "POST",
          body: { title: data.get("title") },
        });
        await refresh();
        form.reset();
        $("#quick-capture input")?.focus();
      }
      if (form.id === "account-form") {
        const organisations = {};
        for (const o of state.organisations) {
          const role = data.get(`org:${o.id}`);
          if (role) organisations[o.id] = role;
        }
        await api("/accounts", {
          method: "POST",
          body: {
            username: data.get("username"),
            password: data.get("password"),
            admin: data.has("admin"),
            organisations,
          },
        });
        toast(
          "Account saved. A change of password or access ends its open sessions.",
        );
        closeDialog(true);
      }
    } catch (error) {
      const output = $(".form-error", form) || $("#login-error");
      if (output) {
        output.textContent = error.message;
        output.classList.remove("hidden");
      } else toast(error.message, true);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
  return {
    bottomBar,
    refreshBlocked,
    leaveCopy,
    viewReady: () => state.view === "documents" ? documentFeature.ready()
      : ["board", "drawing"].includes(state.view) ? (state.boardGallery || !state.boards.find(b => b.id === state.selectedBoard)?.summary) && canvasFeature.ready() && drawingFeature.ready() : true,
    prepareView: () => state.view === "documents" ? documentFeature.load()
      : Promise.all([canvasFeature.load(), drawingFeature.load(), state.boardGallery ? null : ctx.ensureBoard()]),
    documentsRender: documents.render,
    documentsReset: documents.reset,
    documentsSyncChanged: documents.syncChanged,
    homeHTML: home.html,
    homeMount: home.mount,
    homeVisit: home.visit,
    homeVisitCurrent: home.visitCurrent,
    settingsRender: settings.render,
    settingsOpen: settings.open,
    settingsBack: settings.back,
    settingsBackTo: settings.backTo,
    settingsCanLeave: settings.canLeave,
    afterRender,
    drawingReady: drawings.ready,
    drawingReset: drawings.reset,
    drawingGallery: drawings.gallery,
    drawingEnter: drawings.enter,
    drawingSettled: drawings.settled,
    drawingRender: drawings.render,
    boardSidebar: drawings.sidebar,
    boardFolder: drawings.folder,
    drawingCheckpoint: drawings.checkpoint,
    viewToolbar,
    adaptToolbar: layout.compactToolbar,
    documentStar: layout.documentStar,
    pagination,
    filter,
    progress,
    dialogOpened,
    taskBusy: () => !!notesEditor?.busy,
    flushTask: () => notesEditor?.busy ? notesEditor.settled().then(() => autosave?.flush() || true) : autosave?.flush() || Promise.resolve(true),
    taskHasChanges: () => autosave?.hasChanges() ?? state.dirty,
    commitRelationships: (id) => relationships?.commit(id) || Promise.resolve(),
    createDocument: async (title, options = {}) => {
      await documentFeature.load();
      return documents.create(title, "", options);
    },
    openDocument: async (id) => {
      await documentFeature.load();
      return documents.openDocument(id);
    },
    today: async () => {
      await documentFeature.load();
      return documents.today();
    },
    documentTemplate: async (anchor) => {
      await documentFeature.load();
      return documents.templatePanel(anchor);
    },
    taskSyncChanged: () => {
      autosave?.syncChanged();
      relationships?.refresh();
      documentsEditor?.refresh();
    },
    dialogClosed: () => {
      relationships?.destroy();
      relationships = null;
      documentsEditor?.destroy();
      documentsEditor = null;
      autosave?.destroy();
      autosave = null;
      taskComments?.destroy();
      taskComments = null;
      taskModal?.destroy();
      taskModal = null;
      attachments?.destroy();
      attachments = null;
      notesEditor?.destroy();
      notesEditor = null;
      sectionTabs?.destroy();
      sectionTabs = null;
      taskEditor?.destroy();
      taskEditor = null;
    },
    clearDraft,
    taskData,
    formBase: (form) => formBases.get(form),
    session,
    sessionEnded,
    copyHeldHere,
    start,
    table: sheet.render,
    tablePreferences: sheet.preferences,
    tablePersist: sheet.persist,
    cellValue: sheet.value,
    cellPatch: sheet.patch,
    overview: () => plan.overview(progress()),
    calendar: plan.calendar,
    timeline: plan.timeline,
    timelineRender: plan.timelineRender,
    capacity: plan.capacity,
    canvasRender: canvas.render,
    canvasEdit: canvas.edit,
    canvasSaved: canvas.saved,
    canvasBeforeRender: canvas.beforeRender,
    canvasSelection: canvas.selection,
    canvasNodes: canvas.visible,
    canvasEdges: canvas.edges,
    canvasCamera: canvas.camera,
    groupedList(tasks, fallback, row) {
      const key = state.groupBy || "status";
      const { order, dir } = groupPreference(storage, state.project.id, key);
      if (key === "status") return fallback(tasks, orderGroups(naturalGroups(key, tasks, state.config), order, dir));
      const value = (t) => key === "none" ? "All cards" : t[key] || "";
      const natural = key === "none" ? [...new Set(tasks.map(value))] : naturalGroups(key, tasks, state.config, projectPeople(state).map(person => person.name));
      const groups = new Map(orderGroups(natural, order, dir).map(name => [name, []]));
      // A card with several tags shows in each tag's group (F0.21-91).
      for (const t of tasks) for (const name of key === "tags" ? tagGroups(t) : [value(t)]) groups.get(name)?.push(t);
      return [...groups]
        .map(([name, items]) => {
          const title = key === "priority" ? priorityLabel(name) : key === "project" ? projectName(state.config, name) : key === "tags" ? name || "No tag" : label(name || 'Unassigned');
          return `<section class="${items.length ? 'list-group' : 'list-group-empty'}" ${items.length ? '' : 'hidden'} ${key === 'none' ? '' : `data-task-drop-field="${esc(key)}" data-task-drop-value="${esc(name)}" ${listGroupState(ctx, key, name)}`}><h2 class="section-title" ${groupHeadingLabel(title, items.length, esc)}>${key === "none" ? "" : groupReorderHandle(name, title, esc) + listGroupToggle(ctx, key, name, title)}${esc(title)}<span class="count">${items.length}</span></h2>${items.map((t) => row(t, null, false, false, name)).join("")}</section>`;
        })
        .join("");
    },
  };
}
