// The choice of data sources (F0.24-59): each project has one row that says which of its cards a saved view shows, and each calendar
// (F0.24-61), each Jira query (F0.24-63) and each list of notes (F0.24-64) of the organisation has a switch. The New saved view form and the data sources section of a
// saved view's settings share it.
import { confirmAction } from "./confirm-popover.js";
import { forgetEvents } from "./calendar-events.js";
import { settingGroup, settingMenu, settingRow, settingSwitch } from "./setting-rows.js";

// The projects that can be a data source, with those of the saved view first and in its order.
function offered(state) {
  const chosen = (state.project?.saved_view?.data_sources || []).map((dataSource) => dataSource.project), place = (project) => chosen.indexOf(project.id) + 1 || Infinity;
  return state.projects.filter((project) => !project.saved_view && !project.personal && (!project.archived || chosen.includes(project.id)))
    .sort((a, b) => place(a) - place(b) || 0);
}
const mark = (color) => `<span class="project-mark" style="background:${color}"></span>`;
const READ = "Each person who can open this organisation can see";
const KINDS = {
  calendar: {
    group: "Calendars", one: "calendar", add: "Add a calendar", another: "Another calendar", hint: "It needs the link of a calendar in the iCal form.",
    note: `The events show in the Calendar of this view. They are read-only. ${READ} the calendars that you add.`, gone: "The calendar itself does not change.",
    fields: (dataSource, esc, keeper) => `<label class="field">Calendar link<input name="link" type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000" placeholder="${dataSource ? "Leave this empty to keep the link" : "https://…/basic.ics"}" ${dataSource ? "" : "required"}></label>
    <p class="field-hint">Use the secret iCal link of Google Calendar, a published calendar of Outlook, or a shared calendar of iCloud. The link stays on this ${keeper}, and no note has it.</p>`,
  },
  jira: {
    group: "Jira", one: "Jira query", add: "Add a Jira query", another: "Another Jira query", hint: "It needs an API token of your Atlassian account.",
    note: `The issues of a query show as cards in each layout of this view. You can plan them with your own dates, and Jira does not get these. ${READ} the issues that your account finds.`, gone: "The issues in Jira do not change, and the dates that you gave them here are lost.",
    changes: "A new status of a card then goes to Jira, under the name of the person whose token this is. Only this person can change it. A new date is always your plan: it stays in Pencils, and Jira does not get it.",
    fields: (dataSource, esc, keeper) => `<label class="field">Jira address<input name="site" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="300" value="${esc(dataSource?.site || "")}" placeholder="company.atlassian.net" required></label>
    <label class="field">E-mail of your Atlassian account<input name="email" type="email" autocomplete="off" maxlength="300" placeholder="${dataSource ? "Leave this empty to keep the token" : ""}" ${dataSource ? "" : "required"}></label>
    <label class="field">API token<input name="token" type="password" autocomplete="off" maxlength="1000" ${dataSource ? "" : "required"}></label>
    <p class="field-hint">Make a token without scopes in your <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">Atlassian account</a>. Your company can have a rule about tokens, so ask before you use one for work. The e-mail and the token stay on this ${keeper}, and no note has them.</p>
    <label class="field">Query (JQL)<textarea name="jql" rows="3" spellcheck="false" autocapitalize="off" maxlength="2000" required>${esc(dataSource?.jql || "assignee = currentUser() AND statusCategory != Done ORDER BY due")}</textarea></label>
    <p class="field-hint">The query says which issues show. The address and the query are in the note of the organisation.</p>`,
  },
  notes: {
    group: "Notes of Obsidian", one: "note list", add: "Add a note list", another: "Another note list", hint: "It shows the notes of a folder, or those with a tag.",
    note: `The notes show as cards in each layout of this view. ${READ} their names and their properties, and not their text.`, gone: "The notes do not change.",
    changes: "A new status, priority or date of a card then goes to the properties of its note. The text of the note stays as it is.",
    fields: (dataSource, esc) => `<label class="field">Folder<input name="folder" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="500" value="${esc(dataSource?.folder || "")}" placeholder="Reading/Books"></label>
    <label class="field">Tag<input name="tag" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="200" value="${esc(dataSource?.tag || "")}" placeholder="book"></label>
    <p class="field-hint">Give a folder, a tag, or both. The folders and the tags below them count too.</p>
    <p class="field-hint">A card takes these properties of its note: title, status, due, start, priority, assignee and tags. A note without a status is to do. “done: true” or a status such as Done, Finished or Read puts it in Done.</p>`,
  },
};
// What a person must know about the data sources with cards of the open saved view. The Calendar says it about the calendars.
export const sourceNotes = (state) => (state.outside || []).filter((dataSource) => dataSource.kind !== "calendar").flatMap(({ kind, title, error, at, more, reading }) => [
  error && `${title}: ${error}${at ? ` The cards are those of ${new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}`,
  more && `${title}: there are more than 1,000 ${kind === "jira" ? "issues" : "notes"}, and 1,000 show here.`, reading && `${title}: Pencils reads the ${kind === "jira" ? "issues" : "notes"} now.`]).filter(Boolean);
// `edit`: the data sources can be added, changed and deleted here.
const outsideHTML = (ctx, shown, edit) => `<div data-outside-sources>${Object.keys(KINDS).map((kind) => kindHTML(ctx, kind, shown, edit)).join("")}</div>`;
function kindHTML({ state, esc, icon, safeColor }, kind, shown = [], edit = false) {
  const { group, one, add, another, hint, note } = KINDS[kind], dataSources = (state.organisation?.data_sources || []).filter((dataSource) => dataSource.kind === kind);
  const row = ({ id, title, color }) => settingRow(`${mark(safeColor(color))} ${esc(title)}`, (at) =>
    `${edit && (kind !== "notes" || state.session?.user?.admin) ? settingMenu(`data-source-${id}`, esc(title), icon, [[`data-source-edit="${id}"`, "settings", `Change the ${one}`], [`data-source-delete="${id}"`, "trash", `Delete the ${one}`]]) : ""}${settingSwitch(`${at} data-outside="${id}" ${shown.includes(id) ? "checked" : ""}`)}`, { id: `data-source-${id}`, className: "data-source-row" });
  if (kind === "notes") edit &&= state.canAddNotes;
  if (!dataSources.length && !edit) return "";
  return settingGroup(group, dataSources.map(row).join("") + (edit ? settingRow(another, `<button type="button" class="button" data-source-add="${kind}">${icon("plus")}${add}</button>`, { hint }) : ""), { id: `data-sources-${kind}`, note });
}
export function dataSourcesHTML(ctx, savedView = { data_sources: [] }, edit = false) {
  const { state, esc, safeColor } = ctx;
  const projects = offered(savedView.data_sources.length ? state : { projects: state.projects }), shown = new Map(savedView.data_sources.map((dataSource) => [dataSource.project, dataSource.show]));
  const organisation = (id) => state.organisations.find((one) => one.id === id)?.title || "", many = new Set(projects.map((project) => project.organisation)).size > 1;
  const row = (project) => settingRow(`${mark(safeColor(project.color))} ${esc(project.title)}`, (at) =>
    `<select ${at} data-source-project="${esc(project.id)}" data-name="${esc(project.title)}">${[["", "Not in this view"], ["open", "Open cards"], ["all", "All cards"]].map(([value, name]) => `<option value="${value}" ${(shown.get(project.id) || "") === value ? "selected" : ""}>${name}</option>`).join("")}</select>`,
    { id: `data-source-${esc(project.id)}`, hint: many ? esc(organisation(project.organisation)) : "", className: "data-source-row" });
  return (projects.length
    ? settingGroup("Projects", projects.map(row).join(""), { id: "data-sources", note: "Each project that you choose is a data source of this view. The cards stay in their project, and each change goes there." })
    : '<p class="setting-note">There is no project yet. Make one first.</p>') + outsideHTML(ctx, savedView.outside, edit);
}
export const sourcesOf = (form) => [...form.querySelectorAll("[data-source-project]")].filter((select) => select.value).map((select) => ({ project: select.dataset.sourceProject, show: select.value }));
const outsideOf = (form) => [...form.querySelectorAll("[data-outside]:checked")].map((box) => box.dataset.outside);

export function dataSourcesSettings(ctx) {
  const { state, esc } = ctx, { saved_view: savedView } = state.project, writable = state.data_sources.filter((dataSource) => dataSource.write);
  return dataSourcesHTML(ctx, savedView, true)
    + settingGroup("New cards", settingRow("New cards go to", (at) => `<select ${at} name="new_cards" data-now="${esc(savedView.new_cards || "")}" ${writable.length ? "" : "disabled"}>${writable.map((dataSource) => `<option value="${esc(dataSource.id)}" ${dataSource.id === savedView.new_cards ? "selected" : ""}>${esc(dataSource.title)}</option>`).join("")}</select>`, { hint: "You can choose another project on each new card." }))
    + (state.unavailable ? settingGroup("Not shown", settingRow(`Take out ${state.unavailable} ${state.unavailable === 1 ? "data source" : "data sources"} that you cannot open`, (at) => settingSwitch(`${at} name="drop_unavailable"`), { hint: "You have no access, or the project is in Trash. Another person can see them in this view." })) : "");
}
// The form of one data source. Its link or its token is a secret, so the form does not show the one that it has.
function dataSourceDialog(ctx, kind, dataSource, saved) {
  const { state, esc, api, colorPicker, showDialog, closeDialog, dialogHead } = ctx, organisation = state.organisation.id, { one, add, fields, changes } = KINDS[kind], name = `${one[0].toUpperCase()}${one.slice(1)}`;
  showDialog(`<dialog class="dialog"><form id="data-source-form">${dialogHead(dataSource ? `Change the ${one}` : add)}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
    <label class="field">${name} name<input name="title" value="${esc(dataSource?.title || "")}" placeholder="Work" maxlength="300" required autofocus></label>
    ${fields(dataSource, esc, window.pencilsHost ? "device" : "server")}
    ${changes && (kind !== "notes" || window.pencilsHost) ? settingRow("Allow changes", (at) => settingSwitch(`${at} name="write" ${dataSource?.write ? "checked" : ""}`), { hint: changes, id: "data-source-write" }) : ""}
    <div class="field">${name} colour${colorPicker({ label: `${name} colour`, value: dataSource?.color || "#5b7fa6" })}</div></div>
    <div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">${dataSource ? "Save" : `Add the ${one}`}</button></div></form></dialog>`, "data-source");
  const form = document.querySelector("#data-source-form"), error = form.querySelector(".form-error"), submit = form.querySelector('[type="submit"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    submit.disabled = true;
    error.classList.add("hidden");
    // An empty field of a secret keeps the secret that is there.
    const body = Object.fromEntries([...new FormData(form)].filter(([name, value]) => value || ["folder", "tag"].includes(name)));
    try {
      const made = await api(`/organisations/${organisation}/data-sources${dataSource ? `/${dataSource.id}` : ""}`, { method: dataSource ? "PATCH" : "POST", body: { ...body, ...(form.elements.write && { write: form.elements.write.checked }), kind } });
      state.dirty = false;
      closeDialog(true);
      await saved(made);
    } catch (problem) {
      error.textContent = problem.message;
      error.classList.remove("hidden");
    } finally { submit.disabled = false; }
  });
}
// The buttons of the calendars, the Jira queries and the note lists. A change of one is saved at once, and the switch of a new one is then on.
export function outsideSettings(form, ctx) {
  const { state, api, refresh, toast } = ctx;
  async function again(made) {
    const shown = outsideOf(form), add = made && !state.organisation.data_sources?.some((dataSource) => dataSource.id === made.id);
    forgetEvents();
    await refresh(false, () => form.isConnected);
    if (!form.isConnected) return; // the person went on to a view: its own refresh draws the new cards when nobody types
    form.dataset.revision = state.project.revision; // a deleted data source left this saved view
    form.querySelector("[data-outside-sources]").outerHTML = outsideHTML(ctx, shown, true);
    if (add) form.querySelector(`[data-outside="${made.id}"]`)?.click();
  }
  form.addEventListener("click", async (event) => {
    const { sourceAdd: kind, sourceEdit: edit, sourceDelete: gone } = event.target.closest("button")?.dataset || {}, dataSource = state.organisation.data_sources?.find((one) => one.id === (edit || gone));
    if (kind) return dataSourceDialog(ctx, kind, null, again);
    if (!dataSource) return;
    event.target.closest("details").open = false;
    if (edit) return dataSourceDialog(ctx, dataSource.kind, dataSource, again);
    const { one, gone: rest } = KINDS[dataSource.kind];
    if (!(await confirmAction({ anchor: event.target.closest(".setting-row"), title: `Delete the ${one} “${dataSource.title}”?`, message: `It leaves each view of this organisation. ${rest}`, confirmLabel: `Delete the ${one}`, danger: true }))) return;
    try {
      await api(`/organisations/${state.organisation.id}/data-sources/${dataSource.id}`, { method: "DELETE", body: {} });
      await again();
    } catch (problem) { toast(problem.message, true); }
  });
}
// The projects for new cards follow the choice of data sources.
export function dataSourcesTarget(form) {
  const target = form.elements.new_cards, chosen = target.value;
  form.addEventListener("change", (event) => {
    if (!event.target.matches("[data-source-project]")) return;
    const last = target.value || chosen;
    target.replaceChildren(...[...form.querySelectorAll("[data-source-project]")].filter((select) => select.value).map((select) => new Option(select.dataset.name, select.dataset.sourceProject)));
    if ([...target.options].some((option) => option.value === last)) target.value = last;
    target.disabled = !target.options.length;
  });
}
export function dataSourcesChanges(form) {
  const dataSources = sourcesOf(form), { new_cards: target, drop_unavailable: drop } = form.elements;
  // The saved view can send new cards to a project that this person cannot change, so only their own choice goes to the server.
  return { saved_view: { data_sources: dataSources, ...(target.value && target.value !== target.dataset.now && { new_cards: target.value }), outside: outsideOf(form), ...(drop?.checked && { drop_unavailable: true }) } };
}

