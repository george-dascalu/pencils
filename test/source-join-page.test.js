import test from "node:test";
import assert from "node:assert/strict";
import { configOf, projectName, home, cardContext, newCardProject, installSources, joinedConfig, noCards, sourceChoice, sourceOff, switchSource } from "../public/source-join.js";
import { projectPeople, assigneeOptions } from "../public/teams.js";
import { hierarchyError } from "../public/hierarchy-model.js";
import { groupedTaskPatch, compareTaskOrder, orderTasks, reorderTasks } from "../public/task-order-model.js";
import { kanbanDropChanges, kanbanDropError, kanbanLanes } from "../public/kanban-model.js";
import { relationshipChanges } from "../public/task-relationship-model.js";
import { matchesProjectFilters } from "../public/project-filters.js";
import { filterTasks } from "../public/task-filter.js";
import { tableFields, tableFieldKeys, tableResult } from "../public/table-model.js";
import { validQuery } from "../public/query-model.js";
import { preparePaste } from "../public/table-paste.js";
import { capacityData } from "../public/capacity.js";
import { cardTile } from "../public/card-tile.js";

// A garden that shows the cards of a house. Each has a status and a type that the other does not have.
const garden = { title: "Garden", statuses: ["todo", "growing", "done"], types: ["task", "bed"], done: ["done"], fields: [], transitions: { todo: ["growing"], growing: ["done"], done: [] } };
const house = { title: "House", statuses: ["idea", "todo", "built"], types: ["task", "room"], done: ["built"], fields: [], hierarchy: { mode: "enforced", roots: ["room"], children: { room: ["task"], task: [] } } };
const config = joinedConfig(garden, [{ id: "garden", config: garden }, { id: "house", config: house }]);
const ada = { id: "p1", name: "Ada" }, bo = { id: "p2", name: "Bo" }, otherAda = { id: "p3", name: "Ada" };
const page = (off = [], view = "list") => installSources({
  config: garden, view, project: { id: "garden", title: "Garden", people: ["p1"], data_sources: [{ id: "house", show: "open", off }] }, organisation: { id: "org", people: [ada] },
  sources: [{ id: "garden", title: "Garden", organisation: "org", people: [ada], config: garden, write: true }, { id: "house", title: "House", organisation: "other", people: [bo, otherAda], config: house, write: true }],
  tasks: [
    { id: "dig", project: "garden", title: "Dig", status: "todo", type: "task" },
    { id: "kitchen", project: "house", title: "Kitchen", status: "idea", type: "room" },
    { id: "paint", project: "house", title: "Paint", status: "todo", type: "task", parent: "kitchen" },
  ].map((task) => ({ ...task, ...(task.project === "house" && { guest: true }) })),
});
const card = (state, id) => state.tasks.find((task) => task.id === id);

test("a card has the rules, the people and the cards of its own project", () => {
  const state = page(), dig = card(state, "dig"), paint = card(state, "paint");
  assert.deepEqual(configOf(state.config, dig), garden);
  assert.equal(configOf(garden, dig), garden, "an ordinary project has one set of rules");
  assert.equal(projectName(config, "house"), "House");
  assert.equal(home(state, dig).config, garden);
  assert.equal(home(state, dig).project.id, "garden");
  assert.deepEqual(home(state, paint).tasks.map((task) => task.id), ["kitchen", "paint"]);
  assert.deepEqual(projectPeople(home(state, paint)).map((person) => person.name), ["Bo", "Ada"]);
  assert.deepEqual(projectPeople(state).map((person) => person.name), ["Ada", "Bo"], "the view offers the people of all its data sources, each name one time");
  assert.match(assigneeOptions(home(state, paint), "", String), /Bo/);
  assert.equal(home(state, dig), home(state, dig), "one object for a project, so the page can compare it");
});

test("the page of a project with only its own cards stays as it is", () => {
  const state = installSources({ ...page(), sources: null, config: garden }), ctx = { state };
  assert.deepEqual([state.data_sources, state.config, state.tasks.length], [null, garden, 3]);
  assert.equal(home(state, card(state, "dig")), state);
  assert.equal(cardContext(ctx, card(state, "dig")), ctx);
});

