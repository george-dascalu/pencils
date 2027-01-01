// The choice of Wells (F0.24-59): each project has one row that says which of its cards a Leaf shows, and each calendar of
// the organisation has a switch (F0.24-61). The New Leaf form and the Wells section of a Leaf's settings share it.
import { confirmAction } from "./confirm-popover.js";
import { settingGroup, settingMenu, settingRow, settingSwitch } from "./setting-rows.js";

// The projects that can be a Well, with those of the Leaf first and in its order.
function offered(state) {
  const chosen = (state.project?.leaf?.wells || []).map((well) => well.project), place = (project) => chosen.indexOf(project.id) + 1 || Infinity;
  return state.projects.filter((project) => !project.leaf && !project.personal && (!project.archived || chosen.includes(project.id)))
    .sort((a, b) => place(a) - place(b) || 0);
}
const mark = (color) => `<span class="project-mark" style="background:${color}"></span>`;
// `edit`: the calendars can be added, changed and deleted here.
function calendarsHTML({ state, esc, icon, safeColor }, shown = [], edit = false) {
  const wells = state.organisation?.wells || [];
  const row = ({ id, title, color }) => settingRow(`${mark(safeColor(color))} ${esc(title)}`, (at) =>
    `${edit ? settingMenu(`well-${id}`, esc(title), icon, [[`data-well-edit="${id}"`, "settings", "Change the calendar"], [`data-well-delete="${id}"`, "trash", "Delete the calendar"]]) : ""}${settingSwitch(`${at} data-outside="${id}" ${shown.includes(id) ? "checked" : ""}`)}`, { id: `well-${id}`, className: "well-row" });
  if (!wells.length && !edit) return "";
  return settingGroup("Calendars", wells.map(row).join("") + (edit ? settingRow("Another calendar", `<button type="button" class="button" data-well-add>${icon("plus")}Add a calendar</button>`, { hint: "It needs the link of a calendar in the iCal form." }) : ""),
    { id: "calendars", note: "The events show in the Calendar of this Leaf. They are read-only. Each person who can open this organisation can see the calendars that you add.", attributes: "data-calendars" });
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
    : '<p class="setting-note">There is no project yet. Make one first.</p>') + calendarsHTML(ctx, leaf.outside, edit);
}
export const wellsOf = (form) => [...form.querySelectorAll("[data-well]")].filter((select) => select.value).map((select) => ({ project: select.dataset.well, show: select.value }));
const outsideOf = (form) => [...form.querySelectorAll("[data-outside]:checked")].map((box) => box.dataset.outside);

export function wellsSettings(ctx) {
  const { state, esc } = ctx, { leaf } = state.project, writable = state.wells.filter((well) => well.write);
  return wellsHTML(ctx, leaf, true)
    + settingGroup("New cards", settingRow("New cards go to", (at) => `<select ${at} name="new_cards" data-now="${esc(leaf.new_cards || "")}" ${writable.length ? "" : "disabled"}>${writable.map((well) => `<option value="${esc(well.id)}" ${well.id === leaf.new_cards ? "selected" : ""}>${esc(well.title)}</option>`).join("")}</select>`, { hint: "You can choose another project on each new card." }))
    + (state.unavailable ? settingGroup("Not shown", settingRow(`Take out ${state.unavailable} ${state.unavailable === 1 ? "Well" : "Wells"} that you cannot open`, (at) => settingSwitch(`${at} name="drop_unavailable"`), { hint: "You have no access, or the project is in Trash. Another person can see them in this Leaf." })) : "");
}
// The form of one calendar. Its link is a secret, so the form does not show the link that it has.
function wellDialog(ctx, well, saved) {
  const { state, esc, api, colorPicker, showDialog, closeDialog, dialogHead } = ctx, organisation = state.organisation.id;
  showDialog(`<dialog class="dialog"><form id="well-form">${dialogHead(well ? "Change the calendar" : "Add a calendar")}<div class="dialog-body"><div class="form-error hidden" role="alert"></div>
    <label class="field">Calendar name<input name="title" value="${esc(well?.title || "")}" placeholder="Work calendar" maxlength="300" required autofocus></label>
    <label class="field">Calendar link<input name="link" type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000" placeholder="${well ? "Leave this empty to keep the link" : "https://…/basic.ics"}" ${well ? "" : "required"}></label>
    <p class="field-hint">Use the secret iCal link of Google Calendar, a published calendar of Outlook, or a shared calendar of iCloud. The link stays on this ${window.pencilsHost ? "device" : "server"}, and no note has it.</p>
    <div class="field">Calendar colour${colorPicker({ label: "Calendar colour", value: well?.color || "#5b7fa6" })}</div></div>
    <div class="dialog-foot"><button type="button" class="button" data-action="dialog-close">Cancel</button><button type="submit" class="button primary">${well ? "Save" : "Add the calendar"}</button></div></form></dialog>`, "well");
  const form = document.querySelector("#well-form"), error = form.querySelector(".form-error"), submit = form.querySelector('[type="submit"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    submit.disabled = true;
    error.classList.add("hidden");
    const { title, link, color } = Object.fromEntries(new FormData(form));
    try {
      const made = await api(`/organisations/${organisation}/wells${well ? `/${well.id}` : ""}`, { method: well ? "PATCH" : "POST", body: { kind: "calendar", title, color, ...(link && { link }) } });
      state.dirty = false;
      closeDialog(true);
      await saved(made);
    } catch (problem) {
      error.textContent = problem.message;
      error.classList.remove("hidden");
    } finally { submit.disabled = false; }
  });
}
// The buttons of the calendars. A change of a calendar is saved at once, and the switch of a new one is then on.
export function wellsCalendars(form, ctx) {
  const { state, api, refresh, toast } = ctx;
  async function again(made) {
    const shown = outsideOf(form), add = made && !state.organisation.wells?.some((well) => well.id === made.id);
    await refresh(false);
    if (!form.isConnected) return;
    form.dataset.revision = state.project.revision; // a deleted calendar left this Leaf
    form.querySelector("[data-calendars]").outerHTML = calendarsHTML(ctx, shown, true);
    if (add) form.querySelector(`[data-outside="${made.id}"]`)?.click();
  }
  form.addEventListener("click", async (event) => {
    const { wellEdit: edit, wellDelete: gone } = event.target.closest("button")?.dataset || {}, well = state.organisation.wells?.find((one) => one.id === (edit || gone));
    if (event.target.closest("[data-well-add]")) return wellDialog(ctx, null, again);
    if (!well) return;
    if (edit) return wellDialog(ctx, well, again);
    if (!(await confirmAction({ anchor: event.target.closest(".setting-row"), title: `Delete the calendar “${well.title}”?`, message: "It leaves each Leaf of this organisation. The calendar itself does not change.", confirmLabel: "Delete the calendar", danger: true }))) return;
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
