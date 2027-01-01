import test from "node:test";
import assert from "node:assert/strict";
import { configOf, projectName, home, cardContext, newCardProject } from "../public/saved-views.js";
import { projectPeople, assigneeOptions } from "../public/teams.js";
import { hierarchyError } from "../public/hierarchy-model.js";
import { groupedTaskPatch } from "../public/task-order-model.js";
import { kanbanDropChanges, kanbanDropError, kanbanLanes } from "../public/kanban-model.js";
import { relationshipChanges } from "../public/task-relationship-model.js";
import { matchesProjectFilters } from "../public/project-filters.js";
import { filterTasks } from "../public/task-filter.js";
import { tableFields, tableFieldKeys, tableResult } from "../public/table-model.js";
import { validQuery } from "../public/query-model.js";
import { preparePaste } from "../public/table-paste.js";
import { capacityData } from "../public/capacity.js";
import { cardTile } from "../public/card-tile.js";

// A garden and a house in one saved view. Each has a status and a type that the other does not have.
const garden = { title: "Garden", statuses: ["todo", "growing", "done"], types: ["task", "bed"], done: ["done"], fields: [], transitions: { todo: ["growing"], growing: ["done"], done: [] } };
const house = { title: "House", statuses: ["idea", "todo", "built"], types: ["task", "room"], done: ["built"], fields: [], hierarchy: { mode: "enforced", roots: ["room"], children: { room: ["task"], task: [] } } };
const config = { statuses: ["todo", "growing", "done", "idea", "built"], types: ["task", "bed", "room"], done: ["done", "built"], fields: [], homes: { garden, house } };
const ada = { id: "p1", name: "Ada" }, bo = { id: "p2", name: "Bo" }, otherAda = { id: "p3", name: "Ada" };
const page = () => ({
  config, project: { id: "saved-view", title: "Weekend", saved_view: {} }, organisation: { id: "org", people: [ada] },
  data_sources: [{ id: "garden", title: "Garden", organisation: "org", people: [ada] }, { id: "house", title: "House", organisation: "other", people: [bo, otherAda] }],
  tasks: [
    { id: "dig", project: "garden", title: "Dig", status: "todo", type: "task" },
    { id: "kitchen", project: "house", title: "Kitchen", status: "idea", type: "room" },
    { id: "paint", project: "house", title: "Paint", status: "todo", type: "task", parent: "kitchen" },
  ],
});
const card = (state, id) => state.tasks.find((task) => task.id === id);

test("a card in a saved view has the rules, the people and the cards of its own project", () => {
  const state = page(), dig = card(state, "dig"), paint = card(state, "paint");
  assert.equal(configOf(config, dig), garden);
  assert.equal(configOf(garden, dig), garden, "an ordinary project has one set of rules");
  assert.equal(projectName(config, "house"), "House");
  assert.equal(home(state, dig).config, garden);
  assert.equal(home(state, dig).project.id, "garden");
  assert.deepEqual(home(state, paint).tasks.map((task) => task.id), ["kitchen", "paint"]);
  assert.deepEqual(projectPeople(home(state, paint)).map((person) => person.name), ["Bo", "Ada"]);
  assert.deepEqual(projectPeople(state).map((person) => person.name), ["Ada", "Bo"], "the page offers the people of all data sources, each name one time");
  assert.match(assigneeOptions(home(state, paint), "", String), /Bo/);
  assert.equal(home(state, dig), home(state, dig), "one object for a project, so the page can compare it");
});

test("the page of an ordinary project stays as it is", () => {
  const state = { ...page(), data_sources: null, config: garden }, ctx = { state };
  assert.equal(home(state, card(state, "dig")), state);
  assert.equal(cardContext(ctx, card(state, "dig")), ctx);
});

test("an editor of a card reads and writes the card's own project, also after a change of the page", () => {
  const state = page(), ctx = cardContext({ state, route: () => "saved-view", markdown: (text, project) => `${text} ${project}` }, card(state, "paint"));
  assert.equal(ctx.route("attachments"), "/projects/house/attachments");
  assert.equal(ctx.route("tasks", "paint"), "/projects/house/tasks/paint");
  assert.equal(ctx.markdown("text"), "text house");
  ctx.state.tasks = [...ctx.state.tasks, { id: "new", project: "house" }];
  assert.deepEqual(state.tasks.map((task) => task.id).sort(), ["dig", "kitchen", "new", "paint"], "a new card comes into the page, and no other card goes");
  state.data_sources = null; state.project = { id: "elsewhere" };
  assert.equal(ctx.state.project.id, "elsewhere", "an editor sees that another project is open");
});

