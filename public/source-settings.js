// Settings → Data sources is the one list of the calendars (F0.24-61), the Jira queries (F0.24-63) and the lists of notes (F0.24-64) of
// an organisation. A project chooses which of them, and which other projects, it shows: in its settings and in the New project form.
import { confirmAction } from "./confirm-popover.js";
import { forgetEvents } from "./calendar-events.js";
import { settingGroup, settingMenu, settingRow, settingSwitch } from "./setting-rows.js";
import { CARD_VIEWS } from "./card-fields.js";
import { sourceOff } from "./source-join.js";

const mark = (color) => `<span class="project-mark" style="background:${color}"></span>`;
const READ = "Each person who can open this organisation can see";
const KINDS = {
  calendar: {
    one: "calendar", add: "Add a calendar", what: () => "Calendar link, read-only",
    note: `The events show in the Calendar of a project. They are read-only. ${READ} them.`, gone: "The calendar itself does not change.",
    fields: (dataSource, esc, keeper) => `<label class="field">Calendar link<input name="link" type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000" placeholder="${dataSource ? "Leave this empty to keep the link" : "https://…/basic.ics"}" ${dataSource ? "" : "required"}></label>
    <p class="field-hint">Use the secret iCal link of Google Calendar, a published calendar of Outlook, or a shared calendar of iCloud. The link stays on this ${keeper}, and no note has it.</p>`,
  },
  jira: {
    one: "Jira query", add: "Add a Jira query", what: ({ write }) => `Jira query, ${write ? "a new status goes to Jira" : "read-only"}`,
    note: `The issues show as cards. You can plan them with your own dates, and Jira does not get these. ${READ} the issues that your account finds.`, gone: "The issues in Jira do not change, and the dates that you gave them here are lost.",
    changes: "A new status of a card then goes to Jira, under the name of the person whose token this is. Only this person can change it. A new date is always your plan: it stays in Pencils, and Jira does not get it.",
    fields: (dataSource, esc, keeper) => `<label class="field">Jira address<input name="site" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="300" value="${esc(dataSource?.site || "")}" placeholder="company.atlassian.net" required></label>
    <label class="field">E-mail of your Atlassian account<input name="email" type="email" autocomplete="off" maxlength="300" placeholder="${dataSource ? "Leave this empty to keep the token" : ""}" ${dataSource ? "" : "required"}></label>
    <label class="field">API token<input name="token" type="password" autocomplete="off" maxlength="1000" ${dataSource ? "" : "required"}></label>
    <p class="field-hint">Make a token without scopes in your <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">Atlassian account</a>. Your company can have a rule about tokens, so ask before you use one for work. The e-mail and the token stay on this ${keeper}, and no note has them.</p>
    <label class="field">Query (JQL)<textarea name="jql" rows="3" spellcheck="false" autocapitalize="off" maxlength="2000" required>${esc(dataSource?.jql || "assignee = currentUser() AND statusCategory != Done ORDER BY due")}</textarea></label>
    <p class="field-hint">The query says which issues show. The address and the query are in the note of the organisation.</p>`,
  },
  notes: {
    one: "note list", add: "Add a note list", what: ({ folder, tag, write }) => `Notes of Obsidian${folder ? ` in ${folder}` : ""}${tag ? ` with the tag #${tag.replace(/^#/, "")}` : ""}, ${write ? "changes go to the notes" : "read-only"}`,
    note: `The notes show as cards. ${READ} their names and their properties, and not their text.`, gone: "The notes do not change.",
    changes: "A new status, priority or date of a card then goes to the properties of its note. The text of the note stays as it is.",
    fields: (dataSource, esc) => `<label class="field">Folder<input name="folder" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="500" value="${esc(dataSource?.folder || "")}" placeholder="Library/Books"></label>
    <label class="field">Tag<input name="tag" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="200" value="${esc(dataSource?.tag || "")}" placeholder="book"></label>
    <p class="field-hint">Give a folder, a tag, or both. The folders and the tags below them count too.</p>
    <p class="field-hint">A card takes these properties of its note: title, status, due, start, priority, assignee and tags. A note without a status is to do. “done: true” or a status such as Done, Finished or Read puts it in Done.</p>`,
  },
};
// What a person must know about the data sources with cards in the open view. The Calendar says it about the calendars.
export const sourceNotes = (state) => (!CARD_VIEWS.includes(state.view) ? [] : state.outside || []).filter(({ id, kind }) => kind !== "calendar" && !sourceOff(state.project, id, state.view)).flatMap(({ kind, title, error, at, more, reading }) => [
  error && `${title}: ${error}${at ? ` The cards are those of ${new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}`,
  more && `${title}: there are more than 1,000 ${kind === "jira" ? "issues" : "notes"}, and 1,000 show here.`, reading && `${title}: Pencils reads the ${kind === "jira" ? "issues" : "notes"} now.`]).filter(Boolean);

// The list in Settings → Data sources. Each change of it is saved at once.
export function sourceListHTML({ state, esc, icon, safeColor }) {
  const list = state.organisation?.data_sources || [], can = (kind) => kind !== "notes" || state.session?.user?.admin;
  const uses = (id) => { const { length } = state.projects.filter((project) => project.data_sources?.some((one) => one.id === id)); return length ? `${length} ${length === 1 ? "project" : "projects"}` : "No project"; };
  const row = (one) => settingRow(`${mark(safeColor(one.color))} ${esc(one.title)}`, `<span class="data-source-uses">${uses(one.id)}</span>${can(one.kind) ? settingMenu(`data-source-${one.id}`, esc(one.title), icon, [[`data-source-edit="${one.id}"`, "settings", `Change the ${KINDS[one.kind].one}`], [`data-source-delete="${one.id}"`, "trash", `Delete the ${KINDS[one.kind].one}`]]) : ""}`,
    { id: `data-source-${one.id}`, hint: esc(KINDS[one.kind].what(one)), className: "data-source-row", attributes: `data-source="${one.id}"` });
  return `<div data-source-list>${settingGroup("", list.filter(({ kind }) => KINDS[kind]).map(row).join("") || '<p class="setting-note">There is no data source yet.</p>')}
    <div class="data-source-add">${Object.entries(KINDS).filter(([kind]) => kind !== "notes" || state.canAddNotes).map(([kind, { add }]) => `<button type="button" class="button" data-source-add="${kind}">${icon("plus")}${add}</button>`).join("")}</div></div>`;
}
export function sourceListActions(host, ctx) {
  const { state, api, refresh, toast } = ctx;
  // The person went on to a view while it saved. It draws again when nothing that they type or drag is in progress.
  const later = () => state.view !== "settings" && (ctx.refreshBlocked() ? setTimeout(later, 700) : ctx.renderApp());
  async function again(made) {
    forgetEvents();
    await ctx.reloadWorkspace();
    if (state.project) await refresh(false);
    const list = document.querySelector("#settings-panel [data-source-list]");
    if (!list) return later();
    list.outerHTML = sourceListHTML(ctx);
    document.querySelector(made ? `[data-source="${made.id}"] summary` : "[data-source-add]")?.focus({ preventScroll: true });
  }
  host.addEventListener("click", async (event) => {
    const { sourceAdd: kind, sourceEdit: edit, sourceDelete: gone } = event.target.closest("button")?.dataset || {}, dataSource = state.organisation.data_sources?.find((one) => one.id === (edit || gone));
    if (kind) return dataSourceDialog(ctx, kind, null, again);
    if (!dataSource) return;
    event.target.closest("details").open = false;
    if (edit) return dataSourceDialog(ctx, dataSource.kind, dataSource, again);
    const { one, gone: rest } = KINDS[dataSource.kind];
    if (!(await confirmAction({ anchor: event.target.closest(".setting-row"), title: `Delete the ${one} “${dataSource.title}”?`, message: `It leaves each project of this organisation. ${rest}`, confirmLabel: `Delete the ${one}`, danger: true }))) return;
    try {
      await api(`/organisations/${state.organisation.id}/data-sources/${dataSource.id}`, { method: "DELETE", body: {} });
      await again();
    } catch (problem) { toast(problem.message, true); }
  });
}

// The choice of one project: a switch for each data source of its organisation, and for each other project which of its cards show.
// `create`: the New project form, for the organisation that it names.
export function projectSourcesHTML({ state, esc, icon, safeColor }, create = null) {
  const { organisation, chosen } = create || { organisation: state.organisation, chosen: state.project.data_sources || [] }, own = create ? "" : state.project.id, shown = new Map(chosen.map((one) => [one.id, one]));
  const row = ({ id, title, color }, hint, control) => settingRow(`${mark(safeColor(color))} ${esc(title)}`, (at) => control(`${at} data-source-choice="${esc(id)}"`), { id: `project-source-${esc(id)}`, hint: esc(hint), className: "data-source-row" });
  const sources = (organisation?.data_sources || []).filter(({ kind }) => KINDS[kind]), place = ({ id }) => [...shown.keys()].indexOf(id) + 1 || Infinity;
  const projects = state.projects.filter(({ id, personal, archived }) => id !== own && !personal && (!archived || shown.has(id))).sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
  const many = new Set(projects.map((project) => project.organisation)).size > 1, named = (id) => state.organisations.find((one) => one.id === id)?.title || "";
  return settingGroup("", settingRow("Cards of this project", '<span class="data-source-uses">Always</span>')
      + sources.map((one) => row(one, KINDS[one.kind].what(one), (at) => settingSwitch(`${at} ${shown.has(one.id) ? "checked" : ""}`))).join("")
      + (create ? (sources.length ? "" : '<p class="setting-note">This organisation has no calendar, Jira query or note list yet. You can add them later in Settings → Data sources.</p>')
        : settingRow(sources.length ? "Another data source" : "Calendars, Jira queries and notes", `<button type="button" class="button" data-settings-section="data-sources">${icon("layers")}Open Data sources</button>`, { hint: "You add, change and delete them for the whole organisation." })))
    + (projects.length ? settingGroup("Other projects", projects.map((project) => row(project, many ? named(project.organisation) : "", (at) =>
      `<select ${at}>${[["", "Off"], ["open", "Open cards"], ["all", "All cards"]].map(([value, name]) => `<option value="${value}" ${(shown.get(project.id)?.show || "") === value ? "selected" : ""}>${name}</option>`).join("")}</select>`)).join(""), { note: "The cards stay in their own project, and each change goes there." }) : "")
    + (!create && state.unavailable ? settingGroup("Not shown", settingRow(`Take out ${state.unavailable} ${state.unavailable === 1 ? "data source" : "data sources"} that you cannot open`, (at) => settingSwitch(`${at} name="drop_unavailable"`), { hint: "You have no access, or the project is in Trash. Another person can see them in this project." })) : "");
}
// The form of one data source. Its link or its token is a secret, so the form does not show the one that it has.
function dataSourceDialog(ctx, kind, dataSource, saved) {
  const { state, esc, api, colorPicker, showDialog, closeDialog, dialogHead } = ctx, organisation = state.organisation.id, { one, add, note, fields, changes } = KINDS[kind], name = `${one[0].toUpperCase()}${one.slice(1)}`;
  showDialog(`<dialog class="dialog"><form id="data-source-form">${dialogHead(dataSource ? `Change the ${one}` : add)}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
    <p class="field-hint">${note}</p>
    <label class="field">${name} name<input name="title" value="${esc(dataSource?.title || "")}" placeholder="Work" maxlength="300" required autofocus></label>
    ${fields(dataSource, esc, window.pencilsHost ? "device" : "server")}
    ${changes && (kind !== "notes" || window.pencilsHost) ? settingRow("Send changes back", (at) => settingSwitch(`${at} name="write" ${dataSource?.write ? "checked" : ""}`), { hint: changes, id: "data-source-write" }) : ""}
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
