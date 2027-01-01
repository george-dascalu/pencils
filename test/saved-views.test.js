// A saved view shows the cards of several projects (its data sources) and holds none. Each change goes to the card's own project.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { savedView, savedViewSchema, shownSavedView } from "../server/saved-views.js";
import { schema } from "../server/model.js";

const PASSWORD = "test-password-long";
// Two projects with their own statuses, and one in an organisation that only the administrator opens.
async function start(t, { accounts = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-saved-views-"));
  const store = new Store(root);
  await store.init();
  const auth = new Auth(store, accounts), cookies = {};
  const other = await store.createOrganisation({ title: "Other", people: [{ id: "person-zoe", name: "Zoe" }] });
  const garden = await store.createProject({ title: "Garden", key: "GAR" });
  const house = await store.createProject({ title: "House", key: "HOU", schema: { statuses: ["idea", "todo", "built"], types: ["task", "room"], done: ["built"], fields: [] } });
  const secret = await store.createProject({ title: "Secret", key: "SEC", organisation: other.id, people: ["person-zoe"] });
  const cards = {
    dig: await store.createTask(garden.id, { title: "Dig", status: "todo", order: 5 }),
    planted: await store.createTask(garden.id, { title: "Planted", status: "done" }),
    paint: await store.createTask(house.id, { title: "Paint", status: "idea", type: "room" }),
    hidden: await store.createTask(secret.id, { title: "Hidden card", status: "todo" }),
  };
  if (accounts) {
    await auth.save({ username: "boss", password: PASSWORD, admin: true, organisations: {} });
    await auth.save({ username: "editor", password: PASSWORD, admin: false, organisations: { "o-default": "editor" } });
    await auth.save({ username: "viewer", password: PASSWORD, admin: false, organisations: { "o-default": "viewer", [other.id]: "editor" } });
  }
  const server = createServer(store, { auth });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => {
    store.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  if (accounts) for (const username of ["boss", "editor", "viewer"]) {
    const login = await fetch(`${base}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: PASSWORD }) });
    cookies[username] = login.headers.get("set-cookie").split(";")[0];
  }
  const call = async (method, url, body, who) => {
    const answer = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(who && { Cookie: cookies[who] }) }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json() };
  };
  const make = async (dataSources, rest = {}, who) => call("POST", "/projects", { title: "My week", saved_view: { data_sources: dataSources, ...rest } }, who);
  return { root, store, base, call, make, cookies, other, garden, house, secret, cards };
}
const titles = (data) => data.tasks.map((card) => card.title).sort();

test("a saved view joins the cards of its data sources, and copies none", async (t) => {
  const { root, call, make, garden, house } = await start(t);
  const made = await make([{ project: garden.id, show: "open" }, { project: house.id, show: "all" }]);
  assert.equal(made.status, 201);
  assert.equal(made.data.key, undefined, "a view takes no project key");
  const { data } = await call("GET", `/projects/${made.data.id}`);
  assert.deepEqual(titles(data), ["Dig", "Paint"], "the done card of a data source that shows open cards stays out");
  assert.deepEqual(data.tasks.map((card) => card.project).sort(), [garden.id, house.id].sort());
  assert.ok(data.tasks.every((card) => !("order" in card)), "the orders of two projects do not mix");
  assert.deepEqual(data.data_sources.map(({ id, title, show, write }) => ({ id, title, show, write })), [{ id: garden.id, title: "Garden", show: "open", write: true }, { id: house.id, title: "House", show: "all", write: true }]);
  assert.deepEqual([data.boards, data.documents, data.unavailable], [[], [], 0]);
  assert.deepEqual(await fs.readdir(path.join(root, "Projects", made.data.id)), ["project.md"], "no cards, no board and no register of card numbers");
});

test("a card has one address, in its own project, and its order there stays", async (t) => {
  const { store, call, make, garden, house, cards } = await start(t);
  const { data: made } = await make([{ project: garden.id, show: "all" }, { project: house.id, show: "all" }]), at = `/projects/${made.id}/tasks`;
  for (const method of ["GET", "PATCH", "DELETE"])
    assert.equal((await call(method, `${at}/${cards.dig.id}`, method === "GET" ? undefined : { revision: cards.dig.revision, title: "No" })).status, 400, method);
  const shown = (await call("GET", `/projects/${made.id}`)).data.tasks.find((card) => card.id === cards.paint.id);
  const saved = await call("PATCH", `/projects/${shown.project}/tasks/${shown.id}`, { revision: shown.revision, status: "built" });
  assert.deepEqual([saved.status, saved.data.status], [200, "built"]);
  assert.equal((await store.snapshot(garden.id)).tasks.find((card) => card.id === cards.dig.id).order, 5);
});

test("a new card goes to the project that the form names, else to the one in the settings of the saved view", async (t) => {
  const { call, make, garden, house, secret } = await start(t);
  const { data: made } = await make([{ project: garden.id }, { project: house.id }], { new_cards: house.id }), at = `/projects/${made.id}/tasks`;
  assert.equal((await call("POST", at, { title: "Roof" })).data.project, house.id);
  assert.equal((await call("POST", at, { title: "Hedge", project: garden.id })).data.project, garden.id);
  assert.equal((await call("POST", at, { title: "No", project: secret.id })).status, 400, "not a data source of this view");
});

test("a saved view has no boards, documents or connections, and it cannot be a data source", async (t) => {
  const { store, call, make, garden } = await start(t);
  const { data: made } = await make([{ project: garden.id }]), at = `/projects/${made.id}`;
  for (const kind of ["boards", "documents", "automations", "import", "attachments"])
    assert.equal((await call("POST", `${at}/${kind}`, { title: "No" })).status, 400, kind);
  assert.equal((await make([{ project: made.id }])).status, 400);
  await assert.rejects(store.createTask(made.id, { title: "No" }), /view/);
  const personal = await store.personalSpace("me");
  assert.equal((await make([{ project: personal.project.id }])).status >= 400, true);
  assert.equal((await call("PATCH", `/projects/${garden.id}`, { revision: garden.revision, saved_view: { data_sources: [] } })).status, 400, "a project does not become a view");
});

test("the settings of a saved view keep its data sources and the layouts that are off, and no workflow", async (t) => {
  const { store, call, make, garden, house } = await start(t);
  const { data: made } = await make([{ project: garden.id }]);
  const { data } = await call("PATCH", `/projects/${made.id}`, { revision: made.revision, title: "Weekend", saved_view: { data_sources: [{ project: house.id, show: "all" }], new_cards: house.id }, schema: { statuses: ["x"], types: ["x"], done: ["x"], fields: [], views_off: ["tree"] } });
  assert.deepEqual(data.saved_view, { data_sources: [{ project: house.id, show: "all" }], new_cards: house.id });
  const stored = (await store.read(store.file(made.id, "project"))).data;
  assert.deepEqual([stored.title, stored.schema.statuses, stored.schema.views_off.sort()], ["Weekend", schema().statuses, ["board", "documents", "tree"]]);
});

test("the change feed of a saved view has the cards that changed, and asks for all when one leaves", async (t) => {
  const { store, call, make, garden, house, cards } = await start(t);
  const { data: made } = await make([{ project: garden.id, show: "open" }]), since = async (version) => (await call("GET", `/projects/${made.id}/delta?since=${version}`)).data;
  const { version } = (await call("GET", `/projects/${made.id}`)).data;
  assert.deepEqual(await since(version), { full: false, version, records: [] });
  await store.updateTask(house.id, cards.paint.id, { revision: cards.paint.revision, title: "Not a data source" });
  assert.deepEqual((await since(version)).records, []);
  const dug = await store.updateTask(garden.id, cards.dig.id, { revision: cards.dig.revision, title: "Dig deep" }), after = await since(version);
  assert.deepEqual([after.full, after.records.map(({ kind, value }) => [kind, value.title, "order" in value])], [false, [["tasks", "Dig deep", false]]]);
  await store.updateTask(garden.id, cards.dig.id, { revision: dug.revision, status: "done" });
  assert.equal((await since(after.version)).full, true, "the card is done, so it leaves this view");
});

test("a deleted project leaves a saved view that works, and its place stays for a restore", async (t) => {
  const { store, call, make, garden, house } = await start(t);
  const { data: made } = await make([{ project: garden.id }, { project: house.id, show: "all" }]);
  await store.removeRecord(garden.id, "project", null, garden.revision);
  const { data } = await call("GET", `/projects/${made.id}`);
  assert.deepEqual([titles(data), data.unavailable, data.project.saved_view.new_cards], [["Paint"], 1, house.id]);
  await call("PATCH", `/projects/${made.id}`, { revision: made.revision, saved_view: { data_sources: data.project.saved_view.data_sources } });
  assert.deepEqual((await store.read(store.file(made.id, "project"))).data.saved_view.data_sources.map((dataSource) => dataSource.project), [garden.id, house.id]);
});

test("a person sees and changes only what they can open", async (t) => {
  const { call, make, garden, secret, cards } = await start(t, { accounts: true });
  assert.equal((await make([{ project: secret.id }], {}, "editor")).status, 403, "a person chooses only projects that they can open");
  const { data: made } = await make([{ project: garden.id, show: "all" }, { project: secret.id, show: "all" }], {}, "boss"), at = `/projects/${made.id}`;
  const seen = await call("GET", at, undefined, "editor");
  assert.deepEqual([titles(seen.data), seen.data.unavailable], [["Dig", "Planted"], 1]);
  assert.doesNotMatch(JSON.stringify(seen.data), /Secret|Hidden card|Zoe/);
  // The viewer can read Garden and change Secret, whatever their right to the saved view itself is.
  assert.equal((await call("POST", `${at}/tasks`, { title: "No", project: garden.id }, "viewer")).status, 403);
  assert.equal((await call("POST", `${at}/tasks`, { title: "Yes", project: secret.id }, "viewer")).status, 201);
  assert.equal((await call("POST", `${at}/tasks`, { title: "No", project: secret.id }, "editor")).status, 400, "the answer does not say that this data source is there");
  assert.equal((await call("PATCH", at, { revision: made.revision, title: "No" }, "viewer")).status, 403);
  // An editor who cannot open a data source does not take it out.
  const kept = await call("PATCH", at, { revision: made.revision, saved_view: { data_sources: [{ project: garden.id, show: "all" }] } }, "editor");
  assert.equal(kept.status, 200);
  assert.deepEqual(titles((await call("GET", at, undefined, "boss")).data), ["Dig", "Hidden card", "Planted", "Yes"], "the editor saved only Garden, and Secret stays");
});

test("the settings of a saved view keep what another person set and this person cannot see", async (t) => {
  const { store, call, make, garden, house, secret } = await start(t, { accounts: true });
  const { data: week } = await make([{ project: secret.id }, { project: garden.id }, { project: house.id }], { new_cards: secret.id }, "boss");
  const file = async () => (await store.read(store.file(week.id, "project"))).data.saved_view, shown = (await call("GET", `/projects/${week.id}`, null, "editor")).data.project;
  const dataSources = [{ project: garden.id, show: "open" }, { project: house.id, show: "all" }];
  const saved = await call("PATCH", `/projects/${week.id}`, { revision: shown.revision, saved_view: { data_sources: dataSources } }, "editor");
  assert.equal(saved.status, 200);
  assert.deepEqual(await file(), { data_sources: [{ project: secret.id, show: "open" }, ...dataSources], new_cards: secret.id }, "the place and the choice for new cards stay");
  await call("PATCH", `/projects/${week.id}`, { revision: saved.data.revision, saved_view: { data_sources: dataSources, new_cards: house.id } }, "editor");
  assert.equal((await file()).new_cards, house.id, "a person can still choose");
  const list = (await call("GET", "/projects", null, "editor")).data.projects.find((project) => project.id === week.id);
  for (const answer of [list, saved.data]) assert.doesNotMatch(JSON.stringify(answer), new RegExp(secret.id), "no answer names a project that the person cannot open");
});

test("the live stream of a saved view carries the changes of its data sources, and of no other project", async (t) => {
  const { store, base, make, garden, house, cards } = await start(t);
  const { data: made } = await make([{ project: garden.id }]), stop = new AbortController();
  const stream = (await fetch(`${base}/events?project=${made.id}`, { signal: stop.signal })).body.pipeThrough(new TextDecoderStream()).getReader(), seen = [];
  const reading = (async () => { try { for (;;) { const { value, done } = await stream.read(); if (done) return; for (const [, line] of value.matchAll(/data: (.+)/g)) seen.push(JSON.parse(line)); } } catch { /* stopped */ } })();
  const until = async (count) => { for (let i = 0; i < 100 && seen.length < count; i++) await new Promise((done) => setTimeout(done, 20)); };
  await until(1);
  await store.updateTask(house.id, cards.paint.id, { revision: cards.paint.revision, title: "Elsewhere" });
  await store.updateTask(garden.id, cards.dig.id, { revision: cards.dig.revision, title: "Here" });
  await until(2);
  stop.abort();
  await reading;
  assert.deepEqual(seen.slice(1).map(({ project }) => project), [made.id]);
});

test("the schema of a saved view has the statuses, types and fields of all its projects", () => {
  const a = schema({ statuses: ["todo", "closed", "done"], types: ["task"], done: ["done", "closed"], status_labels: { todo: "Next" }, off: ["estimate", "tags"], fields: [{ id: "size", name: "Size", type: "number" }, { id: "kind", name: "Kind", type: "select", options: ["a"] }], tags: [{ name: "x", color: "#111111" }] });
  const b = schema({ statuses: ["new", "todo", "closed"], types: ["bug", "task"], done: ["closed"], status_labels: { todo: "Later" }, off: ["estimate"], fields: [{ id: "size", name: "Size", type: "text" }, { id: "kind", name: "Kind", type: "select", options: ["a", "b"] }], tags: [{ name: "x", color: "#222222" }, { name: "y" }] });
  const open = schema({ statuses: ["todo", "closed"], types: ["task"], done: ["todo"], fields: [] });
  const both = savedViewSchema({ views_off: ["board", "documents"] }, { "p-a": a, "p-b": b });
  assert.deepEqual(both.statuses, ["todo", "closed", "done", "new"]);
  assert.deepEqual(both.done, ["closed", "done"]);
  assert.deepEqual(both.status_labels, { todo: "Next" });
  assert.deepEqual(both.types, ["task", "bug"]);
  assert.deepEqual(both.off, ["estimate"], "a field shows while one project uses it");
  assert.deepEqual(both.fields, [{ id: "kind", name: "Kind", type: "select", options: ["a", "b"] }], "one ID with two types is no column");
  assert.deepEqual(both.tags, [{ name: "x", color: "#111111" }, { name: "y" }]);
  assert.deepEqual(both.views_off, ["board", "documents"]);
  assert.deepEqual(Object.keys(both.homes), ["p-a", "p-b"]);
  assert.deepEqual(savedViewSchema({}, { "p-a": a, "p-c": open }).done, ["done"], "a status that is open in one project is not done");
  assert.equal(savedViewSchema({}, {}).statuses.length, 5, "a view with no data sources opens");
});

test("a saved view takes up to 50 different data sources", () => {
  const dataSource = (n) => ({ project: `p-${n}` });
  assert.deepEqual(savedView({ data_sources: [dataSource(1)] }), { data_sources: [{ project: "p-1", show: "open" }], new_cards: "p-1" });
  for (const wrong of [null, {}, { data_sources: [{}] }, { data_sources: [dataSource(1), dataSource(1)] }, { data_sources: [{ ...dataSource(1), show: "some" }] }, { data_sources: [dataSource(1)], new_cards: "p-2" }, { data_sources: [{ project: "../x" }] }, { data_sources: Array.from({ length: 51 }, (_, n) => dataSource(n)) }])
    assert.throws(() => savedView(wrong), /data source/, JSON.stringify(wrong)?.slice(0, 60));
});

test("a damaged saved view note does not stop the list of projects", async (t) => {
  for (const damaged of [{ data_sources: null }, {}, true, { data_sources: [null, "x", { project: 7 }] }, { data_sources: [], outside: "ds-12345678" }]) {
    const answer = await shownSavedView({ store: null, auth: null, user: null }, { id: "p-1", title: "View", saved_view: damaged });
    assert.deepEqual([answer.title, answer.saved_view.data_sources, answer.saved_view.new_cards], ["View", [], null]);
  }
});
