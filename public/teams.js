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
  // A saved view has the people of all its data sources, each name one time.
  if (state.data_sources) return state.data_sources.flatMap((dataSource) => dataSource.people).filter((person, i, all) => all.findIndex((other) => other.name === person.name) === i);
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
const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
// The people and the teams of an organisation: a row each, which opens on its fields.
export function organisationTeams(form, organisation, esc, icon) {
  let people = structuredClone(organisation?.people || []),
    teams = structuredClone(organisation?.teams || []);
  const opened = new Set();
  const host = document.createElement("section");
  host.className = "directory";
  form.querySelector(".dialog-body").append(host);
  function sync() {
    form.elements.people.value = JSON.stringify(people);
    form.elements.teams.value = JSON.stringify(teams);
  }
  const cell = (label, text) => `<span>${text ? `<span class="sr-only">${label}: </span>${esc(text)}` : ""}</span>`;
  const personHead = (p) =>
    `<strong>${esc(p.name || "No name yet")}</strong>${cell("Short name", p.short_name || letters(p.name))}${cell("Hours a week", String(p.capacity ?? 40))}${cell("Teams", teams.filter((t) => t.members.includes(p.id)).map((t) => t.name).join(", "))}${icon("chevron")}`;
  const teamHead = (t) => {
    const count = people.filter((p) => t.members.includes(p.id)).length;
    return `<strong>${esc(t.name || "No name yet")}</strong><span>${count} ${count === 1 ? "person" : "people"}</span>${icon("chevron")}`;
  };
  const row = (kind, id, head, fields) =>
    `<details class="directory-row" data-${kind}="${esc(id)}" ${opened.has(id) ? "open" : ""}><summary>${head}</summary><div class="directory-fields">${fields}</div></details>`;
  function personFields(p) {
    const name = esc(p.name), at = (field) => ({ id: `person-${esc(p.id)}-${field}` });
    return settingRow("Name", (a) => `<input ${a} aria-label="Person name" data-person-field="name" value="${name}" placeholder="Name" maxlength="100" required>`, { ...at("name"), wide: true })
      + settingRow("Short name", (a) => `<input ${a} aria-label="Short name for ${name}" data-person-field="short_name" maxlength="3" placeholder="${esc(letters(p.name))}" value="${esc(p.short_name || "")}">`, { ...at("short"), hint: "3 letters at most, for small places." })
      + settingRow("Cards / week", (a) => `<input ${a} aria-label="Weekly card limit for ${name}" data-person-field="task_capacity" type="number" min="0" max="10000" step="1" value="${p.task_capacity ?? ""}">`, { ...at("cards"), hint: "Empty means no limit." })
      + settingRow("Hours / week", (a) => `<input ${a} aria-label="Weekly hours for ${name}" data-person-field="capacity" type="number" min="0" max="168" step="any" value="${p.capacity ?? 40}">`, { ...at("hours"), hint: "The working days share them." })
      + settingRow("Working days", `<div class="directory-choices" role="group" aria-label="Working days of ${name}">${DAYS.map(([d, day]) => `<label><input type="checkbox" data-person-day="${d}" ${(p.working_days || [1, 2, 3, 4, 5]).includes(d) ? "checked" : ""}>${day}</label>`).join("")}</div>`, { wide: true })
      + settingRow("Time off", (a) => `<input ${a} data-person-field="time_off" placeholder="2026-12-24, 2026-12-25" value="${esc((p.time_off || []).join(", "))}">`, { ...at("off"), wide: true, hint: "Dates as YYYY-MM-DD, with a comma between them." })
      + `<button type="button" class="button danger setting-add" data-remove-person="${esc(p.id)}" aria-label="Delete ${name}">${icon("trash")}Delete this person</button>`;
  }
  const teamFields = (t) =>
    settingRow("Name", (a) => `<input ${a} aria-label="Team name" data-team-name value="${esc(t.name)}" placeholder="Team name" maxlength="100" required>`, { id: `team-${esc(t.id)}-name`, wide: true })
    + settingRow("People", `<div class="directory-choices" role="group" aria-label="People of ${esc(t.name)}">${people.map((p) => `<label><input type="checkbox" data-member="${esc(p.id)}" ${t.members.includes(p.id) ? "checked" : ""}><span data-person-name="${esc(p.id)}">${esc(p.name || "No name yet")}</span></label>`).join("") || "Add people to the organisation first."}</div>`, { wide: true })
    + `<button type="button" class="button danger setting-add" data-remove-team="${esc(t.id)}" aria-label="Delete the team ${esc(t.name)}">${icon("trash")}Delete this team</button>`;
  function paint() {
    host.innerHTML = `<input type="hidden" name="people"><input type="hidden" name="teams">${settingGroup("People",
      (people.length ? '<div class="directory-head" aria-hidden="true"><span>Name</span><span>Short name</span><span>Hours / week</span><span>Teams</span></div>' : "") + people.map((p) => row("person", p.id, personHead(p), personFields(p))).join("")
      + `<button type="button" class="button setting-add" data-add-person>${icon("plus")}Add a person</button>`, { note: "People need no account. A person can be in more than one team.", id: `people-${form.dataset.id}` })}${settingGroup("Teams",
      teams.map((t) => row("team", t.id, teamHead(t), teamFields(t))).join("") + `<button type="button" class="button setting-add" data-add-team>${icon("plus")}Add a team</button>`, { note: "In Settings → People, a team adds all its people to a project in one step.", id: `teams-${form.dataset.id}` })}`;
    sync();
  }
  // What the rows say, without a rebuild: the field in use stays.
  function heads() {
    for (const el of host.querySelectorAll("[data-person]")) el.firstElementChild.innerHTML = personHead(people.find((p) => p.id === el.dataset.person));
    for (const el of host.querySelectorAll("[data-team]")) el.firstElementChild.innerHTML = teamHead(teams.find((t) => t.id === el.dataset.team));
  }
  // A toggle event does not bubble.
  host.addEventListener("toggle", (e) => {
    const id = e.target.dataset.person || e.target.dataset.team;
    if (id) opened[e.target.open ? "add" : "delete"](id);
  }, true);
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
          label.textContent = el.value || "No name yet";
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
    heads();
    sync();
  });
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const add = b.hasAttribute("data-add-person") ? "person" : b.hasAttribute("data-add-team") ? "team" : "";
    const id = newId();
    if (add) opened.add(id);
    if (add === "person") people.push({ id, name: "", task_capacity: null });
    else if (add === "team") teams.push({ id, name: "", members: [] });
    else if (b.dataset.removePerson) {
      people = people.filter((p) => p.id !== b.dataset.removePerson);
      for (const t of teams) t.members = t.members.filter((member) => member !== b.dataset.removePerson);
    } else if (b.dataset.removeTeam)
      teams = teams.filter((t) => t.id !== b.dataset.removeTeam);
    else return;
    paint();
    const button = host.querySelector(add === "team" || b.dataset.removeTeam ? "[data-add-team]" : "[data-add-person]");
    if (add) focusOnOpen(host.querySelector(`[data-${add}="${id}"] input`), button);
    else button.focus({ preventScroll: true });
    // A new row saves once it has a name.
    if (!add)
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
