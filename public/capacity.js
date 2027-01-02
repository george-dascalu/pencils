import { taskColorAttributes, taskColorDot } from "./task-colors.js";
import { projectPeople } from "./teams.js";
import { fieldOn } from "./card-fields.js";
import { offlineCopy } from "./offline-copy.js";
import { stepIn } from "./motion.js";
import { viewToolsButton } from "./view-tools.js";
import { configOf } from "./source-join.js";
const DAY = 86400000;
const stamp = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || "")
    ? Date.parse(`${value}T00:00:00Z`)
    : NaN;
const key = (ms) => new Date(ms).toISOString().slice(0, 10);
export function weekStart(value) {
  const date = stamp(value);
  return key(date - ((new Date(date).getUTCDay() + 6) % 7) * DAY);
}
// A person in two organisations has two IDs, and the table has one row for the name.
const worksOn = (config, person, task) => (task.assignee_id && !config.homes ? person.id === task.assignee_id : person.name === task.assignee);
export function capacityData(tasks, people, week, config = { done: ["done"] }) {
  const start = stamp(weekStart(week)),
    end = start + 6 * DAY;
  const make = (p) => ({
    ...p,
    count: 0,
    days: Array(7).fill(0),
    tasks: [],
    unscheduled: [],
    hours: 0,
    unknown: 0,
    hourDays: Array(7).fill(0),
    available: Array.from({ length: 7 }, (_, i) => {
      const days = p.working_days || [1, 2, 3, 4, 5],
        d = start + i * DAY;
      return days.includes(new Date(d).getUTCDay()) &&
        !(p.time_off || []).includes(key(d))
        ? (p.capacity ?? 40) / Math.max(1, days.length)
        : 0;
    }),
  });
  const rows = people.map(make),
    unassigned = make({
      id: "",
      name: "Unassigned / outside project people",
      task_capacity: null,
    }),
    unscheduled = [];
  for (const task of tasks) {
    if (
      task.archived ||
      !task.status ||
      (typeof task.completed === "boolean"
        ? task.completed
        : configOf(config, task).done.includes(task.status))
    )
      continue;
    const row =
      rows.find((p) => worksOn(config, p, task)) || unassigned;
    const a = stamp(task.start || task.due),
      b = stamp(task.due || task.start);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) {
      row.unscheduled.push(task);
      unscheduled.push(task);
      continue;
    }
    if (b < start || a > end) continue;
    row.count++;
    row.tasks.push(task);
    const days = row.working_days || [1, 2, 3, 4, 5],
      span = Math.floor((b - a) / DAY) + 1;
    let workdays = Math.floor(span / 7) * days.length;
    for (let i = 0; i < span % 7; i++)
      if (days.includes(new Date(a + i * DAY).getUTCDay())) workdays++;
    if (!Number.isFinite(task.estimate) || !workdays) row.unknown++;
    else
      for (let i = 0; i < 7; i++) {
        const d = start + i * DAY;
        if (d >= a && d <= b && days.includes(new Date(d).getUTCDay())) {
          row.hourDays[i] += task.estimate / workdays;
          row.hours += task.estimate / workdays;
        }
      }
    row.days = row.days.map(
      (n, i) => n + (start + i * DAY >= a && start + i * DAY <= b ? 1 : 0),
    );
  }
  return { rows, unassigned, unscheduled };
}
export function capacityView(ctx) {
  const { state, esc, renderView } = ctx;
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  let week = weekStart(today()),
    team = "";
  let unit = ctx.storage.get("capacity-unit", "tasks"),
    scope = "project",
    organisationTasks = null,
    loadedAt = null;
  // The organisation's cards may be from an offline copy: back to the project's own, which are live.
  offlineCopy.whenLive(() => {
    organisationTasks = null;
    scope = "project";
  });
  const round = (n) => Math.round(n * 10) / 10;
  const count = (n) => `${n} card${n === 1 ? "" : "s"}`;
  function render(tasks) {
    // Without estimates (T23, T38) Capacity counts tasks; the stored choice waits for them. With no
    // choice yet, a project whose cards have estimates opens in hours: a card count has no limit to be over.
    unit = !fieldOn(state.config, "estimate") ? "tasks"
      : ctx.storage.get("capacity-unit", "") || (state.tasks.some((t) => Number.isFinite(t.estimate)) ? "hours" : "tasks");
    // Teams only narrow the project's people: any team with one of them in it.
    const members = projectPeople(state), teams = (state.organisation?.teams || []).filter((t) =>
      t.members?.some((id) => members.some((p) => p.id === id)),
    );
    if (!teams.some((t) => t.id === team)) team = "";
    const selected = teams.find((t) => t.id === team);
    const people = members.filter(
      (p) => !selected || selected.members.includes(p.id),
    );
    const data = capacityData(
        scope === "organisation" ? organisationTasks || [] : tasks,
        projectPeople(state),
        week,
        state.config,
      ),
      rows = data.rows.filter((p) =>
        people.some((person) => person.id === p.id),
      );
    const links = (list) =>
      list
        .map(
          (t) =>
            `<button type="button" class="capacity-task" data-feature="global-open" data-project="${esc(t.project || state.project.id)}" data-id="${esc(t.id)}"><span>${t.key ? `<span class="card-key">${esc(t.key)}</span> ` : ""}${esc(t.title)}</span><small>${esc(t.project_title || "")} <span class="task-color-badge" ${taskColorAttributes(state, "assignee", t.assignee)}>${esc(t.assignee || "Unassigned")}</span></small></button>`,
        )
        .join("");
    // A redraw keeps an opened list open. Its name holds the week, so another week starts with all closed.
    const opened = new Set([...document.querySelectorAll("#view-content .capacity-work[open]")].map((el) => el.dataset.work));
    const detail = (p, list, title, work = `${week} ${p.id} ${title}`) =>
      `<details class="capacity-work" data-work="${esc(work)}"${opened.has(work) ? " open" : ""}><summary>${count(list.length)}${title ? ` ${title}` : ""}</summary>${links(list)}</details>`;
    const dates = Array.from(
      { length: 7 },
      (_, i) => new Date(stamp(week) + i * DAY),
    );
    const visibleTask = (t) =>
      !selected ||
      people.some((p) => worksOn(state.config, p, t));
    const amount = (p) => (unit === "hours" ? p.hours : p.count),
      limit = (p) =>
        unit === "hours"
          ? p.available.reduce((a, b) => a + b, 0)
          : p.task_capacity,
      limited = (p) => unit === "hours" || Number.isInteger(p.task_capacity),
      over = (p) => limited(p) && amount(p) > limit(p);
    return { controls: `<div class="planning-head"><div class="planning-period"><button class="icon-button" data-feature="capacity-prev" aria-label="Previous week" title="Previous week">${ctx.icon("arrow")}</button><h2>Week of ${dates[0].toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</h2><button class="icon-button" data-feature="capacity-next" aria-label="Next week" title="Next week">${ctx.icon("arrow")}</button></div><div class="planning-options" data-phone-options><button class="button small" data-feature="capacity-today">This week</button><label data-filters-option><span class="control-label">Measure</span> <select id="capacity-unit"><option value="tasks" ${unit === "tasks" ? "selected" : ""}>Card count</option><option value="hours" ${unit === "hours" ? "selected" : ""}>Estimated hours</option></select></label><label data-filters-option="${scope === "project" ? "" : "active"}"><span class="control-label">Scope</span> <select id="capacity-scope"><option value="project" ${scope === "project" ? "selected" : ""}>This project and filters</option><option value="organisation" ${scope === "organisation" ? "selected" : ""}>All organisation projects you can open</option></select></label><label data-filters-option="${team ? "active" : ""}"><span class="control-label">Team</span> <select id="capacity-team"><option value="">Everyone</option>${teams.map((t) => `<option value="${esc(t.id)}" ${t.id === team ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label></div></div>${viewToolsButton(ctx.icon)}`, html: `<section class="capacity-view" aria-label="Team capacity"><p class="field-hint" data-phone-options>${scope === "organisation" ? `This shows the work of this project’s people in all projects of this organisation that you can open. Loaded ${esc(loadedAt || "")}. Project filters do not apply.` : "This project and current filters."} ${unit === "hours" ? "Pencils spreads each estimate evenly across the work days of the card. Time off reduces the available hours. Assigned work on those dates stays visible. Pencils counts unknown estimates separately." : "Each open card counts one time in each week that it is in. Daily counts show active cards."} Set hours, card limits, work days and time off in Settings → Details &amp; people.</p>${!members.length ? '<div class="empty"><h2>Add people to this project</h2><p>Add people in Settings → Details &amp; people, then add them to this project in Settings → People to see their capacity.</p><div class="welcome-actions"><button type="button" class="button" data-action="organisation-settings">Organisation people</button><button type="button" class="button" data-action="settings" data-section="teams">Choose project people</button></div></div>' : `<div class="capacity-summary"><strong>${count(rows.reduce((n, p) => n + p.count, 0))} scheduled</strong><span>${count(rows.reduce((n, p) => n + p.unscheduled.length, 0))} unscheduled</span><span>${rows.filter(over).length} over limit</span></div><div class="table-scroll" data-keep-scroll="capacity-${week}"><table class="capacity-table"><thead><tr><th>Person / work</th>${dates.map((d) => `<th>${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", timeZone: "UTC" })}</th>`).join("")}<th>Week / limit</th><th>Unscheduled</th></tr></thead><tbody>${rows.map((p) => `<tr><th scope="row">${taskColorDot(state, "assignee", p.name)}${esc(p.name)}${detail(p, p.tasks, "scheduled")}</th>${(unit === "hours" ? p.hourDays : p.days).map((n, i) => `<td class="${unit === "hours" && n > p.available[i] ? "capacity-over" : ""}">${round(n) || "—"}${unit === "hours" ? `<small> / ${round(p.available[i])} h</small>` : ""}</td>`).join("")}<td class="${over(p) ? "capacity-over" : ""}"><strong>${round(amount(p))}${limited(p) ? ` / ${round(limit(p))}` : ""} ${unit === "hours" ? "h" : "cards"}</strong>${unit === "hours" && p.unknown ? `<small>${p.unknown} unknown estimate / no work dates</small>` : ""}${limited(p) ? `<progress max="${Math.max(limit(p), amount(p), 1)}" value="${amount(p)}" aria-label="${esc(p.name)} scheduled cards"></progress><small>${over(p) ? `${round(amount(p) - limit(p))} over limit` : `${round(limit(p) - amount(p))} left`}</small>` : "<small>No limit set</small>"}</td><td>${detail(p, p.unscheduled, "unscheduled")}</td></tr>`).join("") || '<tr><td colspan="10">No people in this team. Add members in Settings → Details &amp; people.</td></tr>'}</tbody></table></div>`}<div class="capacity-backlog">${!team && data.unassigned.tasks.length ? `<section><h3>Unassigned / outside project people · ${count(data.unassigned.count)}</h3>${links(data.unassigned.tasks)}</section>` : ""}<section><h3>Unscheduled · ${count(data.unscheduled.filter(visibleTask).length)}</h3><p class="field-hint">Add a start or due date to include this work in the weekly counts.</p>${links(data.unscheduled.filter(visibleTask))}</section></div></section>` };
  }
  document.addEventListener("change", async (e) => {
    if (e.target.id === "capacity-unit") {
      unit = e.target.value;
      ctx.storage.set("capacity-unit", unit);
      renderView(true);
    }
    if (e.target.id === "capacity-scope") {
      const next = e.target.value;
      if (next === "organisation") {
        e.target.disabled = true;
        try {
          const data = await ctx.api("/overview");
          organisationTasks = data.tasks.filter(
            (t) => t.organisation === state.organisation?.id,
          );
          loadedAt = new Date().toLocaleTimeString();
          scope = next;
        } catch (error) {
          ctx.toast(error.message, true);
        }
      } else scope = next;
      renderView(true);
    }
    if (e.target.id === "capacity-team") {
      team = e.target.value;
      renderView(true);
    }
  });
  // Scope and Team count as filters (project-layout.js), so Clear filters resets them; it redraws after.
  document.addEventListener("click", (e) => {
    if (e.target.closest('[data-action="filters-reset"]')) [scope, team] = ["project", ""];
  }, true);
  function click(action) {
    if (!["capacity-prev", "capacity-next", "capacity-today"].includes(action))
      return false;
    week =
      action === "capacity-today"
        ? weekStart(today())
        : key(stamp(week) + (action === "capacity-prev" ? -7 : 7) * DAY);
    renderView(true);
    if (action !== "capacity-today") stepIn(document.querySelector("#view-content > .capacity-view"), action === "capacity-prev" ? -1 : 1);
    return true;
  }
  return { render, click };
}
