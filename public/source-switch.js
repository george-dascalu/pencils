// The Data sources menu in the bar of each view of cards (F0.24-68): one switch for each source of the project. Each view keeps its
// own choice, in the project, so it is the same for each person and on each device. A project without data sources has no menu.
import { CARD_VIEWS } from "./card-fields.js";
import { sourceOff, switchSource } from "./source-join.js";

export function sourceMenuHTML({ state, esc, icon, viewLabel, safeColor }) {
  const { project, view } = state, list = project.data_sources?.filter(({ id }) => id !== project.id) || [];
  if (!list.length || !CARD_VIEWS.includes(view)) return "";
  const known = new Map([...state.projects, ...(state.outside || [])].map((one) => [one.id, one])), write = state.sources?.[0]?.write ?? true;
  const rows = [{ id: project.id, title: "Cards of this project", color: project.color }, ...list.map(({ id }) => known.get(id)).filter(Boolean)];
  const here = ({ kind }) => kind !== "calendar" || view === "calendar", on = rows.filter((one) => here(one) && !sourceOff(project, one.id, view)).length, name = `Data sources in ${viewLabel(view)}`;
  const row = (one) => {
    const mark = `<span class="project-mark" style="background:${safeColor(one.color)}"></span><span>${esc(one.title)}</span>`;
    return here(one) ? `<label class="source-switch">${mark}<input type="checkbox" role="switch" class="setting-switch" id="source-switch-${esc(one.id)}" data-source-switch="${esc(one.id)}" ${sourceOff(project, one.id, view) ? "" : "checked"} ${write ? "" : "disabled"}></label>`
      : `<div class="source-switch">${mark}<small>Shows only in the Calendar</small></div>`;
  };
  return `<details class="board-menu source-menu" data-board-menu="data-sources"><summary class="icon-summary" aria-label="Data sources: ${on} of ${rows.filter(here).length} on" title="Data sources">${icon("layers")}<span class="tool-label" aria-hidden="true">Sources</span></summary>
    <div class="board-menu-panel" role="group" aria-label="${name}"><strong class="source-menu-title">${name}</strong><p class="field-hint">Each view keeps its own choice.</p>${rows.map(row).join("")}
    ${write ? `<div class="menu-footer"><button type="button" class="button" data-feature="setting-open" data-section="project-sources" data-setting="">${icon("settings")}Choose data sources</button></div>` : ""}</div></details>`;
}
export function installSourceSwitches({ state, api, toast, refresh, renderApp }) {
  let saving = Promise.resolve(), waiting = 0;
  const revisions = new Map(), here = (project) => state.project?.id === project;
  document.addEventListener("change", ({ target }) => {
    const id = target.dataset?.sourceSwitch;
    if (!id) return;
    const project = state.project.id, data_sources = switchSource(state.project, id, state.view, target.checked);
    state.project = { ...state.project, data_sources };
    state.tablePreferences = null; // the open Table left out what this source had; the saved settings still have it
    renderApp();
    waiting++;
    // One save at a time, also if the person opens another project meanwhile: the next one needs the revision that this one gives.
    saving = saving.then(async () => {
      try {
        const saved = await api(`/projects/${project}`, { method: "PATCH", body: { data_sources, revision: here(project) ? state.project.revision : revisions.get(project) } });
        revisions.set(project, saved.revision);
        // A refresh during a save can bring the choice of before it.
        if (here(project)) state.project = { ...state.project, revision: saved.revision, ...(waiting === 1 && { data_sources: saved.data_sources }) };
      } catch (problem) {
        toast(problem.message, true);
        if (here(project)) await refresh().catch(() => {});
      } finally { waiting--; }
    });
  });
}