test("an editor of a card reads and writes the card's own project, also after a change of the page", () => {
  const state = page(), ctx = cardContext({ state, route: () => "garden", markdown: (text, project) => `${text} ${project}` }, card(state, "paint"));
  assert.equal(ctx.route("attachments"), "/projects/house/attachments");
  assert.equal(ctx.route("tasks", "paint"), "/projects/house/tasks/paint");
  assert.equal(ctx.markdown("text"), "text house");
  ctx.state.tasks = [...ctx.state.tasks, { id: "new", project: "house" }];
  assert.deepEqual(state.tasks.map((task) => task.id).sort(), ["dig", "kitchen", "new", "paint"], "a new card comes into the page, and no other card goes");
  ctx.state.dirty = true;
  assert.equal(state.dirty, true, "the page knows what an editor says about itself");
  state.sources = null; state.project = { id: "elsewhere" };
  assert.equal(ctx.state.project.id, "elsewhere", "an editor sees that another project is open");
});

test("a move follows the rules of the card's own project", () => {
  const state = page(), { tasks } = state;
  assert.match(kanbanDropError(config, card(state, "dig"), { status: "idea" }, tasks), /has no move/, "the garden has no Idea");
  assert.equal(kanbanDropError(config, card(state, "dig"), { status: "growing" }, tasks), "");
  assert.match(kanbanDropError(config, card(state, "dig"), { status: "done" }, tasks), /has no move/, "the garden goes from To do to Growing first");
  assert.throws(() => groupedTaskPatch(config, tasks, "dig", "status", "built"), /has no move/);
  assert.throws(() => groupedTaskPatch(config, tasks, "dig", "type", "room"), /type/);
  assert.match(hierarchyError(config, { ...card(state, "paint"), parent: null }, null), /must have a parent of a correct type/);
  assert.equal(hierarchyError(config, card(state, "dig"), null), "");
});

test("a card stays in its project: no drag and no relation takes it to another one", () => {
  const state = page(), { tasks } = state, dig = card(state, "dig");
  assert.deepEqual(kanbanLanes(tasks, "project", config).map(([id, cards]) => [id, cards.length]), [["garden", 1], ["house", 2]], "the lanes have the order of the data sources");
  const changes = kanbanDropChanges(dig, "todo", "project", "house");
  assert.match(kanbanDropError(config, dig, changes, tasks), /stays in its project/);
  assert.throws(() => groupedTaskPatch(config, tasks, "dig", "project", "house"), /stays in its project/);
  assert.throws(() => relationshipChanges(tasks, config, "dig", "blocked-by", "kitchen"), /same project/);
  assert.deepEqual(relationshipChanges(tasks, config, "paint", "blocked-by", "kitchen"), [{ id: "paint", changes: { dependencies: ["kitchen"] } }]);
});

test("a view can filter, sort and show its cards by data source", () => {
  const { tasks } = page();
  assert.deepEqual(tasks.filter((task) => matchesProjectFilters(task, { project: "garden" }, { config })).map((task) => task.id), ["dig"]);
  assert.deepEqual(filterTasks(tasks, { sort: "project", config, statuses: config.statuses }).map((task) => task.id), ["dig", "kitchen", "paint"]);
  assert.ok(tableFields(config).some((field) => field.key === "project"));
  assert.ok(!tableFields(garden).some((field) => field.key === "project"), "an ordinary project has no such column");
  assert.match("project", tableFieldKeys);
  assert.ok(validQuery({ match: "all", rules: [{ field: "project", op: "eq", value: "garden" }] }), "the filters of the Table know the project");
});

