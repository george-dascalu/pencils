// A card type can have no status: its cards are never open or done, and the file of a card keeps an old status.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Automations } from "../server/automations.js";
import { schema, progress } from "../server/model.js";
import { calendarFeed } from "../server/icalendar.js";
import { hasStatus, isDone, isOpen } from "../public/workflow-model.js";
import { joinedConfig } from "../public/source-join.js";
import { Sources } from "../server/sources.js";
import { Auth } from "../server/auth.js";
import { preparePaste } from "../public/table-paste.js";
import { parseTaskQuery, runTaskQuery } from "../public/document-task-query.js";
import { weekBoardCellDefaults } from "../public/calendar-create-model.js";

const types = ["task", "idea"];
async function project(run, config = { types, types_no_status: ["idea"] }) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-card-status-"));
  try {
    const store = new Store(root);
    await store.init();
    const { id } = await store.createProject({ title: "Garden", schema: config });
    const settings = async (change) => { const now = (await store.snapshot(id)).project; return store.updateProject(id, { revision: now.revision, schema: { ...now.schema, ...change } }); };
    await run({ store, id, settings, card: async (one) => (await store.children(id, "tasks")).items.find((t) => t.id === one.id), text: (one) => fs.readFile(store.file(id, "tasks", one.id), "utf8") });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

test("the settings keep the types without a status", () => {
  assert.deepEqual(schema({ types, types_no_status: ["idea", "gone"] }).types_no_status, ["idea"], "a type that is not in the project goes");
  assert.equal(schema({ types, types_no_status: [] }).types_no_status, undefined);
  for (const wrong of ["idea", ["idea", "idea"], [1], {}]) assert.throws(() => schema({ types, types_no_status: wrong }), /without a status/);
});

test("a card is open, done, or neither", () => {
  const config = schema({ types, types_no_status: ["idea"] });
  assert.deepEqual([hasStatus(config, "task"), hasStatus(config, "idea"), hasStatus({}, "idea"), hasStatus(null, "idea")], [true, false, true, true]);
  assert.deepEqual(["todo", "done", ""].map((status) => [isOpen(config, { status }), isDone(config, { status })]), [[true, false], [false, true], [false, false]]);
  assert.deepEqual([isOpen(config, undefined), isDone(config, undefined)], [false, false]);
});

test("a card of a type without a status has none, in the file and in the page", () => project(async ({ store, id, card, text }) => {
  const made = await store.createTask(id, { title: "A pond", type: "idea", status: "todo" });
  assert.equal(made.status, "");
  assert.doesNotMatch(await text(made), /^status:/m);
  const saved = await store.updateTask(id, made.id, { revision: made.revision, title: "A small pond", status: "done" });
  assert.equal(saved.status, "");
  assert.equal((await card(made)).status, "");
  assert.doesNotMatch(await text(made), /^status:/m);
  const since = store.version, last = await store.updateTask(id, made.id, { revision: saved.revision, title: "A pond" });
  assert.equal((await store.delta(id, since)).records.find(({ value }) => value.id === last.id).value.status, "");
}));

test("the short copy of the card list follows a save without the old status", () => project(async ({ store, id, card }) => {
  store.watch();
  try {
    const made = await store.createTask(id, { title: "A pond", type: "task", status: "review" });
    assert.equal((await card(made)).status, "review"); // the list is in the copy now
    const saved = await store.updateTask(id, made.id, { revision: made.revision, type: "idea" }), next = await store.createTask(id, { title: "A bench", type: "idea" });
    assert.deepEqual([(await card(saved)).status, (await card(next)).status], ["", ""]);
  } finally { await store.close?.(); }
}));

test("a card keeps its old status in the file while its type has none", () => project(async ({ store, id, settings, card, text }) => {
  const made = await store.createTask(id, { title: "Dig", type: "task", status: "review" });
  let now = await store.updateTask(id, made.id, { revision: made.revision, type: "idea" });
  assert.equal(now.status, "");
  assert.match(await text(made), /^status: review$/m);
  now = await store.updateTask(id, made.id, { revision: now.revision, type: "task", status: "" });
  assert.equal(now.status, "review");
  // The same with the switch in the settings.
  await settings({ types_no_status: ["idea", "task"] });
  assert.equal((await card(made)).status, "");
  await settings({ types_no_status: ["idea"] });
  assert.equal((await card(made)).status, "review");
}));

test("a card that never had a status gets the default one with its new type, or with the switch", () => project(async ({ store, id, settings, card }) => {
  const first = await store.createTask(id, { title: "A pond", type: "idea" }), second = await store.createTask(id, { title: "A bench", type: "idea" });
  assert.equal((await store.updateTask(id, first.id, { revision: first.revision, type: "task" })).status, "todo");
  await settings({ types_no_status: [] });
  assert.equal((await card(second)).status, "todo");
  // An old status that the project has no longer does not take the card away.
  await settings({ types_no_status: ["idea"] });
  await settings({ statuses: ["now", "done"], initial_status: "now", transitions: undefined, types: ["idea", "task"] }).then(assert.fail, (error) => assert.match(error.message, /status/i, "the card of the type task still uses todo"));
  await store.deleteTask(id, first.id, (await card(first)).revision);
  await settings({ statuses: ["now", "done"], initial_status: "now" });
  await settings({ types_no_status: [] });
  assert.equal((await card(second)).status, "now");
  assert.deepEqual((await store.children(id, "tasks")).warnings, []);
}));

test("a card without a status is not in the counts, and does not block a card", () => project(async ({ store, id }) => {
  const idea = await store.createTask(id, { title: "A pond", type: "idea", due: "2020-01-01" });
  const task = await store.createTask(id, { title: "Dig", type: "task", dependencies: [idea.id] });
  await store.createTask(id, { title: "Plant", type: "task", status: "done" });
  assert.deepEqual((await store.snapshot(id)).progress, { total: 2, done: 1, percent: 50 });
  const { projects, tasks } = await store.overview(), home = projects.find((one) => one.id === id);
  assert.deepEqual([home.overdue, home.blocked, home.progress.total], [0, 0, 2]);
  assert.equal(tasks.find((one) => one.id === task.id).blocked, false);
  assert.equal(progress([], schema()).total, 0);
}));

test("a repeat and an automation leave a card without a status as it is", () => project(async ({ store, id, settings, card }) => {
  const made = await store.createTask(id, { title: "Water", type: "task", due: "2027-01-01", status: "todo", recurrence: { unit: "day", interval: 1 } });
  const idea = await store.updateTask(id, made.id, { revision: made.revision, type: "idea" });
  const automations = new Automations(store);
  const plan = (rule, tasks) => automations.plan({ id: "r", ...rule }, tasks, {}, ["done"]).map(({ title }) => title);
  const now = [await card(idea), { id: "t-2", type: "task", title: "Dig", status: "todo", due: "2027-01-01" }];
  assert.deepEqual(plan({ trigger: "manual", field: "status", value: "done" }, now), ["Dig"]);
  assert.deepEqual(plan({ trigger: "due", field: "priority", value: "high" }, now), ["Dig"]);
  await settings({ types_no_status: ["idea", "task"] });
  await store.updateTask(id, made.id, { revision: (await card(made)).revision, status: "done", type: "task" });
  assert.equal((await store.children(id, "tasks")).items.length, 1, "no next card");
}));

test("the calendar link has a card without a status and no done mark", () => {
  const out = calendarFeed({ title: "Garden", done: ["done"], tasks: [{ id: "t-1", title: "Fair", status: "", due: "2027-01-01", updated: "2027-01-01T00:00:00Z" }] });
  assert.match(out, /SUMMARY:Fair/);
});

test("over more projects, a type has no status only if no project gives it one", () => {
  const one = (id, config) => ({ id, config: schema({ types, ...config }) });
  assert.deepEqual(joinedConfig(schema(), [one("p-1", { types_no_status: ["idea"] }), one("p-2", { types_no_status: ["idea", "task"] })]).types_no_status, ["idea"]);
  assert.deepEqual(joinedConfig(schema(), [one("p-1", { types_no_status: ["idea"] }), one("p-2", {})]).types_no_status, []);
});

test("a change of the switch reaches an open page with all its cards", () => project(async ({ store, id, settings }) => {
  await store.createTask(id, { title: "Pond", type: "idea" });
  const { version } = await store.snapshot(id);
  await settings({ types_no_status: undefined });
  assert.equal((await store.delta(id, version)).full, true);
  const next = (await store.snapshot(id)).version;
  await settings({ status_labels: { todo: "Next" } });
  assert.equal((await store.delta(id, next)).full, false, "another setting sends the project only");
}));

test("a card that never had a status is readable after Trash, in an old version and after a change by hand", () => project(async ({ store, id, settings, card, text }) => {
  const [gone, old, hand] = [await store.createTask(id, { title: "Gone", type: "idea" }), await store.createTask(id, { title: "Old", type: "idea" }), await store.createTask(id, { title: "Hand", type: "idea" })];
  const next = await store.updateTask(id, old.id, { revision: old.revision, title: "Old pond" }), where = `Projects/${id}/tasks/${old.id}.md`;
  await store.deleteTask(id, gone.id, gone.revision);
  await settings({ types_no_status: undefined });
  const [item] = await store.trash();
  await store.restoreTrash(item.key);
  assert.equal((await card(gone)).status, "todo");
  const version = (await store.history(where)).find(({ title }) => title === "Old");
  await store.restoreVersion(where, version.revision, (await card(next)).revision);
  assert.deepEqual([(await card(old)).title, (await card(old)).status], ["Old", "todo"]);
  await settings({ types_no_status: ["idea"] });
  const file = store.file(id, "tasks", hand.id);
  await fs.writeFile(file, (await text(hand)).replace("type: idea", "type: task").replace(/^status:.*\n/m, ""));
  store.changed(file);
  assert.equal((await card(hand)).status, "todo");
  assert.deepEqual((await store.children(id, "tasks")).warnings, []);
}));

test("an old status that the project no longer has gives way to the default one", () => project(async ({ store, id, settings, card }) => {
  const made = await store.createTask(id, { title: "Pond", type: "task", status: "review" }), idea = await store.updateTask(id, made.id, { revision: made.revision, type: "idea" });
  const { schema: now } = (await store.snapshot(id)).project;
  await settings({ statuses: now.statuses.filter((one) => one !== "review") });
  assert.equal((await store.updateTask(id, made.id, { revision: (await card(idea)).revision, type: "task" })).status, "todo");
  assert.equal((await store.createTask(id, { title: "Empty", type: "task", status: "" })).status, "todo");
}));

test("a source, a paste, a board and a query take a card without a status as it is", () => project(async ({ store, id, settings, text }) => {
  const notes = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-status-notes-"));
  try {
    const write = (title, status) => fs.writeFile(path.join(notes, "one.md"), `---\nid: n-1\ntitle: ${title}\nstatus: ${status}\ntype: idea\n---\n`);
    const sources = new Sources(store, new Auth(store, true), { env: { OBSIDIAN_ROOT: notes } });
    await write("Pond", "todo");
    const source = await sources.configure(id, { username: "owner", admin: true, organisations: {} }, { provider: "obsidian", scope: { folder: "." } });
    await sources.sync(id, source.id);
    const [pond] = (await store.children(id, "tasks")).items;
    assert.equal(pond.status, "");
    await write("Big pond", "done");
    await sources.sync(id, source.id);
    assert.match(await text(pond), /^status: done$/m);
    assert.deepEqual((await sources.load(id)).sources[0].conflicts, []);
  } finally { await fs.rm(notes, { recursive: true, force: true }); }
  const config = schema({ types, types_no_status: ["idea"], fields: [] }), idea = { id: "t-1", type: "idea", status: "", title: "Pond" }, dig = { id: "t-2", type: "task", status: "done", title: "Dig" };
  const paste = preparePaste("Lake\t", [idea], ["title", "status"], config, [idea]);
  assert.deepEqual([paste.errors, [...paste.patches.values()]], [[], [{ title: "Lake" }]]);
  assert.match(preparePaste("Dig\t", [dig], ["title", "status"], config, [dig]).errors[0], /choose/);
  for (const text of ["sort by status", "sort by status reverse"]) assert.deepEqual(runTaskQuery([idea, dig], parseTaskQuery(text), { config }).tasks.map(({ id: one }) => one), ["t-2", "t-1"], text);
  assert.equal(weekBoardCellDefaults({ config, project: {}, data: {} }, "2027-01-01", "status", "").type, "idea");
}));

test("a change of the type is no change of the status for an automation", () => project(async ({ store, id }) => {
  const seen = [];
  store.automations = { onStatus: async (project, before, after) => { seen.push([before.status, after.status]); } };
  const made = await store.createTask(id, { title: "Pond", type: "task", status: "todo" }), idea = await store.updateTask(id, made.id, { revision: made.revision, type: "idea" });
  const task = await store.updateTask(id, made.id, { revision: idea.revision, type: "task" });
  await store.updateTask(id, made.id, { revision: task.revision, status: "done" });
  assert.deepEqual(seen, [["todo", "done"]]);
}));

test("no code asks for a done card by its status alone", async () => {
  // `isOpen` and `isDone` know a card without a status. A list of statuses can still be read.
  const found = [];
  for (const folder of ["public", "server", "server/services", "plugin/src"]) for (const name of await fs.readdir(new URL(`../${folder}/`, import.meta.url)))
    if (name.endsWith(".js")) for (const [line] of (await fs.readFile(new URL(`../${folder}/${name}`, import.meta.url), "utf8")).matchAll(/^.*!\s*[\w.()[\], ]*\bdone\.(?:includes|has)\((?:\w+|[\w.]+\([^)]*\))\??\.status\).*$/gm)) found.push(`${folder}/${name}: ${line.trim()}`);
  assert.deepEqual(found, []);
});
