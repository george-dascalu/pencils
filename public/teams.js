import { focusOnOpen } from "./open-focus.js";
import { settingGroup, settingRow, settingSwitch } from "./setting-rows.js";

const newId = () =>
  `person-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join("")}`;
// A person's short name, set in Settings → Details & people, or the first three letters of their name, such as Geo for George.
const letters = (name) => {
  const [first = "", ...rest] = [...String(name || "").trim()].slice(0, 3);
  return first.toUpperCase() + rest.join("");
};
export const shortName = (state, name) =>
  state.organisation?.people?.find((p) => p.name === name)?.short_name ||
  letters(name);
// A project's people (F0.21-72); one saved before then takes its teams' members, as the server does.
export function projectPeople(state) {
  const project = state.project || {}, teams = new Set(project.teams || []);
  const ids = new Set(Array.isArray(project.people) ? project.people
    : (state.organisation?.teams || []).filter((t) => teams.has(t.id)).flatMap((t) => t.members));
  return (state.organisation?.people || []).filter((p) => ids.has(p.id));
}
export function assigneeHint(state) {
  if (projectPeople(state).length) return "";
  return state.organisation?.people?.length
    ? "No people in this project yet. Add them in Settings → People to assign cards."
    : "Add people in Settings → Details & people, then add them to this project in Settings → People.";
}
export function assigneeOptions(state, current, esc) {
  const people = projectPeople(state);
  return `<option value="">Unassigned</option>${current && !people.some((p) => p.name === current) ? `<option selected value="${esc(current)}">${esc(current)} (previous assignment)</option>` : ""}${people.map((p) => `<option value="${esc(p.name)}" ${p.name === current ? "selected" : ""}>${esc(p.name)}</option>`).join("")}`;
}
export function organisationTeams(form, organisation, esc) {
  let people = structuredClone(organisation?.people || []),
    teams = structuredClone(organisation?.teams || []);
  const host = document.createElement("section");
  host.className = "organisation-teams";
  form.querySelector(".dialog-body").append(host);
  function sync() {
    form.elements.people.value = JSON.stringify(people);
    form.elements.teams.value = JSON.stringify(teams);
  }
  function paint() {
    host.innerHTML = `<input type="hidden" name="people"><input type="hidden" name="teams"><div data-directory-section="people"><h3>People</h3><p class="field-hint">People can belong to several teams. Weekly card limits are optional. Hours spread across working days; time off reduces availability. Leave blank to track workload without a limit. No login account is required.</p><div class="people-list">${!people.length ? '<p class="directory-empty">No people yet. Add someone to start building your teams.</p>' : ""}${people
      .map(
        (p) =>
          `<div class="person-row" data-person="${esc(p.id)}"><label>Full name<input aria-label="Person name" data-person-field="name" value="${esc(p.name)}" placeholder="Name" maxlength="100" required></label><label>Short name<input aria-label="Short name for ${esc(p.name)}" data-person-field="short_name" maxlength="3" placeholder="${esc(letters(p.name))}" value="${esc(p.short_name || "")}"></label><label>Cards / week<input aria-label="Weekly card limit for ${esc(p.name)}" data-person-field="task_capacity" type="number" min="0" max="10000" step="1" value="${p.task_capacity ?? ""}"></label><label>Hours / week<input aria-label="Weekly hours for ${esc(p.name)}" data-person-field="capacity" type="number" min="0" max="168" step="any" value="${p.capacity ?? 40}"></label><button type="button" class="icon-button danger" data-remove-person="${esc(p.id)}" aria-label="Delete ${esc(p.name)}" title="Delete person"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg></button><details class="person-availability"><summary>Availability</summary><div class="availability-fields"><fieldset><legend>Working days</legend><div class="team-members">${[
            [1, "Mon"],
            [2, "Tue"],
            [3, "Wed"],
            [4, "Thu"],
            [5, "Fri"],
            [6, "Sat"],
            [0, "Sun"],
          ]
            .map(
              ([d, name]) =>
                `<label><input type="checkbox" data-person-day="${d}" ${(p.working_days || [1, 2, 3, 4, 5]).includes(d) ? "checked" : ""}>${name}</label>`,
            )
            .join(
              "",
            )}</div></fieldset><label>Time off<input data-person-field="time_off" placeholder="2026-12-24, 2026-12-25" value="${esc((p.time_off || []).join(", "))}"><small class="field-hint">Use YYYY-MM-DD, separated by commas.</small></label></div></details></div>`,
      )
      .join(
        "",
      )}</div><button type="button" class="button small" data-add-person>Add person</button></div><div data-directory-section="teams"><h3>Teams</h3><p class="field-hint">Teams are optional groups of people. In Settings → People, a team adds all its people to a project in one step.</p>${!teams.length ? '<p class="directory-empty">No teams yet. Add a team, then choose its members.</p>' : ""}${teams.map((t) => `<fieldset data-team="${esc(t.id)}"><div class="team-heading"><input aria-label="Team name" data-team-name value="${esc(t.name)}" placeholder="Team name" maxlength="100" required><button type="button" class="icon-button danger" data-remove-team="${esc(t.id)}" aria-label="Delete team" title="Delete team"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg></button></div><div class="team-members">${people.map((p) => `<label><input type="checkbox" data-member="${esc(p.id)}" ${t.members.includes(p.id) ? "checked" : ""}> <span data-person-name="${esc(p.id)}">${esc(p.name || "Unnamed person")}</span></label>`).join("") || "<p>Add people to the organisation to choose members.</p>"}</div></fieldset>`).join("")}<button type="button" class="button small" data-add-team>Add team</button></div>`;
    sync();
  }
  host.addEventListener("input", (e) => {
    const el = e.target,
      person = people.find(
        (p) => p.id === el.closest("[data-person]")?.dataset.person,
      ),
      team = teams.find(
        (t) => t.id === el.closest("[data-team]")?.dataset.team,
      );
    if (person && el.dataset.personField) {
      person[el.dataset.personField] = ["task_capacity", "capacity"].includes(
        el.dataset.personField,
      )
        ? el.value === ""
          ? null
          : Number(el.value)
        : el.dataset.personField === "time_off"
          ? el.value
              .split(",")
              .map((d) => d.trim())
              .filter(Boolean)
          : el.value;
      if (el.dataset.personField === "name")
        for (const label of host.querySelectorAll(
          `[data-person-name="${person.id}"]`,
        ))
          label.textContent = el.value || "Unnamed person";
      if (el.dataset.personField === "name")
        el.closest("[data-person]").querySelector(
          "[data-person-field=short_name]",
        ).placeholder = letters(el.value);
    }
    if (person && el.dataset.personDay != null) {
      const days = new Set(person.working_days || [1, 2, 3, 4, 5]);
      el.checked
        ? days.add(+el.dataset.personDay)
        : days.delete(+el.dataset.personDay);
      person.working_days = [...days];
    }
    if (team && el.hasAttribute("data-team-name")) team.name = el.value;
    if (team && el.dataset.member)
      team.members = el.checked
        ? [...new Set([...team.members, el.dataset.member])]
        : team.members.filter((id) => id !== el.dataset.member);
    sync();
  });
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-add-person"))
      people.push({ id: newId(), name: "", task_capacity: null });
    else if (b.hasAttribute("data-add-team"))
      teams.push({ id: newId(), name: "", members: [] });
    else if (b.dataset.removePerson) {
      people = people.filter((p) => p.id !== b.dataset.removePerson);
      teams.forEach(
        (t) =>
          (t.members = t.members.filter((id) => id !== b.dataset.removePerson)),
      );
    } else if (b.dataset.removeTeam)
      teams = teams.filter((t) => t.id !== b.dataset.removeTeam);
    else return;
    paint();
    focusOnOpen(
      host.querySelector(
        b.hasAttribute("data-add-person")
          ? ".person-row:last-child input"
          : b.hasAttribute("data-add-team")
            ? "[data-team]:last-of-type [data-team-name]"
            : "[data-add-person]",
      ),
      host.querySelector(b.hasAttribute("data-add-team") ? "[data-add-team]" : "[data-add-person]"),
    );
    // A new row saves once it has a name.
    if (!b.hasAttribute("data-add-person") && !b.hasAttribute("data-add-team"))
      form.elements.people.dispatchEvent(new Event("input", { bubbles: true }));
  });
  paint();
  return () => {
    people = JSON.parse(form.elements.people.value || "[]");
    teams = JSON.parse(form.elements.teams.value || "[]");
    paint();
  };
}
// Settings → People: a switch for each person of the organisation, and a menu that adds a team.
export function projectPeopleHTML(state, esc) {
  const people = state.organisation?.people || [], teams = (state.organisation?.teams || []).filter((t) => t.members.length);
  const selected = projectPeople(state).map((p) => p.id);
  const names = (team) => people.filter((p) => team.members.includes(p.id)).map((p) => p.name).join(", ");
  return `<input type="hidden" name="people" value="${esc(JSON.stringify(selected))}">${settingGroup("", people.map((p) => settingRow(esc(p.name), (at) => settingSwitch(`${at} data-project-person="${esc(p.id)}" ${selected.includes(p.id) ? "checked" : ""}`), { id: `in-project-${esc(p.id)}` })).join("")
    + (teams.length ? settingRow("Add a team's people", (at) => `<select ${at} data-project-team-add><option value="">Choose a team…</option>${teams.map((t) => `<option value="${esc(t.id)}" data-select-description="${esc(names(t))}">${esc(t.name)}</option>`).join("")}</select>`, { hint: "It adds all the people of the team in one step." }) : ""),
    { note: people.length ? "" : `No people yet. Add them in Settings → Details &amp; people.` })}`;
}
export function projectPeopleRows(form, state) {
  const boxes = [...form.querySelectorAll("[data-project-person]")], assignee = form.elements.default_assignee;
  form.addEventListener("change", (e) => {
    if (e.target.matches("[data-project-team-add]")) {
      const team = state.organisation?.teams?.find((t) => t.id === e.target.value);
      for (const box of boxes) box.checked ||= !!team?.members.includes(box.dataset.projectPerson);
      e.target.value = "";
    } else if (!e.target.matches("[data-project-person]")) return;
    const selected = boxes.filter((box) => box.checked).map((box) => box.dataset.projectPerson);
    form.elements.people.value = JSON.stringify(selected);
    // New cards go only to a person of the project.
    for (const option of assignee?.options || []) option.hidden = option.disabled = !!option.value && !selected.includes(option.value);
    if (assignee?.selectedOptions[0]?.disabled) assignee.value = "";
  }, true);
}
// The people of a new project, one checkbox each; a team, chosen from the menu, ticks its members.
export function projectPeopleControls(form, state, esc) {
  let selected = [];
  const host = document.createElement("fieldset");
  host.className = "project-team-settings project-people-settings";
  form.querySelector('[name="organisation"]').closest("label").after(host);
  function paint() {
    const org = state.organisations.find((o) => o.id === form.elements.organisation.value);
    const people = org?.people || [], teams = (org?.teams || []).filter((t) => t.members.length);
    host.innerHTML = `<legend>People</legend><input type="hidden" name="people" value="${esc(JSON.stringify(selected))}"><div class="team-members">${people.map((p) => `<label><input type="checkbox" data-project-person="${esc(p.id)}" ${selected.includes(p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("") || '<p class="field-hint">Add people in Settings → Details &amp; people first.</p>'}</div>${teams.length ? `<label class="field">Add a team's people<select data-project-team-add><option value="">Choose a team…</option>${teams.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} (${people.filter((p) => t.members.includes(p.id)).map((p) => esc(p.name)).join(", ")})</option>`).join("")}</select></label>` : ""}<p class="field-hint">The people who can be assigned cards in this project. Teams are optional groups of people in Settings → Details &amp; people.</p>`;
  }
  const sync = () => (form.elements.people.value = JSON.stringify(selected));
  host.addEventListener("change", (e) => {
    if (e.target.dataset.projectPerson) selected = [...host.querySelectorAll("[data-project-person]:checked")].map((el) => el.dataset.projectPerson);
    else if (e.target.matches("[data-project-team-add]") && e.target.value) {
      const team = state.organisations.find((o) => o.id === form.elements.organisation.value)?.teams?.find((t) => t.id === e.target.value);
      selected = [...new Set([...selected, ...(team?.members || [])])];
      for (const box of host.querySelectorAll("[data-project-person]")) box.checked = selected.includes(box.dataset.projectPerson);
      e.target.value = "";
    } else return;
    sync();
  });
  form.elements.organisation.addEventListener("change", () => {
    selected = [];
    paint();
  });
  paint();
  return () => {
    selected = JSON.parse(form.elements.people.value || "[]");
    paint();
  };
}
