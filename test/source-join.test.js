// A project can show the cards of other projects beside its own. Each change goes to the card's own project.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { sourceList, sourcesOf } from "../server/source-join.js";

const PASSWORD = "test-password-long";
// Two projects with their own statuses, and one in an organisation that only the administrator opens.
async function start(t, { accounts = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-source-join-"));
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
  // A project with one card of its own that shows the cards of other ones.
  const make = async (dataSources, who) => {
    const made = await call("POST", "/projects", { title: "My week", data_sources: dataSources }, who);
    if (made.status === 201) made.card = (await call("POST", `/projects/${made.data.id}/tasks`, { title: "Call Ada", status: "todo", order: 3 }, who)).data;
    return made;
  };
  return { root, store, base, call, make, cookies, other, garden, house, secret, cards };
}
const titles = (data) => data.tasks.map((card) => card.title).sort();
const entry = (project, show = "open", off) => ({ id: project.id, show, ...(off && { off }) });

test("a project shows the cards of its data sources beside its own, and copies none", async (t) => {
  const { root, store, call, make, garden, house } = await start(t);
  const made = await make([entry(garden), entry(house, "all")]);
  assert.deepEqual([made.status, made.data.key?.length > 0], [201, true], "it is a project with a key");
  const { data } = await call("GET", `/projects/${made.data.id}`);
  assert.deepEqual(titles(data), ["Call Ada", "Dig", "Paint"], "the done card of a project that shows its open cards stays out");
  assert.deepEqual(data.tasks.map((card) => card.project), [made.data.id, garden.id, house.id], "its own cards come first");
  assert.deepEqual(data.tasks.map((card) => [Boolean(card.guest), "order" in card && card.order !== undefined]), [[false, true], [true, false], [true, false]], "the order of a card belongs to its own project");
  assert.deepEqual(data.sources.map(({ id, title, show, write }) => ({ id, title, show, write })), [{ id: made.data.id, title: "My week", show: "all", write: true }, { id: garden.id, title: "Garden", show: "open", write: true }, { id: house.id, title: "House", show: "all", write: true }]);
  assert.deepEqual(data.sources.map((source) => source.config.statuses.includes("idea")), [false, false, true], "each project has its own rules");
  assert.ok(!data.project.schema.statuses.includes("idea"), "the settings of the project save only its own rules");
  assert.deepEqual([data.boards.length, data.progress.total, data.unavailable], [1, 1, 0], "its board and its progress are its own");
  assert.equal((await fs.readdir(path.join(root, "Projects", made.data.id, "tasks"))).length, 1, "no card of another project is in its folder");
  assert.equal((await store.snapshot(made.data.id)).tasks.length, 1);
});

// The page sends the whole card back with each change.
test("a change of a card of another project keeps its place in the manual order there", async (t) => {
  const { store, call, make, garden, cards } = await start(t);
  const { dig } = cards, { data: ordered } = await call("PATCH", `/projects/${garden.id}/tasks/${dig.id}`, { order: 7, revision: dig.revision });
  const made = await make([entry(garden)]), card = (await call("GET", `/projects/${made.data.id}`)).data.tasks.find(({ id }) => id === dig.id);
  assert.equal(ordered.order, 7);
  assert.equal((await call("PATCH", `/projects/${garden.id}/tasks/${dig.id}`, { ...card, title: "Dig deep" })).status, 200);
  const kept = (await store.snapshot(garden.id)).tasks.find(({ id }) => id === dig.id);
  assert.deepEqual([kept.title, kept.order, "guest" in kept], ["Dig deep", 7, false]);
});

test("a project without data sources answers as before", async (t) => {
  const { call, garden } = await start(t), { data } = await call("GET", `/projects/${garden.id}`);
  assert.deepEqual(["sources" in data, "outside" in data, "data_sources" in data.project], [false, false, false]);
});

test("a card has one address, in its own project, and its order there stays", async (t) => {
  const { store, call, make, garden, house, cards } = await start(t);
  const { data: made } = await make([entry(garden, "all"), entry(house, "all")]);
  assert.equal((await call("PATCH", `/projects/${made.id}/tasks/${cards.dig.id}`, { revision: cards.dig.revision, title: "No" })).status, 404);
  const shown = (await call("GET", `/projects/${made.id}`)).data.tasks.find((card) => card.id === cards.paint.id);
  const saved = await call("PATCH", `/projects/${shown.project}/tasks/${shown.id}`, { revision: shown.revision, status: "built" });
  assert.deepEqual([saved.status, saved.data.status], [200, "built"]);
  assert.equal((await store.snapshot(garden.id)).tasks.find((card) => card.id === cards.dig.id).order, 5);
});

test("a new card goes into the open project, or into the one that the form names", async (t) => {
  const { call, make, garden, house, secret } = await start(t);
  const { data: made } = await make([entry(garden), entry(house)]), at = `/projects/${made.id}/tasks`;
  assert.equal((await call("POST", at, { title: "Roof" })).data.project, made.id);
  assert.equal((await call("POST", at, { title: "Here", project: made.id })).data.project, made.id);
  assert.equal((await call("POST", at, { title: "Hedge", project: garden.id })).data.project, garden.id);
  assert.equal((await call("POST", at, { title: "No", project: secret.id })).status, 400, "not a data source of this project");
});

test("sources do not pass on: two projects can show each other", async (t) => {
  const { store, call, make, garden, house } = await start(t);
  const { data: made } = await make([entry(garden, "all")]);
  const linked = await call("PATCH", `/projects/${garden.id}`, { revision: garden.revision, data_sources: [entry(made, "all"), entry(house, "all")] });
  assert.equal(linked.status, 200);
  assert.deepEqual(titles((await call("GET", `/projects/${made.id}`)).data), ["Call Ada", "Dig", "Planted"]);
  assert.deepEqual(titles((await call("GET", `/projects/${garden.id}`)).data), ["Call Ada", "Dig", "Paint", "Planted"]);
  const personal = await store.personalSpace("me");
  assert.equal((await make([entry(personal.project)])).status, 400, "a personal space is private");
  await assert.rejects(store.updateProject(personal.project.id, { revision: personal.project.revision, data_sources: [entry(garden)] }), /no data sources/);
});

test("a view keeps its own choice, and the cards of the project itself can be off in it", async (t) => {
  const { store, call, make, garden } = await start(t);
  const { data: made } = await make([entry(garden, "open", ["calendar", "kanban"])]), stored = async () => (await store.read(store.file(made.id, "project"))).data.data_sources;
  assert.deepEqual(await stored(), [entry(garden, "open", ["kanban", "calendar"])]);
  const own = await call("PATCH", `/projects/${made.id}`, { revision: made.revision, data_sources: [{ id: made.id, off: ["list"] }, entry(garden, "all")] });
  assert.deepEqual(own.data.data_sources, [{ id: made.id, off: ["list"] }, entry(garden, "all")]);
  const alone = await call("PATCH", `/projects/${made.id}`, { revision: own.data.revision, data_sources: [{ id: made.id, off: ["list"] }] });
  assert.deepEqual([alone.data.data_sources, await stored()], [undefined, undefined], "a project without data sources shows its cards in each view");
});

test("the change feed has the cards that changed, and asks for all when one leaves", async (t) => {
  const { store, call, make, garden, house, cards } = await start(t);
  const made = await make([entry(garden)]), id = made.data.id, since = async (version) => (await call("GET", `/projects/${id}/delta?since=${version}`)).data;
  const { version } = (await call("GET", `/projects/${id}`)).data;
  assert.deepEqual(await since(version), { full: false, version, records: [] });
  await store.updateTask(house.id, cards.paint.id, { revision: cards.paint.revision, title: "Not a data source" });
  assert.deepEqual((await since(version)).records, []);
  await store.updateTask(id, made.card.id, { revision: made.card.revision, title: "Call Bo" });
  const dug = await store.updateTask(garden.id, cards.dig.id, { revision: cards.dig.revision, title: "Dig deep" }), after = await since(version);
  assert.deepEqual([after.full, after.records.map(({ kind, value }) => [kind, value.title, value.order])], [false, [["tasks", "Call Bo", 3], ["tasks", "Dig deep", undefined]]]);
  await store.updateTask(garden.id, cards.dig.id, { revision: dug.revision, status: "done" });
  assert.equal((await since(after.version)).full, true, "the card is done, so it leaves this project");
  const now = (await call("GET", `/projects/${id}`)).data;
  await call("PATCH", `/projects/${id}`, { revision: now.project.revision, title: "My month" });
  assert.equal((await since(now.version)).full, true, "a change of the project can be one of its data sources");
});

test("a deleted project leaves a page that works, and its place stays for a restore", async (t) => {
  const { store, call, make, garden, house } = await start(t);
  const { data: made } = await make([entry(garden), entry(house, "all")]);
  await store.removeRecord(garden.id, "project", null, garden.revision);
  const { data } = await call("GET", `/projects/${made.id}`);
  assert.deepEqual([titles(data), data.unavailable, data.project.data_sources], [["Call Ada", "Paint"], 1, [entry(house, "all")]]);
  const kept = await call("PATCH", `/projects/${made.id}`, { revision: made.revision, data_sources: data.project.data_sources });
  const stored = async () => (await store.read(store.file(made.id, "project"))).data.data_sources.map((dataSource) => dataSource.id);
  assert.deepEqual(await stored(), [garden.id, house.id]);
  await call("PATCH", `/projects/${made.id}`, { revision: kept.data.revision, data_sources: data.project.data_sources, drop_unavailable: true });
  assert.deepEqual(await stored(), [house.id]);
});

test("a person sees and changes only what they can open", async (t) => {
  const { store, call, make, garden, house, secret } = await start(t, { accounts: true });
  assert.equal((await make([entry(secret)], "editor")).status, 403, "a person chooses only projects that they can open");
  const { data: made } = await make([entry(secret, "all", ["list"]), entry(garden, "all")], "boss"), at = `/projects/${made.id}`, hidden = new RegExp(`Secret|Hidden card|Zoe|${secret.id}`);
  const seen = await call("GET", at, undefined, "editor");
  assert.deepEqual([titles(seen.data), seen.data.unavailable], [["Call Ada", "Dig", "Planted"], 1]);
  assert.doesNotMatch(JSON.stringify(seen.data), hidden);
  // The viewer can read Garden and change Secret, whatever their right to this project is.
  assert.equal((await call("POST", `${at}/tasks`, { title: "No" }, "viewer")).status, 403);
  assert.equal((await call("POST", `${at}/tasks`, { title: "No", project: garden.id }, "viewer")).status, 403);
  assert.equal((await call("POST", `${at}/tasks`, { title: "Yes", project: secret.id }, "viewer")).status, 201);
  assert.equal((await call("POST", `${at}/tasks`, { title: "No", project: secret.id }, "editor")).status, 400, "the answer does not say that this data source is there");
  assert.equal((await call("PATCH", at, { revision: made.revision, title: "No" }, "viewer")).status, 403);
  // An editor who cannot open a data source does not take it out.
  const kept = await call("PATCH", at, { revision: made.revision, data_sources: [entry(garden), entry(house, "all")] }, "editor");
  assert.equal(kept.status, 200);
  assert.deepEqual((await store.read(store.file(made.id, "project"))).data.data_sources, [entry(secret, "all", ["list"]), entry(garden), entry(house, "all")], "it stays in its place, with its choice");
  const list = (await call("GET", "/projects", null, "editor")).data.projects.find((project) => project.id === made.id), since = (await call("GET", at, null, "editor")).data.version - 1;
  for (const answer of [list, kept.data, (await call("GET", `${at}/delta?since=${since}`, null, "editor")).data, (await call("GET", "/overview", null, "editor")).data]) assert.doesNotMatch(JSON.stringify(answer), hidden, "no answer names a project that the person cannot open");
});

test("an earlier version of a project does not name a project that the person cannot open", async (t) => {
  const { store, call, make, garden, house, secret } = await start(t, { accounts: true });
  const { data: made } = await make([entry(secret), entry(garden)], "boss"), file = path.relative(store.root, store.file(made.id, "project"));
  const changed = await call("PATCH", `/projects/${made.id}`, { revision: made.revision, title: "My month" }, "boss");
  const { data: page } = await call("GET", `/history?file=${encodeURIComponent(file)}`, null, "editor"), version = page.versions.at(-1).revision;
  const old = await call("GET", `/history?file=${encodeURIComponent(file)}&version=${version}`, null, "editor");
  assert.deepEqual(old.data.data.data_sources, [entry(garden)]);
  const back = await call("POST", "/history", { file, version, revision: changed.data.revision }, "editor");
  assert.deepEqual([back.status, back.data.title], [200, "My week"]);
  for (const answer of [page, old.data, back.data]) assert.doesNotMatch(JSON.stringify(answer), new RegExp(secret.id));
  const kept = async () => sourcesOf((await store.read(store.file(made.id, "project"))).data);
  assert.deepEqual(await kept(), [entry(secret), entry(garden)]);
  // No person can see that a hidden data source goes, so an earlier version does not take one out.
  await store.updateProject(made.id, { revision: back.data.revision, data_sources: [entry(secret), entry(garden), entry(house, "all")] });
  const now = (await store.read(store.file(made.id, "project"))).revision;
  assert.equal((await call("POST", "/history", { file, version, revision: now }, "editor")).status, 200);
  assert.deepEqual(await kept(), [entry(secret), entry(garden), entry(house, "all")]);
});

test("a save without other data sources keeps the views where the own cards are off, beside a hidden one", async (t) => {
  const { store, call, make, secret } = await start(t, { accounts: true });
  const { data: made } = await make([entry(secret)], "boss"), own = { id: made.id, off: ["list"] };
  const { revision } = await store.updateProject(made.id, { revision: made.revision, data_sources: [own, entry(secret)] });
  assert.equal((await call("PATCH", `/projects/${made.id}`, { revision, data_sources: [own] }, "editor")).status, 200);
  assert.deepEqual(sourcesOf((await store.read(store.file(made.id, "project"))).data), [own, entry(secret)]);
});

test("the cards of a data source leave an open page when the person can no longer open it", async (t) => {
  const { store, call, make, garden, house, other } = await start(t, { accounts: true });
  const { data: made } = await make([entry(garden), entry(house)], "boss"), since = async (version) => (await call("GET", `/projects/${made.id}/delta?since=${version}`, null, "editor")).data;
  const { version } = (await call("GET", `/projects/${made.id}`, null, "editor")).data;
  await store.updateProject(garden.id, { revision: garden.revision, organisation: other.id });
  const gone = await since(version);
  assert.equal(gone.full, true);
  assert.doesNotMatch(JSON.stringify(gone), new RegExp(garden.id));
  assert.equal((await since((await call("GET", `/projects/${made.id}`, null, "editor")).data.version)).full, false, "only that one time");
});

test("the live stream of a project carries the changes of its data sources, and of no other project", async (t) => {
  const { store, base, make, garden, house, cards } = await start(t);
  const { data: made } = await make([entry(garden)]), stop = new AbortController();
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

test("a move to another organisation leaves the calendars and the queries of the old one", async (t) => {
  const { store, other, garden, house } = await start(t);
  const made = await store.createProject({ title: "Trip", data_sources: [{ id: "ds-12345678" }, entry(garden)] });
  const moved = await store.updateProject(made.id, { revision: made.revision, organisation: other.id });
  assert.deepEqual(moved.data_sources, [entry(garden)]);
  assert.equal((await store.updateProject(house.id, { revision: house.revision, organisation: other.id })).data_sources, undefined);
});

test("a project takes up to 50 different data sources", () => {
  const source = (n) => ({ id: `p-${n}` });
  assert.deepEqual(sourceList([source(1), { id: "ds-12345678", show: "all", off: [] }]), [{ id: "p-1", show: "open" }, { id: "ds-12345678" }]);
  for (const wrong of [null, {}, [{}], [null], [source(1), source(1)], [{ ...source(1), show: "some" }], [{ ...source(1), off: ["board"] }], [{ ...source(1), off: "list" }], [{ id: "../x" }], Array.from({ length: 52 }, (_, n) => source(n))])
    assert.throws(() => sourceList(wrong), /data source/, JSON.stringify(wrong)?.slice(0, 60));
});

test("a damaged list of data sources does not stop a project", () => {
  const of = (damaged) => sourcesOf({ id: "p-1", data_sources: damaged });
  for (const damaged of [undefined, null, true, "ds-12345678", {}, [null, "x", { id: 7 }, { id: "../x" }]]) assert.deepEqual(of(damaged), []);
  assert.deepEqual(of([{ id: "p-2", show: "some", off: ["list", "board", 7] }, { id: "p-2" }, { id: "p-3", off: 1 }]), [{ id: "p-2", show: "open", off: ["list"] }, { id: "p-3", show: "open" }]);
});
