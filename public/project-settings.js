import { randomUUID } from "./uuid.js";
import { focusOnOpen } from "./open-focus.js";
import { workflowEditor } from "./workflow-editor.js";
import { CARD_FIELDS, VIEW_GROUPS, VIEW_NEEDS, NEW_CARD_PARTS, newCardPartOffered, fieldOn, viewOn } from "./card-fields.js";
import { projectPeopleHTML, projectPeopleRows, projectPeople } from "./teams.js";
import { tagsSettingsHTML, tagsSettings, tagRows } from "./project-tags-settings.js";
import { priorityOptions, priorityLabel } from "./task-priority.js";
import { taskFieldColor, priorityColors } from "./task-colors.js";
import { installTypeLooks, typeLookChanges } from "./type-look-settings.js";
import { projectCalendarFeed } from "./project-calendar-feed.js";
import { projectRecords } from "./project-records.js";
import { debugEntries, clearDebugLog } from "./debug-log.js";
import { formatDateTime } from "./format-date.js";
import { settingGroup, settingRow, settingSwitch } from "./setting-rows.js";
import { pagesFor, sectionFor, sectionValue, groupTitle } from "./settings-sections.js";
import { settingEntries, findSettings, markWords, showSetting } from "./settings-find.js";

// Task types are edited as chips over a hidden comma-separated field, so the
// save flow and dirty tracking stay unchanged.
const escapeType = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const closeIcon = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
// `uses` counts the cards of each type: a type in use stays, as the server keeps it too.
export function typeChipsHTML(types, uses = {}) {
  return `<ul class="type-chips" data-type-chips data-uses="${escapeType(JSON.stringify(uses))}" aria-labelledby="type-list-label">${types.map((t) => `<li class="type-chip"><span>${escapeType(t)}</span><button type="button" class="icon-button" data-type-remove="${escapeType(t)}" aria-label="Remove ${escapeType(t)}" ${uses[t] ? `disabled title="${uses[t] === 1 ? "1 card uses" : `${uses[t]} cards use`} this type"` : 'title="Remove"'}>${closeIcon}</button></li>`).join("")}</ul>`;
}
export function typeFieldHTML(types, { esc, icon }, hint = "Types in use cannot be removed.", uses = {}) {
  return `<div class="field type-list-field"><span id="type-list-label">Card types</span><input type="hidden" name="types" value="${esc(types.join(", "))}" required>${typeChipsHTML(types, uses)}<div class="type-add"><input data-type-input data-settings-staging aria-label="New type name" placeholder="New type…" maxlength="30"><button type="button" class="button small" data-type-add>${icon("plus")}Add type</button></div><span class="field-hint">${esc(hint)}</span></div>`;
}
function typeList(field) {
  return field.value.split(",").map((t) => t.trim()).filter(Boolean);
}
function updateTypes(field, types) {
  field.value = types.join(", ");
  const chips = field.closest(".type-list-field").querySelector("[data-type-chips]");
  chips.outerHTML = typeChipsHTML(types, JSON.parse(chips.dataset.uses));
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}
function addType(host) {
  const input = host.querySelector("[data-type-input]"), field = host.querySelector('input[name="types"]'), add = host.querySelector("[data-type-add]");
  const value = input.value.trim().toLowerCase().replace(/\s+/g, "-");
  if (!value) return focusOnOpen(input, add);
  const types = typeList(field);
  if (!types.includes(value)) updateTypes(field, [...types, value]);
  input.value = "";
  focusOnOpen(input, add);
}
if (typeof document !== "undefined") document.addEventListener("click", (event) => {
  const host = event.target.closest(".type-list-field");
  if (!host) return;
  if (event.target.closest("[data-type-add]")) addType(host);
  const remove = event.target.closest("[data-type-remove]");
  if (remove) {
    const field = host.querySelector('input[name="types"]');
    updateTypes(field, typeList(field).filter((t) => t !== remove.dataset.typeRemove));
    focusOnOpen(host.querySelector("[data-type-input]"), host.querySelector("[data-type-add]"));
  }
});
if (typeof document !== "undefined") document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches("[data-type-input]")) {
    event.preventDefault();
    addType(event.target.closest(".type-list-field"));
  }
});

// Settings save as they change (owner request T72). A field's change saves its form, and so do the
// editors that keep their value in a hidden field (statuses, people, teams). One save runs at a time;
// a change made during it is saved after it (state.settingsEdits). A form that isn't valid waits as
// "Not saved", and says why only on the field just changed, so focus never jumps to another field.
// Turned off by the Views form: unticked, unless only because a card field that's off hides it and
// the person left it so (F0.22-68).
function viewTurnedOff(form, config, view) {
  const box = form.querySelector(`[name="project-view"][value="${view}"]`), hidden = !!VIEW_NEEDS[view] && !viewOn({ off: config?.off }, view);
  return !!box && !box.checked && (!hidden || "changed" in box.dataset || !!config?.views_off?.includes(view));
}
export function autosaveSettings(form, busy, state) {
  form.dataset.autosave = "";
  const save = (event, report) => {
    if (busy()) return;
    if (form.checkValidity()) return void form.requestSubmit();
    settingsInvalid(state, form);
    if (report && event.target.willValidate && !event.target.checkValidity()) event.target.reportValidity();
  };
  // A name typed for something not yet added (a new status or card type) isn't a setting.
  form.addEventListener("change", (event) => {
    if (event.target.type !== "hidden" && !event.target.closest("[data-settings-readonly], [data-settings-staging]")) save(event, true);
  });
  // An editor's hidden field saves once the editor has finished: it may update another hidden
  // field right after (card types, then the hierarchy), which this one save then includes.
  let queued = false;
  form.addEventListener("input", (event) => {
    if (event.target.type !== "hidden" || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (form.isConnected) save(event, false);
    });
  });
}
// A saved form's text is no longer typed text: `hasTypedText` (app-version.js) compares a field with
// its default, and the panel stays as it is after a save. A half-made entry is not saved yet.
export function settingsSettled(form) {
  for (const field of form.elements) if ("defaultValue" in field && !field.closest("[data-settings-staging]")) field.defaultValue = field.value;
}
// "Saving…", "Saved" or "Not saved" beside the page title, which stays on the screen (F0.24-14), and
// is kept across the redraw after a save. A save that failed says why, with one button: try again,
// show the field that isn't valid yet, or load what someone else saved since (`repair`).
const repairs = { again: "Try again", field: "Show the field", load: "Load the saved values" };
export function settingsSaveState(state, text, problem = "", repair = "") {
  state.settingsSaveState = text;
  state.settingsSaveProblem = { problem, repair };
  const box = document.querySelector("[data-settings-save]");
  if (box) box.outerHTML = saveStateHTML(state);
}
function saveStateHTML(state) {
  const { problem = "", repair = "" } = state.settingsSaveProblem || {}, text = state.settingsSaveState || "";
  return `<div class="settings-save${text === "Not saved" ? " failed" : ""}" data-settings-save><span role="status"><span class="settings-save-state" data-settings-save-state>${escapeType(text)}</span>${problem ? ` <span data-settings-save-problem>${escapeType(problem)}</span>` : ""}</span>${repair ? `<button type="button" class="button small" data-settings-repair="${repair}">${repairs[repair]}</button>` : ""}</div>`;
}
// Why a save failed: a conflict can't be tried again as it is.
export const settingsSaveFailed = (state, error) => settingsSaveState(state, "Not saved", error.message, error.status === 409 ? "load" : "again");
// The first field that isn't valid yet, by its name on the page.
export function settingsInvalid(state, form) {
  const field = [...form.elements].find((el) => el.willValidate && !el.checkValidity());
  const name = field && (field.labels?.[0]?.textContent.trim() || field.getAttribute("aria-label"));
  settingsSaveState(state, "Not saved", field ? `${name ? `${name}: ` : ""}${field.validationMessage}` : "", field ? "field" : "");
}