test("a new card goes to the open project, or to one that has its status, its type or its person", () => {
  const state = page();
  assert.equal(newCardProject(state), "garden");
  assert.equal(newCardProject(state, { status: "idea" }), "house", "the garden has no Idea");
  assert.equal(newCardProject(state, { type: "room", status: "todo" }), "house");
  assert.equal(newCardProject(state, { assignee: "Bo" }), "house");
  assert.equal(newCardProject(state, { type: "nothing" }), "garden");
  assert.equal(newCardProject(state, { parent: "paint" }), "house", "a child stays in the project of its parent");
  assert.equal(newCardProject(state, { project: "house", status: "growing" }), "house", "the person chose this one");
  state.extraFilters = { project: "house" };
  assert.equal(newCardProject(state), "house", "the person looks at this one");
  state.sources = state.sources.map((one) => ({ ...one, write: one.id === "garden" }));
  assert.equal(newCardProject(state), "garden", "no right to change the house");
  assert.equal(newCardProject(state, { parent: "paint" }), "");
});
test("each view has its own choice of the data sources, and a change in one view keeps the cards that it does not show", () => {
  const state = page(["kanban"]), shown = (view) => { state.view = view; return [state.data_sources?.map((one) => one.id) ?? null, state.tasks.map((task) => task.id)]; };
  assert.deepEqual(shown("list"), [["garden", "house"], ["dig", "kitchen", "paint"]]);
  assert.deepEqual(state.config.statuses, ["todo", "growing", "done", "idea", "built"]);
  assert.equal(state.tasks, state.tasks, "the same list while nothing changes");
  assert.equal(state.config, state.config);
  for (const view of ["kanban", "board", "documents", "overview", "settings"]) assert.deepEqual(shown(view), [null, ["dig"]], view);
  assert.equal(state.config, garden);
  state.tasks = [...state.tasks, { id: "sow", project: "garden" }];
  assert.deepEqual(shown("list")[1].sort(), ["dig", "kitchen", "paint", "sow"]);
  assert.equal(home(state, card(state, "paint")).config, house);
  state.project = { ...state.project, data_sources: [{ id: "garden", off: ["list"] }, { id: "house", off: [] }] };
  assert.deepEqual(shown("list"), [["house"], ["kitchen", "paint"]]);
  assert.equal(newCardProject(state), "house", "a new card shows in the view where the person makes it");
  state.project = { ...state.project, data_sources: [{ id: "garden", off: ["list"] }, { id: "house", off: ["list"] }] };
  assert.deepEqual(shown("list"), [[], []]);
  assert.match(noCards(state)[1], /are off in this view/);
});
test("the own cards show in each view while the project has no other data source that the person can open", () => {
  const state = page(["list"]), { sources } = state;
  state.project = { ...state.project, data_sources: [{ id: "garden", off: ["list"] }] };
  for (const list of [sources.slice(0, 1), null]) {
    state.sources = list;
    assert.deepEqual([state.tasks.map((task) => task.id).filter((id) => id === "dig"), sourceOff(state.project, "garden", "list")], [["dig"], false], "no menu could turn them on again");
  }
});
test("the rules of a view are those of its sources together, and the project's own settings decide what the page shows", () => {
  const field = (id, type, options) => ({ id, name: id, type, ...(options && { options }) });
  const one = { ...garden, off: ["estimate"], views_off: ["tree"], status_labels: { todo: "Next" }, tags: [{ name: "green" }], fields: [field("size", "select", ["S"]), field("cost", "number")] };
  const two = { ...house, off: ["priority"], status_labels: { todo: "Open", idea: "Idea" }, tags: [{ name: "green", color: "#111111" }, { name: "red" }], fields: [field("size", "select", ["S", "L"]), field("cost", "text")] };
  const both = joinedConfig(one, [{ id: "a", config: one }, { id: "b", config: two }]);
  assert.deepEqual([both.off, both.views_off], [["estimate"], ["tree"]]);
  assert.deepEqual(both.status_labels, { todo: "Next", idea: "Idea" }, "the first source gives a name that both have");
  assert.deepEqual(both.tags, [{ name: "green" }, { name: "red" }]);
  assert.deepEqual(both.fields.map(({ id, options }) => [id, options]), [["size", ["S", "L"]]], "a field that two sources read in two ways shows in neither");
  assert.deepEqual(joinedConfig(one, [{ id: "a", config: { ...one, statuses: ["todo", "x"], done: [] } }, { id: "b", config: { ...two, statuses: ["x"], done: ["x"] } }]).done, [], "an open card is never shown as done");
});
test("the manual order is that of the own cards; the cards of other sources come after them and get no place", () => {
  const tasks = [{ id: "b", order: 2 }, { id: "x", project: "house", guest: true, created: "2027-01-02" }, { id: "a", order: 1 }, { id: "y", project: "house", guest: true, created: "2027-01-01" }];
  assert.deepEqual([...tasks].sort(compareTaskOrder).map((task) => task.id), ["a", "b", "y", "x"]);
  assert.deepEqual(filterTasks(tasks, { sort: "order", statuses: [] }).map((task) => task.id), ["a", "b", "y", "x"]);
  assert.deepEqual(orderTasks(tasks, ["b", "x", "a"]).map((change) => change.id), ["b"], "one own card moves, and the card of the house does not");
  assert.deepEqual(reorderTasks(tasks, ["a", "b", "y", "x"], "x", "a"), []);
  assert.deepEqual(reorderTasks(tasks, ["a", "b", "y", "x"], "a", "x"), [], "nor does an own card get a place among them");
});

