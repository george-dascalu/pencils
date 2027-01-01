// The choice of Wells (F0.24-59): each project has one row that says which of its cards a Leaf shows. The New Leaf form and
// the Wells section of a Leaf's settings share it.
import { settingGroup, settingRow, settingSwitch } from "./setting-rows.js";

// The projects that can be a Well, with those of the Leaf first and in its order.
function offered(state) {
  const chosen = (state.project?.leaf?.wells || []).map((well) => well.project), place = (project) => chosen.indexOf(project.id) + 1 || Infinity;
  return state.projects.filter((project) => !project.leaf && !project.personal && (!project.archived || chosen.includes(project.id)))
    .sort((a, b) => place(a) - place(b) || 0);
}
export function wellsHTML({ state, esc, safeColor }, leaf = { wells: [] }) {
  const projects = offered(leaf.wells.length ? state : { projects: state.projects }), shown = new Map(leaf.wells.map((well) => [well.project, well.show]));
  const organisation = (id) => state.organisations.find((one) => one.id === id)?.title || "", many = new Set(projects.map((project) => project.organisation)).size > 1;
  const row = (project) => settingRow(`<span class="project-mark" style="background:${safeColor(project.color)}"></span> ${esc(project.title)}`, (at) =>
    `<select ${at} data-well="${esc(project.id)}" data-name="${esc(project.title)}">${[["", "Not in this Leaf"], ["open", "Open cards"], ["all", "All cards"]].map(([value, name]) => `<option value="${value}" ${(shown.get(project.id) || "") === value ? "selected" : ""}>${name}</option>`).join("")}</select>`,
    { id: `well-${esc(project.id)}`, hint: many ? esc(organisation(project.organisation)) : "", className: "well-row" });
  return projects.length
    ? settingGroup("Projects", projects.map(row).join(""), { id: "wells", note: "Each project that you choose is a Well (a data well) of this Leaf. The cards stay in their project, and each change goes there." })
    : '<p class="setting-note">There is no project yet. Make one first.</p>';
}
export const wellsOf = (form) => [...form.querySelectorAll("[data-well]")].filter((select) => select.value).map((select) => ({ project: select.dataset.well, show: select.value }));

export function wellsSettings(ctx) {
  const { state, esc } = ctx, { leaf } = state.project, writable = state.wells.filter((well) => well.write);
  return wellsHTML(ctx, leaf)
    + settingGroup("New cards", settingRow("New cards go to", (at) => `<select ${at} name="new_cards" ${writable.length ? "" : "disabled"}>${writable.map((well) => `<option value="${esc(well.id)}" ${well.id === leaf.new_cards ? "selected" : ""}>${esc(well.title)}</option>`).join("")}</select>`, { hint: "You can choose another project on each new card." }))
    + (state.unavailable ? settingGroup("Not shown", settingRow(`Take out ${state.unavailable} ${state.unavailable === 1 ? "Well" : "Wells"} that you cannot open`, (at) => settingSwitch(`${at} name="drop_unavailable"`), { hint: "You have no access, or the project is in Trash. Another person can see them in this Leaf." })) : "");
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
  return { leaf: { wells, new_cards: wells.some((well) => well.project === target?.value) ? target.value : wells[0]?.project || null, ...(drop?.checked && { drop_unavailable: true }) } };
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
    const wells = wellsOf(form);
    if (!wells.length) {
      fail("Choose one project or more.");
      return form.querySelector("[data-well]")?.focus();
    }
    fail("");
    submit.disabled = true;
    try {
      const made = await api("/projects", { method: "POST", body: { title: form.elements.title.value, organisation: state.organisation.id, leaf: { wells } } });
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