export function projectSettings(ctx, { sources, automations, personal, organisationEditor }) {
  const {
    state,
    api,
    esc,
    icon,
    options,
    colorPicker,
    renderApp,
    refresh,
    toast,
  } = ctx;
  const records = projectRecords(ctx);
  const calendarFeed = projectCalendarFeed(ctx);
  let sequence = 0,
    railScroll = 0,
    listScroll = 0,
    pageScroll = 0,
    shown = "",
    panel = null,
    query = "",
    entries = null,
    found = "";
  // "all" is the list of the sections, the first page of Settings on a phone (F0.24-18). A wide
  // window shows the list beside a section, so it has no page for the list alone.
  const phone = matchMedia("(max-width: 780px)");
  const listed = () => phone.matches && state.settingsSection === "all";
  const page = () => sectionFor(state.settingsSection === "all" ? "general" : state.settingsSection, state.project);
  const showing = () => (state.project ? state.view === "settings" : state.directoryPage === "settings");
  const current = (section) => showing() && !listed() && page()[0] === section;
  const href = (section, detail = "") =>
    state.project
      ? `#project/${state.project.id}/settings/${section}${detail ? `/${detail}` : ""}`
      : `#organisation/${state.organisation?.id}/settings/${section}`;
  const link = (section, title, detail = "") =>
    `<a class="button small" href="${href(section, detail)}" data-settings-section="${section}" data-settings-detail="${esc(detail)}">${title}</a>`;
  function clean() {
    state.settingsDirty = false;
    state.dirty = false;
    state.settingsFailed = false;
  }
  // Settings save as they change: leaving saves a field still being typed in. Only an edit that
  // can't be saved, or one in a form with its own Save (sources, automation, import), asks first.
  function canLeave() {
    if (!showing()) return true;
    if (document.activeElement?.closest("#settings-panel [data-autosave]")) document.activeElement.blur();
    // An edit made during a save is saved after it, which needs the page.
    if (state.settingsSaving && state.settingsEdits !== state.settingsSavingEdits) {
      toast("Wait for these settings to finish saving.");
      return false;
    }
    const forms = [...document.querySelectorAll("#settings-panel form")];
    const stuck = state.settingsFailed || forms.some((form) => form.hasAttribute("data-autosave") && !form.checkValidity());
    const unsaved = state.settingsDirty && forms.some((form) => !form.hasAttribute("data-autosave"));
    if ((stuck || unsaved) && !confirm(stuck ? "Discard the change that can't be saved?" : "Discard unsaved changes to this settings page?"))
      return false;
    clean();
    return true;
  }
  const focusTitle = () => (document.querySelector("#settings-page-title") || document.querySelector(".settings-navigation h1"))?.focus({ preventScroll: true });
  // Where the back button of the top bar goes inside Settings on a phone: null leaves Settings.
  function backTo() {
    if (!phone.matches || !showing() || listed()) return null;
    const [section, title] = page();
    return state.settingsDetail ? { section, title: `Back to ${title}` } : { section: "all", title: "All settings" };
  }
  const back = () => {
    const to = backTo();
    return !!to && (open(to.section), true);
  };
  // One Settings page: the project's sections when a project is open, plus You and Organisation.
  // `setting` is the name of a row to show in the section (Find a setting).
  function open(section, detail = "", { force = false, setting = "" } = {}) {
    if (!force && !ctx.canNavigate()) return false;
    query = "";
    entries = null;
    found = setting;
    section ||= phone.matches ? "all" : state.project && !state.project.personal ? (state.view === "settings" ? state.settingsSection : "general") : "personal";
    const id = section === "all" ? section : sectionFor(section, state.project)[0];
    if (!state.project) {
      if (!state.organisation) return false;
      clean();
      state.helpArticle = null;
      state.settingsSaveState = "";
      state.settingsSaveProblem = null;
      state.directoryPage = "settings";
      state.settingsSection = id;
      state.settingsDetail = "";
      renderApp();
      if (!setting) focusTitle();
      return true;
    }
    if (state.view !== "settings") state.settingsReturn = state.helpArticle
      ? ctx.storage.get(`view:${state.project.id}`, "list") : state.view;
    state.helpArticle = null;
    clean();
    state.settingsSaveState = "";
    state.settingsSaveProblem = null;
    state.settingsKeep = false;
    state.view = "settings";
    state.settingsSection = id;
    state.settingsDetail = detail;
    renderApp();
    if (!setting) focusTitle();
    return true;
  }
  function markDirty(event) {
    if (
      !event.target.closest("form") ||
      event.target.closest("[data-settings-readonly], [data-settings-staging]")
    )
      return;
    state.settingsDirty = state.dirty = true;
    // Typing is counted apart from committed edits (a field's change, or an editor's hidden field,
    // which signals with input and then change), which a save under way saves next.
    const hidden = event.target.type === "hidden";
    if (hidden ? event.type === "input" : event.type === "change") state.settingsEdits = (state.settingsEdits || 0) + 1;
    else if (!hidden) state.settingsTyped = (state.settingsTyped || 0) + 1;
  }
  function form(body, id = "project-form") {
    return `<form id="${id}" data-settings-form data-edit="true" data-revision="${esc(state.project.revision)}"><div class="dialog-body"><div class="form-error hidden" role="alert"></div>${body}</div></form>`;
  }
  // The hidden button is what a save presses (app.js).
  function organisation() {
    const o = state.organisation;
    return `<form id="organisation-form" data-id="${esc(o.id)}" data-revision="${esc(o.revision || "")}"><div class="dialog-body">${settingGroup("", settingRow("Organisation name", (at) => `<input ${at} name="title" value="${esc(o.title)}" placeholder="A company, a team, or your own space" maxlength="300" required>`, { wide: true })
      + settingRow("Description", (at) => `<textarea ${at} name="body" rows="3" placeholder="What brings these projects together?">${esc(o.body)}</textarea>`, { wide: true })
      + settingRow("Organisation colour", colorPicker({ label: "Organisation colour", value: o.color })))}</div><button type="submit" hidden></button></form>`;
  }
  function general() {
    const p = state.project;
    return form(
      settingGroup("", settingRow("Project name", (at) => `<input ${at} name="title" value="${esc(p.title || "")}" required maxlength="300">`, { wide: true })
        + settingRow("Project key", (at) => `<input ${at} name="key" value="${esc(p.key || "")}" required pattern="[A-Za-z][A-Za-z0-9]{1,11}" maxlength="12">`, { wide: true, hint: `Card IDs start with it: <strong data-key-example>${esc(p.key)}-1</strong>. Old IDs continue to work.` })
        + settingRow("Description", (at) => `<textarea ${at} name="body" rows="3" placeholder="What is this project for?">${esc(p.body)}</textarea>`, { wide: true })
        + settingRow("Project colour", colorPicker({ label: "Project colour", value: p.color }))
        + settingRow("Organisation", (at) => `<select ${at} name="organisation" required>${state.organisations.map((o) => `<option value="${esc(o.id)}" ${o.id === p.organisation ? "selected" : ""}>${esc(o.title)}</option>`).join("")}</select>`, { hint: "A move takes the project, its cards and its boards. Then choose its people again." })),
    );
  }
  function views() {
    const p = state.project;
    return form(`${settingGroup("", settingRow("Default view", (at) => `<select ${at} name="default_view">${options(["overview", "documents", "list", "tree", "table", "kanban", "board", "calendar", "timeline", "capacity"].filter((view) => viewOn({ off: state.config?.off }, view) || view === p.default_view), p.default_view === "drawing" ? "board" : p.default_view, { board: "Boards" })}</select>`, { hint: "The view that opens first." }))}${projectViews()}`);
  }
  // T39: the views and components this project offers; a component's box turns all its views on or off.
  function projectViews() {
    // Ticked while the view shows: a card field it needs being off hides it too (F0.22-68).
    const on = (view) => viewOn(state.config, view), names = { list: "List", tree: "Tree", table: "Table", kanban: "Kanban", calendar: "Calendar", timeline: "Timeline", capacity: "Capacity" };
    return settingGroup("Views", VIEW_GROUPS.map(([id, name, views]) =>
      settingRow(name, (at) => settingSwitch(`${at} data-view-group="${id}" ${views.some(on) ? "checked" : ""} ${views.length === 1 ? `name="project-view" value="${views[0]}"` : ""}`))
      + (views.length > 1 ? views.map((view) => settingRow(names[view], (at) => settingSwitch(`${at} name="project-view" value="${view}" data-group="${id}" ${on(view) ? "checked" : ""}`), { className: "part" })).join("") : "")).join(""), { note: "Overview is always on. A view that is off leaves the tabs and the New menu. Nothing is deleted." });
  }
  function teams() {
    const people = state.organisation?.people || [], inProject = new Set(projectPeople(state).map((p) => p.id));
    return form(projectPeopleHTML(state, esc)
      + (fieldOn(state.config, "assignee") ? settingGroup("New cards", settingRow("Auto-assign new cards", (at) => `<select ${at} name="default_assignee"><option value="">Nobody</option>${people.map((p) => `<option value="${esc(p.id)}" ${p.id === state.config?.default_assignee ? "selected" : ""} ${inProject.has(p.id) ? "" : "hidden disabled"}>${esc(p.name)}</option>`).join("")}</select>`, { hint: "You can change it on each card." })) : ""));
  }
  function customField(
    f = {
      id: `field_${randomUUID().replaceAll("-", "")}`,
      name: "",
      type: "text",
      options: [],
    },
  ) {
    const used = state.tasks.filter((t) => t.fields?.[f.id] != null).length;
    const count = used ? `${used} card${used === 1 ? " uses" : "s use"} it` : "No card uses it";
    return `<li class="settings-field-row" data-field-id="${esc(f.id)}"><input data-field-name aria-label="Field name" placeholder="Name" value="${esc(f.name)}" required maxlength="100"><select data-field-type aria-label="Field type">${options(["text", "number", "date", "select", "checkbox"], f.type)}</select><button type="button" class="icon-button danger" data-settings-remove-field aria-label="Remove field" ${used ? `disabled title="${count}. Clear its values first."` : 'title="Remove field"'}>${icon("trash")}</button><label data-field-options-label ${f.type !== "select" ? "hidden" : ""}><span>Choices, one on each line</span><textarea data-field-options rows="3">${esc((f.options || []).join("\n"))}</textarea></label><small>${count}</small></li>`;
  }
  function structure(section) {
    if (section === "fields")
      return form(
        builtInFields()
          + settingGroup("Your own fields", `<ul class="settings-fields" data-settings-fields>${state.config.fields.map(customField).join("")}</ul><p class="setting-note" data-fields-empty ${state.config.fields.length ? "hidden" : ""}>No fields yet. Add one when your cards need more than the fields above.</p><button type="button" class="button setting-add" data-settings-add-field>${icon("plus")}Add a field</button>`)
          + settingGroup("Priority colours", priorityOptions.map((priority) => settingRow(esc(priorityLabel(priority)), colorPicker({ label: `${priorityLabel(priority)} priority colour`, value: taskFieldColor(state, "priority", priority), name: `priority-color-${priority}` }))).join("")),
        "workflow-form",
      );
    const types =
      section === "hierarchy"
        ? typeFieldHTML(state.config.types, { esc, icon }, undefined, Object.fromEntries(state.config.types.map((type) => [type, state.tasks.filter((t) => t.type === type).length])))
        : "";
    return form(types, "workflow-form");
  }
  // The built-in fields: on the cards of this project, and in its New card form. Start and due date
  // share the form's Dates.
  function builtInFields() {
    const c = state.config, parts = new Map(NEW_CARD_PARTS);
    const none = '<span aria-label="No choice here">–</span>';
    const card = (key, name) => key ? `<label><input type="checkbox" name="card-field" value="${key}" aria-label="${name} on cards" ${fieldOn(c, key) ? "checked" : ""}></label>` : none;
    const part = (key, name) => key ? `<label><input type="checkbox" name="new-card-part" value="${key}" aria-label="${name} in New card" ${c.create_off?.includes(key) ? "" : "checked"} ${newCardPartOffered(c, key) ? "" : "disabled"}></label>` : none;
    const rows = [
      ...CARD_FIELDS.map(([key, name]) => [name, card(key, name), key === "start" ? `<td rowspan="2">${part("dates", "Dates")}</td>` : key === "due" ? "" : `<td>${part(parts.has(key) && key, name)}</td>`]),
      ...NEW_CARD_PARTS.filter(([key]) => key !== "dates" && !CARD_FIELDS.some(([field]) => field === key)).map(([key, name]) => [name, none, `<td>${part(key, name)}</td>`]),
    ];
    return settingGroup("", `<table class="setting-table" aria-label="Card fields"><thead><tr><th scope="col">Field</th><th scope="col">On cards</th><th scope="col">In New card</th></tr></thead><tbody>${rows.map(([name, onCards, inForm]) => `<tr><th scope="row">${name}</th><td>${onCards}</td>${inForm}</tr>`).join("")}</tbody></table>`,
      { note: "Cards always show their ID and title. A field that is off leaves each view, and its values stay in the files. A part that is off in New card keeps its default." });
  }
  function importPage() {
    return settingGroup("Import notes", `<form id="settings-import" data-settings-form>${settingRow("Markdown notes", (at) => `<input ${at} type="file" name="notes" accept=".md,text/markdown" multiple required>`, { wide: true, hint: "200 files at most in one import." })}<div data-import-preview aria-live="polite"></div><div class="form-error hidden" role="alert"></div><button type="submit" class="button primary" disabled>Import selected notes</button></form>`,
      { note: "Each Markdown file makes one card, one time. Your files do not change. For an Obsidian folder that stays in step, add a data source." });
  }
  function importNotes(f, projectId, valid) {
    f.addEventListener("submit", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (state.settingsSaving) return;
      const submit = f.querySelector('[type="submit"]'), error = f.querySelector(".form-error");
      submit.disabled = state.settingsSaving = true;
      state.settingsSavingEdits = state.settingsEdits;
      error.classList.add("hidden");
      try {
        const files = [...f.elements.notes.files];
        if (!files.length || files.length > 200) throw new Error("Select between 1 and 200 Markdown notes.");
        const notes = await Promise.all(files.map(async (file) => ({ name: file.name, content: await file.text() })));
        const result = await api(`/projects/${projectId}/import`, { method: "POST", body: { notes } });
        clean();
        await refresh(false);
        if (valid()) {
          f.reset();
          f.querySelector("[data-import-preview]").textContent = `Imported ${result.tasks.length} ${result.tasks.length === 1 ? "note as a card" : "notes as cards"}.`;
        }
        toast(`Imported ${result.tasks.length} note${result.tasks.length === 1 ? "" : "s"}.`);
      } catch (e) {
        if (f.isConnected) {
          error.textContent = e.message;
          error.classList.remove("hidden");
        } else toast(e.message, true);
      } finally {
        state.settingsSaving = false;
        submit.disabled = !f.elements.notes.files.length;
      }
    });
  }
  function advanced() {
    const archived = state.project.archived;
    return `<div class="settings-page-body">${settingGroup("", settingRow("Version history", '<button type="button" class="button" data-feature="project-history">Version history</button>', { hint: "Go back to an earlier version of the project's settings." }))}${settingGroup(archived ? "Open or delete" : "Archive or delete",
      settingRow(archived ? "Open this project again" : "Archive this project", `<button type="button" class="button" data-feature="project-archive">${archived ? "Unarchive project" : "Archive project"}</button>`, { hint: archived ? "It comes back to the Projects list." : "It leaves the Projects list. You can open it again at any time." })
      + settingRow("Move this project to Trash", '<button type="button" class="button danger" data-feature="project-delete">Move to Trash</button>', { hint: "Its cards and boards go with it. Restore it from Settings → Backups &amp; accounts." }), { className: "danger" })}</div>`;
  }
  // Settings → Debug (owner request T96): what failed, newest first. This browser's list is for
  // everyone; the server's (failed requests, errors and warnings) is for administrators.
  const failureRow = (title, at, message) => `<li class="settings-action-row"><div><h3>${esc(title)}</h3><p>${esc(formatDateTime(at))}${message ? ` · ${esc(message)}` : ""}</p></div></li>`;
  const browserRow = (e) => failureRow(e.kind === "request" ? `${e.method} ${e.url} · ${e.status || "no answer"}` : e.kind === "console" ? "Console error" : `Error${e.source ? ` in ${e.source}` : ""}`, e.at, e.message);
  async function diagnostics(host, valid) {
    // The server's part is for administrators; others don't ask for it.
    const data = state.session?.user?.admin ? await api("/diagnostics").catch(() => null) : null;
    if (!valid()) return;
    const browser = debugEntries();
    const errors = Object.values(data?.errors || {}).reduce((a, b) => a + b, 0);
    const summary = data
      ? settingGroup("Server", settingRow("Server uptime", `${Math.floor(data.uptime_seconds / 60)} min`) + settingRow("HTTP errors since restart", String(errors)) + settingRow("File recovery conflicts", String(data.journal_conflicts?.length || 0)))
      : "";
    const server = data
      ? `<section class="settings-debug-group"><h3>Server: failed requests</h3>${data.failures.length ? `<ol class="settings-record-list" data-debug-server aria-label="Server's failed requests">${data.failures.map((f) => failureRow(`${f.method} ${f.path} · ${f.status}`, f.at, f.message)).join("")}</ol>` : '<p class="field-hint">No failed requests since the server started.</p>'}</section><section class="settings-debug-group"><h3>Server: errors and warnings</h3>${data.log.length ? `<ol class="settings-record-list" data-debug-log aria-label="Server errors and warnings">${data.log.map((l) => failureRow(l.level === "warn" ? "Warning" : "Error", l.at, l.message)).join("")}</ol>` : '<p class="field-hint">No errors or warnings since the server started.</p>'}</section>${settingGroup("", settingRow("Search index", '<button type="button" class="button" data-settings-rebuild>Rebuild search index</button>', { hint: "Rebuild it if Search does not find a file. Your cards and boards do not change." }))}<p role="status" data-diagnostics-result></p><details><summary>Technical details</summary><pre class="source-description">${esc(JSON.stringify(data, null, 2))}</pre></details>`
      : '<p class="field-hint settings-debug-group">The server’s failed requests and log are for administrators.</p>';
    host.innerHTML = `<div class="settings-page-body"><section class="settings-debug-group"><div class="settings-debug-head"><h3>This browser</h3><button type="button" class="button small" data-debug-copy>${icon("duplicate")}Copy</button><button type="button" class="button small" data-debug-clear aria-label="Clear this browser's list">${icon("trash")}Clear</button></div>${browser.length ? `<ol class="settings-record-list" data-debug-browser aria-label="This browser's failures">${browser.map(browserRow).join("")}</ol>` : ""}<p class="field-hint" data-debug-browser-empty ${browser.length ? "hidden" : ""}>Nothing has failed in this browser this session.</p></section>${summary}${server}</div>`;
    host.querySelector("[data-debug-clear]").onclick = () => {
      clearDebugLog();
      host.querySelector("[data-debug-browser]")?.remove();
      host.querySelector("[data-debug-browser-empty]").hidden = false;
    };
    host.querySelector("[data-debug-copy]").onclick = async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify({ browser: debugEntries(), server: data && { failures: data.failures, log: data.log } }, null, 2));
        toast("Copied.");
      } catch {
        toast("This browser doesn’t allow copying here.", true);
      }
    };
  }
  // The existing source/automation controllers keep their form logic; only their
  // presentation changes from a dialog to the current routed settings page.
  function present(html, kind, section) {
    if (!current(section)) return ctx.showDialog(html, kind);
    if (document.querySelector("#dialogs dialog")) ctx.closeDialog(true);
    // A list of sources is one group of its section; the form of a source has the page.
    const host = document.querySelector("#settings-panel [data-settings-part]") || document.querySelector("#settings-panel");
    if (!host) return;
    const template = document.createElement("template");
    template.innerHTML = html;
    const dialog = template.content.querySelector("dialog");
    const heading = dialog.querySelector(".dialog-head");
    const title = heading?.querySelector("h2")?.textContent;
    heading?.remove();
    host.replaceChildren(...dialog.childNodes);
    if (title && state.settingsDetail)
      document.querySelector("#settings-page-title").textContent = title;
    for (const error of host.querySelectorAll(".form-error")) {
      if (!error.textContent.trim()) error.classList.add("hidden");
      new MutationObserver(() =>
        error.classList.toggle("hidden", !error.textContent.trim()),
      ).observe(error, { childList: true, subtree: true });
    }
    const form = host.querySelector("form");
    if (form) {
      form.dataset.settingsInline = "";
      form
        .querySelector(".dialog-foot")
        ?.insertAdjacentHTML(
          "afterbegin",
          '<button type="button" class="button" data-settings-parent>Cancel</button>',
        );
    }
  }
  // The markup of a section that is ready before its page is open, for the page and for Find a setting.
  const markup = {
    organisation, general, views, teams, advanced,
    tags: () => form(tagsSettingsHTML(ctx)),
    workflow: () => structure("workflow"), hierarchy: () => structure("hierarchy"), fields: () => structure("fields"),
    sources: () => `<div class="settings-page-body">${settingGroup("Data sources", '<div data-settings-part><p class="setting-note" role="status">Loading data sources…</p></div>')}${importPage()}${calendarFeed.html()}</div>`,
  };
  const find = (words) => findSettings((entries ||= settingEntries(pagesFor(state.project), (id) => (markup[id] || personal().sections[id])?.() || "")), words);
  // Where a setting is: its group, its section and its heading there.
  const path = ({ section, name, group }) => {
    const [, title, , scope] = sectionFor(section, state.project);
    return [groupTitle(scope, state)[0], title === name ? "" : title, group].filter(Boolean).join(" → ");
  };
  // The field above the sections: what it finds takes the place of the open section.
  function paintFound() {
    const layout = document.querySelector(".project-settings-layout"), box = layout?.querySelector("[data-settings-results]");
    if (!box) return;
    const words = query.trim(), results = words ? find(words) : [];
    layout.toggleAttribute("data-finding", !!words);
    box.querySelector('[role="status"]').textContent = words ? `${results.length} ${results.length === 1 ? "setting" : "settings"} for “${words}”` : "";
    box.lastElementChild.innerHTML = results.length
      ? `<ul>${results.map((r) => `<li><a href="${href(r.section)}" data-settings-section="${r.section}" data-settings-setting="${esc(r.name)}">${icon(sectionFor(r.section, state.project)[2])}<span><b>${markWords(r.name, words, esc)}</b><small>${esc(path(r))}</small></span>${icon("chevron-right")}</a></li>`).join("")}</ul>`
      : "<p>No setting has this word. Try a shorter word.</p>";
  }
  // The settings among the results of Search (Ctrl K).
  function searchHTML(words) {
    if (words.trim().length < 2) return "";
    // The project, its organisation or a setting can have changed since the last word.
    entries = null;
    const results = find(words).slice(0, 5);
    entries = null;
    return results.length ? `<p class="field-hint">Settings</p>${results.map((r) => `<button class="search-result" data-feature="setting-open" data-section="${r.section}" data-setting="${esc(r.name)}"><strong>${icon("settings")}${esc(r.name)}</strong><span>${esc(path(r))}</span></button>`).join("")}` : "";
  }
  const groupHTML = (group) => groupTitle(group, state).map((part, i) => (i ? part && ` ${part}` : `<b>${esc(part)}</b>`)).join("");
  async function render() {
    const pages = pagesFor(state.project), list = listed();
    const [section, title, , scope, description] = page();
    if (!list) state.settingsSection = section;
    const detail = list ? "" : state.settingsDetail || "";
    // A new section starts at the top; saves and refreshes of the same one keep its scroll.
    const key = `${state.project?.id || ""}/${list ? "all" : section}/${detail}`;
    // After an autosave the page around it is redrawn but the panel is kept as it is, with its open
    // menus and half-made edits, and its form stays the current one.
    const keep = state.settingsKeep && key === shown && panel;
    state.settingsKeep = false;
    const serial = keep ? sequence : ++sequence,
      projectId = state.project?.id;
    if (key !== shown) pageScroll = 0;
    shown = key;
    const valid = () =>
      serial === sequence &&
      state.project?.id === projectId &&
      current(section) &&
      (state.settingsDetail || "") === detail;
    document.querySelector("#view-toolbar").innerHTML = "";
    const content = document.querySelector("#view-content");
    content.className = "content project-settings-page project-settings-layout";
    content.toggleAttribute("data-settings-list", list);
    const nav = pages.map(([id, name, glyph, group], i) => {
      const value = list && sectionValue(id, state, window.PencilsAppearance);
      return `${pages[i - 1]?.[3] === group ? "" : `<h2 class="settings-nav-group">${groupHTML(group)}</h2>`}<a href="${href(id)}" data-settings-section="${id}" ${!list && id === section ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${name}</span>${list ? `${value ? `<small>${esc(value)}</small>` : ""}${icon("chevron-right")}` : ""}</a>`;
    });
    content.innerHTML = `<aside class="settings-navigation"><h1 tabindex="-1">Settings</h1><div class="settings-find" role="search"><input id="settings-find" type="search" value="${esc(query)}" placeholder="Find a setting" aria-label="Find a setting" autocomplete="off" spellcheck="false" enterkeyhint="search"><kbd aria-hidden="true">/</kbd></div><nav aria-label="Settings sections">${nav.join("")}</nav></aside>${list ? "" : `<section class="settings-content"><header class="settings-section-heading">${detail ? link(section, `← Back to ${title}`) : ""}<h2 id="settings-page-title" tabindex="-1">${esc(title)}</h2><span class="settings-scope">${esc(groupTitle(scope, state)[0])}</span>${saveStateHTML(state)}</header><p class="settings-description">${description}</p><div id="settings-panel" aria-live="polite"><p class="settings-loading" role="status">Loading ${esc(title.toLowerCase())}…</p></div></section>`}<section class="settings-results" data-settings-results aria-label="Settings found"><h2><span role="status"></span></h2><div></div></section>`;
    paintFound();
    if (list) {
      content.scrollTop = listScroll;
      return;
    }
    // The rail is rebuilt with the page: keep where it was scrolled to, with the open section in view.
    const rail = content.querySelector(".settings-navigation");
    rail.scrollTop = railScroll;
    rail.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    const pane = content.querySelector(".settings-content");
    const scroller = phone.matches ? content : pane;
    if (keep) {
      document.querySelector("#settings-panel").replaceWith(panel);
      scroller.scrollTop = pageScroll;
      return;
    }
    const host = (panel = document.querySelector("#settings-panel"));
    // Before the form's own listeners, so a save started by this change doesn't count it as a later edit.
    host.addEventListener("input", markDirty, true);
    host.addEventListener("change", markDirty, true);
    try {
      // A section opened during a save would show the project from before it, and a change made in
      // it would be lost or undo the save: it shows Loading… until the save has finished.
      if (state.settingsSaving) {
        while (state.settingsSaving) await new Promise((resolve) => setTimeout(resolve, 50));
        if (!valid()) return;
      }
      if (section === "hotkeys") {
        host.innerHTML = ctx.hotkeys.html();
        void ctx.hotkeys.mount();
        return;
      }
      if (personal().sections[section]) {
        host.innerHTML = `<div class="settings-page-body">${personal().sections[section]()}</div>`;
        personal().mounted(host, section);
        return;
      }
      if (section === "organisation") {
        host.innerHTML = organisation();
        // People and teams are edited here, their one home.
        const organisationForm = host.querySelector("form");
        organisationEditor(organisationForm);
        autosaveSettings(organisationForm, () => organisationForm.querySelector('[type="submit"]').disabled, state);
        return;
      }
      if (section === "sources") {
        if (!detail) {
          host.innerHTML = markup.sources();
          importNotes(host.querySelector("#settings-import"), projectId, valid);
          void calendarFeed.mount(host);
        }
        await sources.renderPage(detail, valid);
        return;
      }
      if (section === "automation") {
        await automations.renderPage(detail, valid);
        return;
      }
      if (section === "diagnostics") {
        await diagnostics(host, valid);
        return;
      }
      if (section === "trash" || section === "audit") {
        await records[section](host, valid);
        return;
      }
      host.innerHTML = markup[section]();
      const f = host.querySelector("form");
      if (!f) return;
      const schema = structuredClone(state.config);
      if (section === "views") {
        // The default view offers only the views that are on, and moves to Overview when its view goes.
        const defaults = () => {
          const select = f.elements.default_view;
          for (const option of select.options) option.disabled = option.value !== "overview" && viewTurnedOff(f, state.config, option.value);
          if (select.selectedOptions[0]?.disabled) select.value = "overview";
        };
        f.addEventListener("change", (event) => {
          const { viewGroup, group } = event.target.dataset, boxes = (id) => [...f.querySelectorAll(`[data-group="${id}"]`)];
          // A box changed here, even through its component's, says what the person wants (F0.22-68).
          event.target.dataset.changed = "";
          if (viewGroup) for (const box of boxes(viewGroup)) Object.assign(box, { checked: event.target.checked }).dataset.changed = "";
          else if (group) f.querySelector(`[data-view-group="${group}"]`).checked = boxes(group).some((box) => box.checked);
          if (viewGroup || group) defaults();
        });
        defaults();
      }
      if (section === "teams") projectPeopleRows(f, state);
      if (section === "general") {
        // Moving to another organisation moves the cards and boards too: ask before it saves. Its
        // people belong to the old organisation, so they are chosen again there.
        f.addEventListener("change", (event) => {
          const select = f.elements.organisation;
          if (select.value === state.project.organisation || confirm(`Move this project to ${select.selectedOptions[0].text}? Its cards and boards move with it, and you then choose its people there.`)) return;
          event.stopImmediatePropagation();
          select.value = state.project.organisation;
        }, true);
      }
      if (section === "tags") tagsSettings(f, ctx, settingsSaveState);
      if (["workflow", "hierarchy"].includes(section))
        workflowEditor(f, schema, state.tasks, ctx, { section });
      if (section === "hierarchy") installTypeLooks(f, state.config, { esc, colorPicker });
      // A field that is off on cards has no part in the New card form.
      if (section === "fields")
        f.addEventListener("change", (event) => {
          if (event.target.name !== "card-field") return;
          const off = [...f.querySelectorAll('[name="card-field"]:not(:checked)')].map((box) => box.value);
          for (const box of f.querySelectorAll('[name="new-card-part"]')) box.disabled = !newCardPartOffered({ ...state.config, off }, box.value);
        }, true);
      autosaveSettings(f, () => state.settingsSaving, state);
      f.addEventListener("submit", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        // One save at a time: a change made meanwhile is saved after it (autosaveSettings).
        if (state.settingsSaving) return;
        const edits = state.settingsEdits, typed = state.settingsTyped;
        settingsSaveState(state, "Saving…");
        state.settingsSaving = true;
        state.settingsSavingEdits = edits;
        try {
          const data = new FormData(f);
          // The project as it is now: an earlier save from this page is already in it.
          const config = structuredClone(state.config);
          let changes;
          if (section === "general") {
            changes = Object.fromEntries(data);
            // A move to another organisation starts the project's people again (server/store.js).
            if (changes.organisation !== state.project.organisation && config.default_assignee) changes.schema = { ...config, default_assignee: undefined };
          }
          if (section === "views") {
            changes = { default_view: data.get("default_view") };
            // Ticking a view its card fields hide turns them on (F0.22-68); one left unticked only for
            // that reason, not by the person, isn't turned off, so the fields coming back bring it back.
            const on = data.getAll("project-view"), hidden = (view) => !!VIEW_NEEDS[view] && !viewOn({ off: config.off }, view);
            const off = VIEW_GROUPS.flatMap(([, , views]) => views).filter((view) => viewTurnedOff(f, config, view));
            const needed = on.filter(hidden).flatMap((view) => VIEW_NEEDS[view]), fields = (config.off || []).filter((field) => !needed.includes(field));
            if (off.join() !== (config.views_off || []).join() || fields.length !== (config.off || []).length)
              changes.schema = { ...config, views_off: off.length ? off : undefined, off: fields.length ? fields : undefined };
          }
          if (section === "teams") {
            changes = { people: JSON.parse(data.get("people")) };
            // A person who leaves the project gets no new cards.
            const choice = f.elements.default_assignee ? data.get("default_assignee") : config.default_assignee;
            const assignee = choice && changes.people.includes(choice) ? choice : undefined;
            if (assignee !== config.default_assignee) changes.schema = { ...config, default_assignee: assignee };
          }
          if (["workflow", "hierarchy"].includes(section))
            changes = { schema: JSON.parse(data.get("workflowSchema")) };
          if (section === "hierarchy") Object.assign(changes.schema, typeLookChanges(data, changes.schema.types));
          if (section === "tags") changes = { schema: { ...config, tags: tagRows(f) } };
          if (section === "fields") {
            const on = data.getAll("card-field"), off = CARD_FIELDS.map(([key]) => key).filter((key) => !on.includes(key));
            // A part not offered (its card fields are off) keeps its choice for when they're back (F0.22-75).
            const left = NEW_CARD_PARTS.map(([key]) => key).filter((key) => {
              const box = f.querySelector(`[name="new-card-part"][value="${key}"]`);
              return box.disabled ? config.create_off?.includes(key) : !box.checked;
            });
            // Only colours that differ from the defaults are kept, so the defaults can change later.
            const colors = Object.fromEntries(priorityOptions.map((priority) => [priority, data.get(`priority-color-${priority}`)]).filter(([priority, color]) => color && color !== priorityColors[priority]));
            changes = {
              schema: {
                ...config,
                off: off.length ? off : undefined,
                create_off: left.length ? left : undefined,
                priority_colors: Object.keys(colors).length ? colors : undefined,
                fields: [...f.querySelectorAll("[data-field-id]")].map((row) => ({
                  id: row.dataset.fieldId,
                  name: row.querySelector("[data-field-name]").value.trim(),
                  type: row.querySelector("[data-field-type]").value,
                  options: row.querySelector("[data-field-options]").value.split("\n").map((v) => v.trim()).filter(Boolean),
                })),
              },
            };
          }
          const saved = await api(`/projects/${projectId}`, {
            method: "PATCH",
            body: { ...changes, revision: f.dataset.revision },
          });
          // The next save checks against this one, so an edit made elsewhere since still conflicts.
          f.dataset.revision = saved.revision;
          state.settingsFailed = false;
          await refresh(false);
          if (!f.isConnected) {
            // Left during the save: a Settings page shown since is redrawn with the saved values,
            // unless it has edits of its own.
            if (showing() && !state.settingsDirty) renderApp();
          } else if (state.settingsEdits !== edits) {
            // A change made during the save is saved next instead of being redrawn away.
            settingsSaveState(state, "Saved");
          } else if (state.settingsTyped !== typed) {
            // Keep an in-progress field attached until its native change commits it.
            settingsSaveState(state, "Editing…");
          } else {
            settingsSaveState(state, "Saved");
            clean();
            settingsSettled(f);
            if (valid()) {
              state.settingsKeep = true;
              renderApp();
              state.settingsKeep = false;
            }
          }
        } catch (e) {
          if (f.isConnected) {
            settingsSaveFailed(state, e);
            state.settingsFailed = true;
          } else toast(e.message, true);
        } finally {
          state.settingsSaving = false;
          // A correction made during a rejected save also needs its turn. Only new committed
          // edits trigger another attempt; an unchanged invalid value or failed request stops.
          if (f.isConnected && state.settingsEdits !== edits) queueMicrotask(() => {
            if (!f.isConnected) return;
            if (f.checkValidity()) f.requestSubmit();
            else settingsInvalid(state, f);
          });
        }
      });
    } catch (e) {
      if (valid())
        host.innerHTML = `<div class="settings-page-body"><p class="form-error" role="alert">${esc(e.message)}</p><button class="button" data-settings-retry>Try again</button></div>`;
    } finally {
      if (scroller.isConnected) scroller.scrollTop = pageScroll;
      if (found && valid()) {
        const place = showSetting(host, found);
        found = "";
        if (!place) focusTitle();
        else {
          place.tabIndex = -1;
          focusOnOpen(place.querySelector(".setting-control :is(input, select, textarea, button, summary):not(:disabled), td input") || place, place);
        }
      }
    }
  }
  // The button beside "Not saved".
  async function repair(kind) {
    const form = document.querySelector("#settings-panel form[data-autosave]");
    if (!form) return;
    if (kind !== "load") return form.reportValidity() ? form.requestSubmit() : undefined;
    // What someone else saved takes the place of the edit that couldn't be.
    clean();
    settingsSaveState(state, "");
    await refresh(false);
    renderApp();
  }
  document.addEventListener("click", async (event) => {
    const nav = event.target.closest("[data-settings-section]");
    if (nav) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        return;
      event.preventDefault();
      open(nav.dataset.settingsSection, nav.dataset.settingsDetail || "", { setting: nav.dataset.settingsSetting });
      return;
    }
    const target = event.target.closest("button");
    if (!target?.closest(".project-settings-layout")) return;
    if (target.hasAttribute("data-settings-parent")) open(page()[0]);
    if (target.hasAttribute("data-settings-retry")) void render();
    if (target.hasAttribute("data-settings-repair")) await repair(target.dataset.settingsRepair);
    if (target.hasAttribute("data-settings-add-field")) {
      document
        .querySelector("[data-settings-fields]")
        .insertAdjacentHTML("beforeend", customField());
      document.querySelector("[data-fields-empty]").hidden = true;
      focusOnOpen(document.querySelector("[data-settings-fields] > :last-child input"), target);
    }
    if (target.hasAttribute("data-settings-remove-field")) {
      const fields = target.closest("form");
      target.closest("[data-field-id]").remove();
      document.querySelector("[data-fields-empty]").hidden =
        !!document.querySelector("[data-field-id]");
      fields.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (target.hasAttribute("data-settings-rebuild")) {
      target.disabled = true;
      try {
        await api("/diagnostics", { method: "POST", body: {} });
        if (current("diagnostics"))
          document.querySelector("[data-diagnostics-result]").textContent =
            "Search index rebuilt.";
      } catch (e) {
        toast(e.message, true);
      } finally {
        target.disabled = false;
      }
    }
  });
  document.addEventListener("scroll", (event) => {
    if (event.target.classList?.contains("settings-navigation")) railScroll = event.target.scrollTop;
    if (event.target.matches?.("[data-settings-list]")) listScroll = event.target.scrollTop;
    else if (event.target.matches?.(".settings-content, .project-settings-layout")) pageScroll = event.target.scrollTop;
  }, true);
  phone.addEventListener("change", () => {
    if (showing() && state.settingsSection === "all") renderApp();
  });
  // Scroll events wait for the next frame, so a section chosen first would rebuild the rail where
  // it last reported being.
  document.addEventListener("click", (event) => {
    const rail = event.target.closest?.(".settings-navigation");
    if (rail) railScroll = rail.scrollTop;
    if (rail && listed()) listScroll = document.querySelector("#view-content").scrollTop;
  }, true);
  document.addEventListener("keydown", (event) => {
    const input = event.target.closest?.("#settings-find"), result = event.target.closest?.("[data-settings-setting]");
    if ((!input && !result) || event.ctrlKey || event.metaKey || event.altKey) return;
    const links = [...document.querySelectorAll("[data-settings-setting]")];
    if (input && event.key === "Enter") links[0]?.click();
    else if (event.key === "Escape") {
      query = document.querySelector("#settings-find").value = "";
      paintFound();
      document.querySelector("#settings-find").focus();
    } else if (["ArrowDown", "ArrowUp"].includes(event.key) && links.length) {
      const next = links.indexOf(result) + (event.key === "ArrowDown" ? 1 : -1);
      if (input && event.key === "ArrowUp") return;
      (next < 0 ? document.querySelector("#settings-find") : links[Math.min(next, links.length - 1)]).focus();
    } else return;
    event.preventDefault();
  });
  document.addEventListener("input", (event) => {
    if (!event.target.closest(".project-settings-layout")) return;
    if (event.target.id === "settings-find") {
      // The names and the choices as they are when a search starts.
      if (!query.trim()) entries = null;
      query = event.target.value;
      paintFound();
      return;
    }
    if (event.target.name === "key")
      document.querySelector("[data-key-example]").textContent =
        `${event.target.value.toUpperCase() || "KEY"}-1`;
  });
  document.addEventListener("change", (event) => {
    if (!event.target.closest(".project-settings-layout")) return;
    if (event.target.matches("[data-field-type]"))
      event.target
        .closest("[data-field-id]")
        .querySelector("[data-field-options-label]").hidden =
        event.target.value !== "select";
    if (event.target.name === "notes") {
      const files = [...event.target.files],
        f = event.target.form;
      f.querySelector("[data-import-preview]").innerHTML =
        `<p>${files.length} note${files.length === 1 ? "" : "s"} selected</p><ul>${files.map((file) => `<li>${esc(file.name)} <small>(${Math.ceil(file.size / 1024)} KB)</small></li>`).join("")}</ul>`;
      f.querySelector('[type="submit"]').disabled =
        !files.length || files.length > 200;
    }
  });
  return { render, open, back, backTo, present, canLeave, clean, current, searchHTML };
}