// A data source that shows its open cards leaves the done parent and the done blocker of a card out of the page.
test("a paste and a move accept a card whose parent is not on the page", () => {
  const state = page(), paint = card(state, "paint"), tasks = state.tasks.filter((task) => task.id !== "kitchen");
  const mapping = ["title"];
  assert.deepEqual(preparePaste("Paint the door", [paint], mapping, config, tasks).errors, []);
  assert.match(preparePaste("elsewhere", [paint], ["parent"], config, tasks).errors.join(), /parent must be a card ID/, "a new parent must be on the page");
  assert.match(preparePaste("Paint the door", [paint], mapping, house, tasks).errors.join(), /parent must be a card ID/, "an ordinary project has all its cards");
  assert.equal(hierarchyError(config, paint, null), "", "the server knows the parent");
  assert.match(hierarchyError(house, paint, null), /must have a parent of a correct type/);
});
test("the filter Blocked leaves out a card whose blocker is done and not on the page", () => {
  const { tasks } = page(), blocked = (dependencies) => matchesProjectFilters({ ...tasks[0], dependencies }, { blocked: true }, { config, taskById: (id) => tasks.find((task) => task.id === id) || null });
  assert.equal(blocked(["gone"]), false);
  assert.equal(blocked(["gone", "paint"]), true);
});
test("a card is done by the rules of its own project", () => {
  // "built" is done in the house only, and "todo" is the last step of the garden.
  const rules = { ...config, homes: { garden: { ...garden, done: ["todo"] }, house } }, { tasks } = page(), [dig, , paint] = tasks;
  assert.match(cardTile(rules, dig, "article", "kanban-card", "", ""), /card-done/);
  assert.doesNotMatch(cardTile(rules, paint, "article", "kanban-card", "", ""), /card-done/);
  const late = tasks.map((task) => ({ ...task, due: "2020-01-02" })), find = { match: "all", rules: [{ field: "due", op: "overdue", value: "" }] };
  const table = (preferences) => tableResult(late, { filters: [], sorts: [], groups: [], ...preferences }, rules, late, { today: "2026-11-02" });
  assert.deepEqual(table({ query: find }).tasks.map((task) => task.id).sort(), ["kitchen", "paint"]);
  assert.deepEqual([...table({ groups: ["project"] }).summaries.values()].map((group) => group.done).sort(), [0, 1]);
});
test("Capacity puts the work of a person with two IDs in one row", () => {
  const people = [{ id: "p1", name: "Ada" }], work = [{ id: "a", assignee: "Ada", assignee_id: "p1" }, { id: "b", assignee: "Ada", assignee_id: "p3" }].map((task) => ({ ...task, status: "todo", due: "2026-11-02", estimate: 1 }));
  const rows = capacityData(work, people, "2026-11-02", config).rows;
  assert.deepEqual(rows[0].tasks.map((task) => task.id), ["a", "b"]);
});

test("a switch changes the choice of one view, and the other views and sources keep theirs", () => {
  const project = { id: "week", data_sources: [{ id: "garden", show: "open", off: ["list"] }, { id: "ds-1" }] }, then = (...changes) => changes.reduce((one, change) => ({ ...one, data_sources: switchSource(one, ...change) }), project).data_sources;
  assert.deepEqual(then(["garden", "kanban", false]), [{ id: "garden", show: "open", off: ["list", "kanban"] }, { id: "ds-1" }]);
  assert.deepEqual(then(["garden", "list", true]), [{ id: "garden", show: "open" }, { id: "ds-1" }], "nothing stays of a choice that is undone");
  assert.deepEqual(then(["week", "kanban", false]), [{ id: "week", off: ["kanban"] }, ...project.data_sources], "the project is in its own list only while its cards are off in a view");
  assert.deepEqual(then(["week", "kanban", false], ["week", "kanban", true]), project.data_sources);
  assert.deepEqual(then(["ds-1", "list", false], ["ds-1", "list", false]).at(-1), { id: "ds-1", off: ["list"] });
  assert.deepEqual([sourceOff(project, "garden", "list"), sourceOff(project, "garden", "kanban"), sourceOff(project, "week", "list"), sourceOff({}, "x", "list")], [true, false, false, false]);
});

// The form of a project shows neither the views where a source is off, nor a source that the person cannot see.
test("the choice in the settings keeps what the form does not show", () => {
  const form = (...rows) => ({ querySelectorAll: () => rows.map(([id, value]) => ({ dataset: { sourceChoice: id }, ...(typeof value === "boolean" ? { type: "checkbox", checked: value } : { type: "select-one", value }) })) });
  const old = [{ id: "week", off: ["list"] }, { id: "garden", show: "open", off: ["kanban"] }, { id: "house", show: "all" }, { id: "ds-1" }];
  assert.deepEqual(sourceChoice(form(["garden", "all"], ["house", ""], ["shed", "open"], ["ds-1", true], ["ds-2", true], ["ds-3", false]), old), [{ id: "week", off: ["list"] }, { id: "garden", show: "all", off: ["kanban"] }, { id: "ds-1" }, { id: "shed", show: "open" }, { id: "ds-2" }]);
  assert.deepEqual(sourceChoice(form(["garden", ""], ["ds-1", false])), []);
});