export function savedViewDialog(ctx) {
  const { state, icon, api, showDialog, closeDialog, dialogHead, refresh, openProject } = ctx;
  showDialog(`<dialog class="dialog saved-view-dialog"><form id="saved-view-form" data-settings-form>${dialogHead("New view")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
    <label class="field">View name<input name="title" placeholder="My week" maxlength="300" required autofocus></label>${dataSourcesHTML(ctx)}</div>
    <div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">Create view ${icon("arrow")}</button></div></form></dialog>`, "saved-view");
  const form = document.querySelector("#saved-view-form"), error = form.querySelector(".form-error"), submit = form.querySelector('[type="submit"]');
  const fail = (message) => { error.textContent = message; error.classList.toggle("hidden", !message); };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const dataSources = sourcesOf(form), outside = outsideOf(form);
    if (!dataSources.length && !outside.length) {
      fail("Choose one project or more.");
      return form.querySelector("[data-source-project]")?.focus();
    }
    fail("");
    submit.disabled = true;
    try {
      const made = await api("/projects", { method: "POST", body: { title: form.elements.title.value, organisation: state.organisation.id, saved_view: { data_sources: dataSources, outside } } });
      state.dirty = false;
      closeDialog(true);
      await refresh(false);
      await openProject(made.id);
    } catch (problem) {
      fail(problem.message);
    } finally {
      submit.disabled = false;
    }
  });
}
