// The choice of Wells (F0.24-59): each project has one row that says which of its cards a Leaf shows, and each calendar
// (F0.24-61), each Jira query (F0.24-63) and each list of notes (F0.24-64) of the organisation has a switch. The New Leaf form and the Wells section of a
// Leaf's settings share it.
import { confirmAction } from "./confirm-popover.js";
import { forgetEvents } from "./calendar-events.js";
import { settingGroup, settingMenu, settingRow, settingSwitch } from "./setting-rows.js";

// The projects that can be a Well, with those of the Leaf first and in its order.
function offered(state) {
  const chosen = (state.project?.leaf?.wells || []).map((well) => well.project), place = (project) => chosen.indexOf(project.id) + 1 || Infinity;
  return state.projects.filter((project) => !project.leaf && !project.personal && (!project.archived || chosen.includes(project.id)))
    .sort((a, b) => place(a) - place(b) || 0);
}
const mark = (color) => `<span class="project-mark" style="background:${color}"></span>`;
const READ = "Each person who can open this organisation can see";
const KINDS = {
  calendar: {
    group: "Calendars", one: "calendar", add: "Add a calendar", another: "Another calendar", hint: "It needs the link of a calendar in the iCal form.",
    note: `The events show in the Calendar of this Leaf. They are read-only. ${READ} the calendars that you add.`, gone: "The calendar itself does not change.",
    fields: (well, esc, keeper) => `<label class="field">Calendar link<input name="link" type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000" placeholder="${well ? "Leave this empty to keep the link" : "https://…/basic.ics"}" ${well ? "" : "required"}></label>
    <p class="field-hint">Use the secret iCal link of Google Calendar, a published calendar of Outlook, or a shared calendar of iCloud. The link stays on this ${keeper}, and no note has it.</p>`,
  },
  jira: {
    group: "Jira", one: "Jira query", add: "Add a Jira query", another: "Another Jira query", hint: "It needs an API token of your Atlassian account.",
    note: `The issues of a query show as cards in each view of this Leaf. You can plan them with your own dates, and Jira does not get these. ${READ} the issues that your account finds.`, gone: "The issues in Jira do not change, and the dates that you gave them here are lost.",
    changes: "A new status of a card then goes to Jira, under the name of the person whose token this is. Only this person can change it. A new date is always your plan: it stays in Pencils, and Jira does not get it.",
    fields: (well, esc, keeper) => `<label class="field">Jira address<input name="site" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="300" value="${esc(well?.site || "")}" placeholder="company.atlassian.net" required></label>
    <label class="field">E-mail of your Atlassian account<input name="email" type="email" autocomplete="off" maxlength="300" placeholder="${well ? "Leave this empty to keep the token" : ""}" ${well ? "" : "required"}></label>
    <label class="field">API token<input name="token" type="password" autocomplete="off" maxlength="1000" ${well ? "" : "required"}></label>
    <p class="field-hint">Make a token without scopes in your <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">Atlassian account</a>. Your company can have a rule about tokens, so ask before you use one for work. The e-mail and the token stay on this ${keeper}, and no note has them.</p>
    <label class="field">Query (JQL)<textarea name="jql" rows="3" spellcheck="false" autocapitalize="off" maxlength="2000" required>${esc(well?.jql || "assignee = currentUser() AND statusCategory != Done ORDER BY due")}</textarea></label>
    <p class="field-hint">The query says which issues show. The address and the query are in the note of the organisation.</p>`,
  },
  notes: {
    group: "Notes of Obsidian", one: "note list", add: "Add a note list", another: "Another note list", hint: "It shows the notes of a folder, or those with a tag.",
    note: `The notes show as cards in each view of this Leaf. ${READ} their names and their properties, and not their text.`, gone: "The notes do not change.",
    changes: "A new status, priority or date of a card then goes to the properties of its note. The text of the note stays as it is.",
    fields: (well, esc) => `<label class="field">Folder<input name="folder" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="500" value="${esc(well?.folder || "")}" placeholder="Reading/Books"></label>
    <label class="field">Tag<input name="tag" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="200" value="${esc(well?.tag || "")}" placeholder="book"></label>
    <p class="field-hint">Give a folder, a tag, or both. The folders and the tags below them count too.</p>
    <p class="field-hint">A card takes these properties of its note: title, status, due, start, priority, assignee and tags. A note without a status is to do. “done: true” or a status such as Done, Finished or Read puts it in Done.</p>`,
  },
};
// What a person must know about the Wells with cards of the open Leaf. The Calendar says it about the calendars.
export const sourceNotes = (state) => (state.outside || []).filter((well) => well.kind !== "calendar").flatMap(({ kind, title, error, at, more, reading }) => [
  error && `${title}: ${error}${at ? ` The cards are those of ${new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}`,
  more && `${title}: there are more than 1,000 ${kind === "jira" ? "issues" : "notes"}, and 1,000 show here.`, reading && `${title}: Pencils reads the ${kind === "jira" ? "issues" : "notes"} now.`]).filter(Boolean);
// `edit`: the Wells can be added, changed and deleted here.
const outsideHTML = (ctx, shown, edit) => `<div data-outside-wells>${Object.keys(KINDS).map((kind) => kindHTML(ctx, kind, shown, edit)).join("")}</div>`;
function kindHTML({ state, esc, icon, safeColor }, kind, shown = [], edit = false) {
  const { group, one, add, another, hint, note } = KINDS[kind], wells = (state.organisation?.wells || []).filter((well) => well.kind === kind);
  const row = ({ id, title, color }) => settingRow(`${mark(safeColor(color))} ${esc(title)}`, (at) =>
    `${edit && (kind !== "notes" || state.session?.user?.admin) ? settingMenu(`well-${id}`, esc(title), icon, [[`data-well-edit="${id}"`, "settings", `Change the ${one}`], [`data-well-delete="${id}"`, "trash", `Delete the ${one}`]]) : ""}${settingSwitch(`${at} data-outside="${id}" ${shown.includes(id) ? "checked" : ""}`)}`, { id: `well-${id}`, className: "well-row" });
  if (kind === "notes") edit &&= state.canAddNotes;
  if (!wells.length && !edit) return "";
  return settingGroup(group, wells.map(row).join("") + (edit ? settingRow(another, `<button type="button" class="button" data-well-add="${kind}">${icon("plus")}${add}</button>`, { hint }) : ""), { id: `wells-${kind}`, note });
}
export function wellsHTML(ctx, leaf = { wells: [] }, edit = false) {
  const { state, esc, safeColor } = ctx;
  const projects = offered(leaf.wells.length ? state : { projects: state.projects }), shown = new Map(leaf.wells.map((well) => [well.project, well.show]));
  const organisation = (id) => state.organisations.find((one) => one.id === id)?.title || "", many = new Set(projects.map((project) => project.organisation)).size > 1;
  const row = (project) => settingRow(`${mark(safeColor(project.color))} ${esc(project.title)}`, (at) =>
    `<select ${at} data-well="${esc(project.id)}" data-name="${esc(project.title)}">${[["", "Not in this Leaf"], ["open", "Open cards"], ["all", "All cards"]].map(([value, name]) => `<option value="${value}" ${(shown.get(project.id) || "") === value ? "selected" : ""}>${name}</option>`).join("")}</select>`,
    { id: `well-${esc(project.id)}`, hint: many ? esc(organisation(project.organisation)) : "", className: "well-row" });
  return (projects.length
    ? settingGroup("Projects", projects.map(row).join(""), { id: "wells", note: "Each project that you choose is a Well (a data well) of this Leaf. The cards stay in their project, and each change goes there." })
    : '<p class="setting-note">There is no project yet. Make one first.</p>') + outsideHTML(ctx, leaf.outside, edit);
}
export const wellsOf = (form) => [...form.querySelectorAll("[data-well]")].filter((select) => select.value).map((select) => ({ project: select.dataset.well, show: select.value }));
const outsideOf = (form) => [...form.querySelectorAll("[data-outside]:checked")].map((box) => box.dataset.outside);

export function wellsSettings(ctx) {
  const { state, esc } = ctx, { leaf } = state.project, writable = state.wells.filter((well) => well.write);
  return wellsHTML(ctx, leaf, true)
    + settingGroup("New cards", settingRow("New cards go to", (at) => `<select ${at} name="new_cards" data-now="${esc(leaf.new_cards || "")}" ${writable.length ? "" : "disabled"}>${writable.map((well) => `<option value="${esc(well.id)}" ${well.id === leaf.new_cards ? "selected" : ""}>${esc(well.title)}</option>`).join("")}</select>`, { hint: "You can choose another project on each new card." }))
    + (state.unavailable ? settingGroup("Not shown", settingRow(`Take out ${state.unavailable} ${state.unavailable === 1 ? "Well" : "Wells"} that you cannot open`, (at) => settingSwitch(`${at} name="drop_unavailable"`), { hint: "You have no access, or the project is in Trash. Another person can see them in this Leaf." })) : "");
}
// The form of one Well. Its link or its token is a secret, so the form does not show the one that it has.
function wellDialog(ctx, kind, well, saved) {
  const { state, esc, api, colorPicker, showDialog, closeDialog, dialogHead } = ctx, organisation = state.organisation.id, { one, add, fields, changes } = KINDS[kind], name = `${one[0].toUpperCase()}${one.slice(1)}`;
  showDialog(`<dialog class="dialog"><form id="well-form">${dialogHead(well ? `Change the ${one}` : add)}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
    <label class="field">${name} name<input name="title" value="${esc(well?.title || "")}" placeholder="Work" maxlength="300" required autofocus></label>
    ${fields(well, esc, window.pencilsHost ? "device" : "server")}
    ${changes && (kind !== "notes" || window.pencilsHost) ? settingRow("Allow changes", (at) => settingSwitch(`${at} name="write" ${well?.write ? "checked" : ""}`), { hint: changes, id: "well-write" }) : ""}
    <div class="field">${name} colour${colorPicker({ label: `${name} colour`, value: well?.color || "#5b7fa6" })}</div></div>
    <div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">${well ? "Save" : `Add the ${one}`}</button></div></form></dialog>`, "well");
  const form = document.querySelector("#well-form"), error = form.querySelector(".form-error"), submit = form.querySelector('[type="submit"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    submit.disabled = true;
    error.classList.add("hidden");
    // An empty field of a secret keeps the secret that is there.
    const body = Object.fromEntries([...new FormData(form)].filter(([name, value]) => value || ["folder", "tag"].includes(name)));
    try {
      const made = await api(`/organisations/${organisation}/wells${well ? `/${well.id}` : ""}`, { method: well ? "PATCH" : "POST", body: { ...body, ...(form.elements.write && { write: form.elements.write.checked }), kind } });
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
export function wellsOutside(form, ctx) {
  const { state, api, refresh, toast } = ctx;
  async function again(made) {
    const shown = outsideOf(form), add = made && !state.organisation.wells?.some((well) => well.id === made.id);
    forgetEvents();
    await refresh(false, () => form.isConnected);
    if (!form.isConnected) return; // the person went on to a view: its own refresh draws the new cards when nobody types
    form.dataset.revision = state.project.revision; // a deleted Well left this Leaf
    form.querySelector("[data-outside-wells]").outerHTML = outsideHTML(ctx, shown, true);
    if (add) form.querySelector(`[data-outside="${made.id}"]`)?.click();
  }
  form.addEventListener("click", async (event) => {
    const { wellAdd: kind, wellEdit: edit, wellDelete: gone } = event.target.closest("button")?.dataset || {}, well = state.organisation.wells?.find((one) => one.id === (edit || gone));
    if (kind) return wellDialog(ctx, kind, null, again);
    if (!well) return;
    event.target.closest("details").open = false;
    if (edit) return wellDialog(ctx, well.kind, well, again);
    const { one, gone: rest } = KINDS[well.kind];
    if (!(await confirmAction({ anchor: event.target.closest(".setting-row"), title: `Delete the ${one} “${well.title}”?`, message: `It leaves each Leaf of this organisation. ${rest}`, confirmLabel: `Delete the ${one}`, danger: true }))) return;
    try {
      await api(`/organisations/${state.organisation.id}/wells/${well.id}`, { method: "DELETE", body: {} });
      await again();
    } catch (problem) { toast(problem.message, true); }
  });
}
// The projects for new cards follow the choice of Wells.
export function wellsTarget(form) {
  const target = form.elements.new_cards, chosen = target.value;
  form.addEventListener("change", (event) => {
    if (!event.target.matches("[data-well]")) return;
    const last = target.value || chosen;
    target.replaceChildren(...[...form.querySelectorAll("[data-well]")].filter((select) => select.value).map((select) => new Option(select.dataset.name, select.dataset.well)));
    if ([...target.options].some((option) => option.value === last)) target.value = last;
    target.disabled = !target.options.length;
  });
}
export function wellsChanges(form) {
  const wells = wellsOf(form), { new_cards: target, drop_unavailable: drop } = form.elements;
  // The Leaf can send new cards to a project that this person cannot change, so only their own choice goes to the server.
  return { leaf: { wells, ...(target.value && target.value !== target.dataset.now && { new_cards: target.value }), outside: outsideOf(form), ...(drop?.checked && { drop_unavailable: true }) } };
}

export function leafDialog(ctx) {
  const { state, icon, api, showDialog, closeDialog, dialogHead, refresh, openProject } = ctx;
  showDialog(`<dialog class="dialog leaf-dialog"><form id="leaf-form" data-settings-form>${dialogHead("New Leaf")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
    <label class="field">Leaf name<input name="title" placeholder="My week" maxlength="300" required autofocus></label>${wellsHTML(ctx)}</div>
    <div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">Create Leaf ${icon("arrow")}</button></div></form></dialog>`, "leaf");
  const form = document.querySelector("#leaf-form"), error = form.querySelector(".form-error"), submit = form.querySelector('[type="submit"]');
  const fail = (message) => { error.textContent = message; error.classList.toggle("hidden", !message); };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const wells = wellsOf(form), outside = outsideOf(form);
    if (!wells.length && !outside.length) {
      fail("Choose one project or more.");
      return form.querySelector("[data-well]")?.focus();
    }
    fail("");
    submit.disabled = true;
    try {
      const made = await api("/projects", { method: "POST", body: { title: form.elements.title.value, organisation: state.organisation.id, leaf: { wells, outside } } });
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