test("a move follows the rules of the card's own project", () => {
  const state = page(), { tasks } = state;
  assert.match(kanbanDropError(config, card(state, "dig"), { status: "idea" }, tasks), /does not allow/, "the garden has no Idea");
  assert.equal(kanbanDropError(config, card(state, "dig"), { status: "growing" }, tasks), "");
  assert.match(kanbanDropError(config, card(state, "dig"), { status: "done" }, tasks), /does not allow/, "the garden goes from To do to Growing first");
  assert.throws(() => groupedTaskPatch(config, tasks, "dig", "status", "built"), /does not allow/);
  assert.throws(() => groupedTaskPatch(config, tasks, "dig", "type", "room"), /type/);
  assert.match(hierarchyError(config, { ...card(state, "paint"), parent: null }, null), /requires an allowed parent/);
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

test("a saved view can filter, sort and show its cards by project", () => {
  const { tasks } = page();
  assert.deepEqual(tasks.filter((task) => matchesProjectFilters(task, { project: "garden" }, { config })).map((task) => task.id), ["dig"]);
  assert.deepEqual(filterTasks(tasks, { sort: "project", config, statuses: config.statuses }).map((task) => task.id), ["dig", "kitchen", "paint"]);
  assert.ok(tableFields(config).some((field) => field.key === "project"));
  assert.ok(!tableFields(garden).some((field) => field.key === "project"), "an ordinary project has no such column");
  assert.match("project", tableFieldKeys);
  assert.ok(validQuery({ match: "all", rules: [{ field: "project", op: "eq", value: "garden" }] }), "the filters of the Table know the project");
});

test("a new card goes to a project that has its status", () => {
  const state = { ...page(), project: { saved_view: { new_cards: "house" } } };
  state.data_sources = state.data_sources.map((dataSource) => ({ ...dataSource, write: true }));
  assert.equal(newCardProject(state), "house");
  assert.equal(newCardProject(state, { status: "growing" }), "garden", "the house has no Growing");
  assert.equal(newCardProject(state, { parent: "dig" }), "garden", "a child stays in the project of its parent");
  assert.equal(newCardProject(state, { project: "garden", status: "idea" }), "garden", "the person chose this one");
  state.data_sources[1].write = false;
  assert.equal(newCardProject(state), "garden", "no right to change the house");
  assert.equal(newCardProject({ ...state, data_sources: [] }), "");
});

// A data source that shows its open cards leaves the done parent and the done blocker of a card out of the page.
test("a paste and a move accept a card whose parent is not on the page", () => {
  const state = page(), paint = card(state, "paint"), tasks = state.tasks.filter((task) => task.id !== "kitchen");
  const mapping = ["title"];
  assert.deepEqual(preparePaste("Paint the door", [paint], mapping, config, tasks).errors, []);
  assert.match(preparePaste("elsewhere", [paint], ["parent"], config, tasks).errors.join(), /parent must be a card ID/, "a new parent must be on the page");
  assert.match(preparePaste("Paint the door", [paint], mapping, house, tasks).errors.join(), /parent must be a card ID/, "an ordinary project has all its cards");
  assert.equal(hierarchyError(config, paint, null), "", "the server knows the parent");
  assert.match(hierarchyError(house, paint, null), /requires an allowed parent/);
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
test("a new card goes to a project that has its type and its person", () => {
  const state = { ...page(), project: { saved_view: { new_cards: "garden" } } };
  state.data_sources = state.data_sources.map((dataSource) => ({ ...dataSource, write: true }));
  assert.equal(newCardProject(state, { type: "room", status: "todo" }), "house");
  assert.equal(newCardProject(state, { assignee: "Bo" }), "house");
  assert.equal(newCardProject(state, { type: "nothing" }), "garden");
});
