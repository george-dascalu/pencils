import { randomUUID } from "./uuid.js";
import { focusOnOpen } from "./open-focus.js";
import { workflowEditor } from "./workflow-editor.js";
import { CARD_FIELDS, VIEW_GROUPS, VIEW_NEEDS, NEW_CARD_PARTS, newCardPartOffered, fieldOn, viewOn } from "./card-fields.js";
import { projectPeopleControls, projectPeople } from "./teams.js";
import { tagsSettingsHTML, tagsSettings, tagRows } from "./project-tags-settings.js";
import { priorityOptions, priorityLabel } from "./task-priority.js";
import { taskFieldColor, priorityColors } from "./task-colors.js";
import { installTypeLooks, typeLookChanges } from "./type-look-settings.js";
import { projectCalendarFeed } from "./project-calendar-feed.js";
import { projectRecords } from "./project-records.js";
import { debugEntries, clearDebugLog } from "./debug-log.js";
import { formatDateTime } from "./format-date.js";
import { settingGroup, settingRow, settingSwitch } from "./setting-rows.js";

export const settingsPages = [
  [
    "personal",
    "Appearance & workspace",
    "people",
    "You",
    "Theme, font, density and board controls in this browser, plus search, recovery and sign-in.",
  ],
  ["hotkeys", "Hotkeys", "keyboard", "You", "Your keyboard shortcuts for commands and bookmarks."],
  [
    "organisation",
    "Organisation",
    "folder",
    "Organisation",
    "Name, description, colour, people and teams of this organisation.",
  ],
  [
    "general",
    "General",
    "settings",
    "Project",
    "Name, card IDs, description, colour and calendar feed of this project.",
  ],
  [
    "views",
    "Views",
    "overview",
    "Project",
    "Choose the layouts and components available in this project. Turning one off keeps its data.",
  ],
  [
    "teams",
    "People",
    "people",
    "Project",
    "Move this project to another organisation, and choose the people who can be assigned cards.",
  ],
  [
    "workflow",
    "Statuses & workflow",
    "status",
    "Card structure",
    "Name and order statuses, choose defaults and define allowed transitions.",
  ],
  [
    "hierarchy",
    "Types & hierarchy",
    "tree",
    "Card structure",
    "Choose your card types and the parent–child relationships they allow.",
  ],
  [
    "fields",
    "Custom fields",
    "table",
    "Card structure",
    "Add project-specific information to cards.",
  ],
  [
    "tags",
    "Tags",
    "tag",
    "Card structure",
    "The tags this project's cards can use, and their colours.",
  ],
  [
    "sources",
    "Data sources & sync",
    "link",
    "Connections",
    "Bring Obsidian, Jira Cloud and SharePoint Excel cards into this project.",
  ],
  [
    "import",
    "Import notes",
    "upload",
    "Connections",
    "Create local cards from Markdown files. This is a one-time import.",
  ],
  [
    "automation",
    "Automation",
    "repeat",
    "Maintenance",
    "Preview and manage rules that update project cards.",
  ],
  [
    "trash",
    "Trash",
    "trash",
    "Maintenance",
    "Deleted cards, documents and boards. Restore them within 30 days; after that they are deleted for good.",
  ],
  [
    "audit",
    "Audit log",
    "clock",
    "Maintenance",
    "Who created, changed, deleted or restored each card, document and board over the last 365 days.",
  ],
  [
    "diagnostics",
    "Debug",
    "activity",
    "Maintenance",
    "What failed, newest first: this browser's API calls and errors, and the server's failed requests and errors. Server details cover the whole workspace.",
  ],
  [
    "advanced",
    "Archive & recovery",
    "archive",
    "Maintenance",
    "Review project history, archive this project or move it to Trash.",
  ],
];
// Without an open project, Settings shows only your own and the organisation's sections.
const workspaceSections = new Set(["personal", "hotkeys", "organisation"]);
// A personal space has no project or organisation settings: only yours, and its Trash.
const pagesFor = (project) => (project?.personal ? settingsPages.filter(([id]) => ["personal", "hotkeys", "trash"].includes(id)) : project ? settingsPages : settingsPages.filter(([id]) => workspaceSections.has(id)));
export const settingsPage = (id) =>
  settingsPages.find((p) => p[0] === id) || settingsPages[0];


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
    pageScroll = 0,
    shown = "",
    panel = null;
  const page = () => settingsPage(state.settingsSection);
  const showing = () => (state.project ? state.view === "settings" : state.directoryPage === "settings");
  const current = (section) => showing() && page()[0] === section;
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
  // One Settings page: the project's sections when a project is open, plus You and Organisation.
  function open(section, detail = "", { force = false } = {}) {
    if (!force && !ctx.canNavigate()) return false;
    section ||= state.project && !state.project.personal ? (state.view === "settings" ? state.settingsSection : "general") : "personal";
    if (!state.project) {
      if (!state.organisation) return false;
      clean();
      state.helpArticle = null;
      state.settingsSaveState = "";
      state.settingsSaveProblem = null;
      state.directoryPage = "settings";
      state.settingsSection = workspaceSections.has(section) ? section : "personal";
      state.settingsDetail = "";
      renderApp();
      document.querySelector("#settings-page-title")?.focus({ preventScroll: true });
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
    state.settingsSection = state.project.personal && !["trash", "hotkeys"].includes(section) ? "personal" : settingsPage(section)[0];
    state.settingsDetail = detail;
    renderApp();
    document
      .querySelector("#settings-page-title")
      ?.focus({ preventScroll: true });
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
        + settingRow("Project colour", colorPicker({ label: "Project colour", value: p.color })))
        + calendarFeed.html(),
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
    return form(
      settingGroup("", settingRow("Organisation", (at) => `<select ${at} name="organisation" required>${state.organisations.map((o) => `<option value="${esc(o.id)}" ${o.id === state.project.organisation ? "selected" : ""}>${esc(o.title)}</option>`).join("")}</select>`, { hint: "A move takes the project, its cards and its boards. Then choose its people again." })
        + (fieldOn(state.config, "assignee") ? settingRow("Auto-assign new cards", (at) => `<select ${at} name="default_assignee"><option value="">Nobody</option>${projectPeople(state).map((p) => `<option value="${esc(p.id)}" ${p.id === state.config?.default_assignee ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>`, { hint: "You can change it on each card." }) : "")),
    );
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
    return `<section class="settings-field-row" data-field-id="${esc(f.id)}"><div class="field-row"><label class="field">Field name<input data-field-name value="${esc(f.name)}" required maxlength="100"></label><label class="field">Field type<select data-field-type>${options(["text", "number", "date", "select", "checkbox"], f.type)}</select></label></div><label class="field" data-field-options-label ${f.type !== "select" ? "hidden" : ""}>Choices (one per line)<textarea data-field-options rows="3">${esc((f.options || []).join("\n"))}</textarea></label><div class="settings-field-meta"><span class="field-hint">${used ? `Used by ${used} card${used === 1 ? "" : "s"}` : "Not used yet"}</span><button type="button" class="button small" data-settings-remove-field ${used ? 'disabled title="Clear card values before removing this field"' : ""}>Remove field</button></div></section>`;
  }
  function structure(section) {
    if (section === "fields")
      return form(
        `<p class="field-hint" data-fields-empty ${state.config.fields.length ? "hidden" : ""}>No custom fields yet. Add a field when your cards need information beyond the built-in fields.</p><div data-settings-fields>${state.config.fields.map(customField).join("")}</div><button type="button" class="button" data-settings-add-field>${icon("plus")}Add field</button>`,
        "workflow-form",
      );
    const types =
      section === "hierarchy"
        ? typeFieldHTML(state.config.types, { esc, icon }, undefined, Object.fromEntries(state.config.types.map((type) => [type, state.tasks.filter((t) => t.type === type).length])))
        : "";
    return form(types, "workflow-form");
  }
  function importPage() {
    return `<form id="settings-import" data-settings-form><div class="dialog-body"><p>Each selected Markdown file creates one card. Your original files are kept. To keep an Obsidian folder in sync, use ${link("sources", "Data sources & sync")} instead.</p>${settingGroup("", settingRow("Markdown notes", (at) => `<input ${at} type="file" name="notes" accept=".md,text/markdown" multiple required>`, { wide: true, hint: "200 files at most in one import. Review the list before you make the cards." }))}<div data-import-preview aria-live="polite"></div><div class="form-error hidden" role="alert"></div></div><div class="dialog-foot"><button type="submit" class="button primary" disabled>Import selected notes</button></div></form>`;
  }
  function advanced() {
    const archived = state.project.archived;
    return `<div class="settings-page-body">${settingGroup("", settingRow("Version history", '<button type="button" class="button" data-feature="project-history">Version history</button>', { hint: "Go back to an earlier version of the project's settings." }))}${settingGroup(archived ? "Open or delete" : "Archive or delete",
      settingRow(archived ? "Open this project again" : "Archive this project", `<button type="button" class="button" data-feature="project-archive">${archived ? "Unarchive project" : "Archive project"}</button>`, { hint: archived ? "It comes back to the Projects list." : "It leaves the Projects list. You can open it again at any time." })
      + settingRow("Move this project to Trash", '<button type="button" class="button danger" data-feature="project-delete">Move to Trash</button>', { hint: "Its cards and boards go with it. Restore it from Settings → Appearance &amp; workspace → Recovery &amp; backups." }), { className: "danger" })}</div>`;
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
    const host = document.querySelector("#settings-panel");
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
  async function render() {
    const pages = pagesFor(state.project);
    const [section, title, , , description] = pages.find(([id]) => id === state.settingsSection) || pages[0];
    state.settingsSection = section;
    const detail = state.settingsDetail || "";
    // A new section starts at the top; saves and refreshes of the same one keep its scroll.
    const key = `${state.project?.id || ""}/${section}/${detail}`;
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
    let group = "";
    document.querySelector("#view-toolbar").innerHTML = "";
    const content = document.querySelector("#view-content");
    content.className = "content project-settings-page project-settings-layout";
    content.innerHTML = `<aside class="settings-navigation"><h1>Settings</h1><p>${esc(state.project?.title || state.organisation?.title || "")}</p><nav aria-label="Settings sections">${pages
      .map(([id, name, glyph, category]) => {
        const label =
          group !== category
            ? `<span class="settings-nav-group">${category}</span>`
            : "";
        group = category;
        return `${label}<a href="${href(id)}" data-settings-section="${id}" ${id === section ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${name}</span></a>`;
      })
      .join(
        "",
      )}</nav><label class="field settings-mobile-nav">Settings section<select id="settings-section-select">${pages.map(([id, name]) => `<option value="${id}" ${id === section ? "selected" : ""}>${name}</option>`).join("")}</select></label></aside><section class="settings-content"><header class="settings-section-heading">${detail ? `${link(section, "← Back to " + title)}` : ""}<h2 id="settings-page-title" tabindex="-1">${esc(title)}</h2>${saveStateHTML(state)}</header><p class="settings-description">${description}</p><div id="settings-panel" aria-live="polite"><p class="settings-loading" role="status">Loading ${esc(title.toLowerCase())}…</p></div></section>`;
    // The rail is rebuilt with the page: keep where it was scrolled to, with the open section in view.
    const rail = content.querySelector(".settings-navigation");
    rail.scrollTop = railScroll;
    rail.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    const pane = content.querySelector(".settings-content");
    const scroller = matchMedia("(max-width: 780px)").matches ? content : pane;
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
      if (section === "personal") {
        host.innerHTML = personal().html();
        personal().mounted(host);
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
      host.innerHTML =
        section === "general"
          ? general()
          : section === "views"
            ? views()
          : section === "teams"
            ? teams()
            : section === "tags"
              ? form(tagsSettingsHTML(ctx))
            : ["workflow", "hierarchy", "fields"].includes(section)
              ? structure(section)
              : section === "import"
                ? importPage()
                : advanced();
      if (section === "general") void calendarFeed.mount(host);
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
      if (section === "teams") {
        projectPeopleControls(f, state, esc);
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
      // Assignee, status and priority share one box whose border takes the priority's colour.
      if (section === "workflow")
        f.querySelector(".dialog-body").insertAdjacentHTML("beforeend", settingGroup("Card fields", `<div class="card-field-list">${CARD_FIELDS.map(([key, name]) => `<label><input type="checkbox" name="card-field" value="${key}" ${fieldOn(schema, key) ? "checked" : ""}> ${name}</label>`).join("")}</div>`, { note: "Cards always show their ID and title. Turn off the fields that this project does not use. Their values stay in the files. A view that needs a field that is off leaves the tabs." })
          + settingGroup("New card form", `<div class="card-field-list">${NEW_CARD_PARTS.filter(([key]) => newCardPartOffered(schema, key)).map(([key, name]) => `<label><input type="checkbox" name="new-card-part" value="${key}" ${schema.create_off?.includes(key) ? "" : "checked"}> ${name}</label>`).join("")}</div>`, { note: "What the New card form shows below the title. A part that is off keeps its default. You can edit it on the card later." })
          + settingGroup("Priority colours", priorityOptions.map((priority) => settingRow(esc(priorityLabel(priority)), colorPicker({ label: `${priorityLabel(priority)} priority colour`, value: taskFieldColor(state, "priority", priority), name: `priority-color-${priority}` }))).join("")));
      if (section !== "import") autosaveSettings(f, () => state.settingsSaving, state);
      f.addEventListener("submit", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        // One save at a time: a change made meanwhile is saved after it (autosaveSettings).
        if (state.settingsSaving) return;
        const submit = f.querySelector('[type="submit"]'),
          error = f.querySelector(".form-error"),
          edits = state.settingsEdits,
          typed = state.settingsTyped;
        if (submit) submit.disabled = true;
        else settingsSaveState(state, "Saving…");
        state.settingsSaving = true;
        state.settingsSavingEdits = edits;
        error.classList.add("hidden");
        try {
          const data = new FormData(f);
          // The project as it is now: an earlier save from this page is already in it.
          const config = structuredClone(state.config);
          let changes;
          if (section === "general") changes = Object.fromEntries(data);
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
            changes = {
              organisation: data.get("organisation"),
              people: JSON.parse(data.get("people")),
            };
            // A person leaving the project, or a move to another organisation, clears it.
            const choice = f.elements.default_assignee ? data.get("default_assignee") : config.default_assignee;
            const assignee = choice && changes.organisation === state.project.organisation && changes.people.includes(choice) ? choice : undefined;
            if (assignee !== config.default_assignee) changes.schema = { ...config, default_assignee: assignee };
          }
          if (["workflow", "hierarchy"].includes(section))
            changes = { schema: JSON.parse(data.get("workflowSchema")) };
          if (section === "hierarchy") Object.assign(changes.schema, typeLookChanges(data, changes.schema.types));
          if (section === "tags") changes = { schema: { ...config, tags: tagRows(f) } };
          if (section === "workflow") {
            // Only colours that differ from the defaults are kept, so the defaults can change later.
            const colors = Object.fromEntries(priorityOptions.map((priority) => [priority, data.get(`priority-color-${priority}`)]).filter(([priority, color]) => color && color !== priorityColors[priority]));
            changes.schema.priority_colors = Object.keys(colors).length ? colors : undefined;
            const on = data.getAll("card-field"), off = CARD_FIELDS.map(([key]) => key).filter((key) => !on.includes(key));
            changes.schema.off = off.length ? off : undefined;
            // A part not offered (its card fields are off) keeps its choice for when they're back (F0.22-75).
            const shown = data.getAll("new-card-part"), offered = (key) => !!f.querySelector(`[name="new-card-part"][value="${key}"]`);
            const left = NEW_CARD_PARTS.map(([key]) => key).filter((key) => (offered(key) ? !shown.includes(key) : config.create_off?.includes(key)));
            changes.schema.create_off = left.length ? left : undefined;
          }
          if (section === "fields")
            changes = {
              schema: {
                ...config,
                fields: [...f.querySelectorAll("[data-field-id]")].map(
                  (row) => ({
                    id: row.dataset.fieldId,
                    name: row.querySelector("[data-field-name]").value.trim(),
                    type: row.querySelector("[data-field-type]").value,
                    options: row
                      .querySelector("[data-field-options]")
                      .value.split("\n")
                      .map((v) => v.trim())
                      .filter(Boolean),
                  }),
                ),
              },
            };
          if (section === "import") {
            const files = [...f.elements.notes.files];
            if (!files.length || files.length > 200)
              throw new Error("Select between 1 and 200 Markdown notes.");
            const notes = await Promise.all(
              files.map(async (file) => ({
                name: file.name,
                content: await file.text(),
              })),
            );
            const result = await api(`/projects/${projectId}/import`, {
              method: "POST",
              body: { notes },
            });
            clean();
            await refresh(false);
            if (valid()) {
              f.reset();
              f.querySelector("[data-import-preview]").textContent =
                `Imported ${result.tasks.length} ${result.tasks.length === 1 ? "note as a card" : "notes as cards"}.`;
            }
            toast(
              `Imported ${result.tasks.length} note${result.tasks.length === 1 ? "" : "s"}.`,
            );
          } else {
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
          }
        } catch (e) {
          if (!submit && f.isConnected) {
            settingsSaveFailed(state, e);
            state.settingsFailed = true;
          } else if (f.isConnected) {
            error.textContent = e.message;
            error.classList.remove("hidden");
          } else toast(e.message, true);
        } finally {
          state.settingsSaving = false;
          if (submit) submit.disabled = !f.elements.notes.files.length;
          // A correction made during a rejected save also needs its turn. Only new committed
          // edits trigger another attempt; an unchanged invalid value or failed request stops.
          else if (f.isConnected && state.settingsEdits !== edits) queueMicrotask(() => {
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
      open(nav.dataset.settingsSection, nav.dataset.settingsDetail || "");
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
      focusOnOpen(document.querySelector("[data-settings-fields] section:last-child input"), target);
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
    if (event.target.matches?.(".settings-content, .project-settings-layout")) pageScroll = event.target.scrollTop;
  }, true);
  // Scroll events wait for the next frame, so a section chosen first would rebuild the rail where
  // it last reported being.
  document.addEventListener("click", (event) => {
    const rail = event.target.closest?.(".settings-navigation");
    if (rail) railScroll = rail.scrollTop;
  }, true);
  document.addEventListener("input", (event) => {
    if (!event.target.closest(".project-settings-layout")) return;
    if (event.target.name === "key")
      document.querySelector("[data-key-example]").textContent =
        `${event.target.value.toUpperCase() || "KEY"}-1`;
  });
  document.addEventListener("change", (event) => {
    if (!event.target.closest(".project-settings-layout")) return;
    if (event.target.id === "settings-section-select") {
      if (!open(event.target.value)) event.target.value = page()[0];
      return;
    }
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
  return { render, open, present, canLeave, clean, current };
}
