// A Jira query is a data source of the organisation (F0.24-63): a saved view shows its issues as read-only cards beside those of its
// projects. No note has the e-mail, the token or an issue.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { outsideSources, DataSources } from "../server/data-sources.js";
import { readJira } from "../server/jira-read.js";
import { savedViewRequest } from "../server/saved-views.js";

const EMAIL = "person-7781@example.test", TOKEN = "token-7781", QUERY = "assignee = currentUser()";
const issue = (id, summary, fields = {}) => ({ id: String(id), key: `OPS-${id}`, fields: {
  summary, status: { name: "In Review", statusCategory: { key: "indeterminate" } }, issuetype: { name: "Bug", hierarchyLevel: 0 }, priority: { name: "Highest" },
  assignee: { displayName: "Ada" }, duedate: "2027-01-08", created: "2026-12-01T10:00:00.000+0000", updated: "2026-12-02T10:00:00.000+0000", labels: ["line-3"],
  description: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "It stops." }] }] }, ...fields } });
// Jira, as far as Pencils reads it. An issue list larger than a page has more pages.
async function jiraServer(t) {
  const jira = { issues: [issue(1, "Robot stops"), issue(2, "Order belts", { status: { name: "Backlog", statusCategory: { key: "new" } }, issuetype: { name: "Initiative", hierarchyLevel: 1 }, priority: null, assignee: null, duedate: null, labels: [], description: null }),
    issue(3, "Old fault", { status: { name: "Won't do", statusCategory: { key: "done" } }, issuetype: { name: "Aufgabe", hierarchyLevel: 0 }, parent: { id: "2", key: "OPS-2" } })], page: 2, status: 200, reads: 0, asked: [], slow: null };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://jira"), say = (status, data, headers = {}) => res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(data));
    if (url.pathname === "/moved/rest/api/3/myself" || jira.status === 302) return say(302, {}, { location: "http://127.0.0.1:1/elsewhere" });
    if (jira.status !== 200) return say(jira.status, {});
    const known = req.headers.authorization === `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`;
    if (url.pathname === "/rest/api/3/serverInfo") return say(200, { baseUrl: jira.site });
    if (url.pathname === "/rest/api/3/myself") return known ? say(200, { accountId: "1" }) : say(401, {});
    if (url.pathname !== "/rest/api/3/search/jql") return say(404, {});
    if (!known) return say(200, { issues: [], isLast: true }); // as Jira answers a person that it does not know
    jira.reads++;
    await jira.slow;
    const jql = url.searchParams.get("jql"), from = Number(url.searchParams.get("nextPageToken") || 0), next = from + jira.page;
    jira.asked.push(jql);
    if (jql.includes("nonsense")) return say(400, { errorMessages: ["Field 'nonsense' does not exist."] });
    say(200, { issues: jira.issues.slice(from, next), ...(next < jira.issues.length ? { nextPageToken: String(next) } : { isLast: true }) });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
  return Object.assign(jira, { site: `http://127.0.0.1:${server.address().port}` });
}
async function start(t, { accounts = false, dataSources = { allowPrivate: true } } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-jira-")), store = new Store(root);
  await store.init();
  const auth = new Auth(store, accounts), cookies = {}, garden = await store.createProject({ title: "Garden", key: "GAR" });
  await store.createTask(garden.id, { title: "Dig the bed", status: "todo" });
  if (accounts) for (const [username, role] of [["editor", "editor"], ["second", "editor"], ["viewer", "viewer"]]) await auth.save({ username, password: "test-password-long", admin: false, organisations: { "o-default": role } });
  const server = createServer(store, { auth, dataSources });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { store.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)); await fs.rm(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  if (accounts) for (const username of ["editor", "second", "viewer"]) cookies[username] = (await fetch(`${base}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: "test-password-long" }) })).headers.get("set-cookie").split(";")[0];
  const call = async (method, url, body, who) => {
    const answer = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(who && { Cookie: cookies[who] }) }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json() };
  };
  const add = (site, more = {}, who) => call("POST", "/organisations/o-default/data-sources", { kind: "jira", title: "Work", site, email: EMAIL, token: TOKEN, jql: QUERY, ...more }, who);
  const savedView = async (outside, dataSources = [{ project: garden.id }]) => (await call("POST", "/projects", { title: "My week", saved_view: { data_sources: dataSources, outside } }, accounts ? "editor" : undefined)).data.id;
  return { root, store, call, garden, add, savedView };
}
const later = async (work) => { for (let i = 0; i < 100; i++) { const value = await work(); if (value) return value; await new Promise((done) => setTimeout(done, 20)); } assert.fail("it did not come"); };

test("a saved view shows the issues of a Jira query as cards of their own project, with the rules of Jira's three groups", async (t) => {
  const jira = await jiraServer(t), { call, garden, add, savedView } = await start(t), dataSource = (await add(jira.site)).data;
  assert.deepEqual(dataSource, { id: dataSource.id, kind: "jira", title: "Work", color: dataSource.color, site: jira.site, jql: QUERY }, "the answer has no e-mail and no token");
  const shown = (await call("GET", `/projects/${await savedView([dataSource.id])}`)).data;
  const [stops, order, old] = shown.tasks.filter((task) => task.project === dataSource.id), id = (n) => `${dataSource.id}-${n}`;
  assert.equal(shown.tasks.length, 4);
  assert.deepEqual([stops.id, stops.key, stops.title, stops.type, stops.status, stops.priority, stops.assignee, stops.due, stops.tags, stops.body], [id(1), "OPS-1", "Robot stops", "bug", "in-progress", "urgent", "Ada", "2027-01-08", ["line-3"], "It stops."]);
  assert.deepEqual(stops.source, { provider: "jira", key: "OPS-1", external_id: "1", url: `${jira.site}/browse/OPS-1`, status: "In Review", read_only: true, fields: ["start", "due", "start_time", "due_time"] });
  assert.deepEqual([order.type, order.status, order.priority, order.assignee, order.due], ["epic", "todo", "none", "", null]);
  assert.deepEqual([old.type, old.status, old.parent], ["task", "done", id(2)]);
  const { homes, statuses, done } = shown.project.schema;
  assert.deepEqual([homes[dataSource.id].title, homes[dataSource.id].statuses, homes[dataSource.id].done], ["Work", ["todo", "in-progress", "done"], ["done"]]);
  assert.deepEqual([statuses, done], [homes[garden.id].statuses, ["done"]], "Jira adds no column to those of a usual project");
  assert.deepEqual(shown.data_sources.map(({ id, write }) => [id, write]), [[garden.id, true], [dataSource.id, false]]);
  assert.deepEqual(shown.project.saved_view.data_sources.map((one) => one.project), [garden.id], "the settings of the view keep projects and other data sources apart");
  assert.deepEqual([shown.project.saved_view.new_cards, shown.unavailable], [garden.id, 0]);
});

test("fields that the projects do not use stay off beside Jira", async (t) => {
  const jira = await jiraServer(t), { store, call, garden, add, savedView } = await start(t), dataSource = (await add(jira.site)).data, project = (await store.snapshot(garden.id)).project;
  await store.updateProject(garden.id, { schema: { ...project.schema, off: ["estimate", "priority"] }, revision: project.revision });
  assert.deepEqual((await call("GET", `/projects/${await savedView([dataSource.id])}`)).data.project.schema.off, ["estimate"], "Jira has a priority and no estimate");
});

test("no note has the e-mail, the token or an issue", async (t) => {
  const jira = await jiraServer(t), { root, call, add, savedView } = await start(t), dataSource = (await add(jira.site)).data;
  await call("GET", `/projects/${await savedView([dataSource.id])}`);
  for (const one of await fs.readdir(root, { recursive: true, withFileTypes: true })) if (one.isFile()) {
    const text = await fs.readFile(path.join(one.parentPath, one.name), "latin1");
    for (const secret of [EMAIL, TOKEN, "Robot stops"]) assert.ok(!text.includes(secret), `${one.name} has ${secret}`);
  }
});

test("a connection that gives no issues is not saved, and the message says why", async (t) => {
  const jira = await jiraServer(t), { call, add } = await start(t);
  for (const [site, more, words] of [[jira.site, { token: "wrong" }, /refused the e-mail or the API token/], [jira.site, { jql: "nonsense = 1" }, /Field 'nonsense' does not exist/], [`${jira.site}/moved`, {}, null],
    [jira.site, { jql: " " }, /query/], [jira.site, { token: "" }, /API token/], ["", {}, /address of your Jira/], ["javascript:alert(1)", {}, /address of your Jira/], ["http://jira.example", {}, /address of your Jira/], ["http://127.0.0.1:1", {}, /cannot reach Jira/]]) {
    const { status, data } = await add(site, more);
    if (!words) { assert.equal(data.site, jira.site, "only the origin of the address counts"); await call("DELETE", `/organisations/o-default/data-sources/${data.id}`, {}); continue; }
    assert.equal(status, 400, site);
    assert.match(data.error, words);
    assert.ok(!data.error.includes(TOKEN) && !data.error.includes(EMAIL));
  }
  jira.status = 302;
  assert.match((await add(jira.site)).data.error, /goes on to another/, "the token does not follow a redirect");
  assert.equal((await call("GET", "/organisations/o-default")).data.data_sources, undefined);
});

test("the server sends no token to a computer beside it", async (t) => {
  const jira = await jiraServer(t), { add } = await start(t, { dataSources: {} });
  assert.equal((await add(jira.site)).status, 400);
  assert.equal(jira.reads, 0);
});

test("an editor cannot use the token of another person for a query of their own", async (t) => {
  const jira = await jiraServer(t), { call, add } = await start(t, { accounts: true }), dataSource = (await add(jira.site, {}, "editor")).data, url = `/organisations/o-default/data-sources/${dataSource.id}`;
  const change = (body, who) => call("PATCH", url, body, who);
  const { status, data } = await change({ jql: "project = HR" }, "second");
  assert.equal(status, 403);
  assert.match(data.error, /Another person/);
  assert.ok(!jira.asked.includes("project = HR"), "Jira got no question");
  assert.equal((await change({ title: "Robots" }, "second")).data.title, "Robots", "the name needs no token");
  assert.equal((await change({ jql: "project = OPS" }, "editor")).data.jql, "project = OPS", "their own token stays");
  assert.equal((await change({ jql: "project = HR", email: EMAIL, token: TOKEN }, "second")).data.jql, "project = HR", "with a token of their own");
  assert.equal((await change({ jql: "project = OPS" }, "editor")).status, 403, "the token is now that of the other person");
});

test("a host that follows a redirect sends the token to no other address", async () => {
  const asked = [], from = (answer) => readJira(async (url, headers) => { asked.push(headers.authorization); return { status: 200, text: JSON.stringify(answer) }; }, { site: "https://old.example", email: "a", token: "b" }, "x");
  await assert.rejects(from({ baseUrl: "https://new.example" }), /goes on to another/);
  await assert.rejects(from({ baseUrl: "https://old.example.evil.example" }), /goes on to another/);
  await assert.rejects(from({}), /There is no Jira/);
  assert.deepEqual(asked, [undefined, undefined, undefined]);
  asked.length = 0;
  await from({ baseUrl: "https://own.example", displayUrl: "https://old.example", isLast: true });
  assert.equal(asked.filter(Boolean).length, 2, "an address of its own domain is good");
});

test("an answer without an end stops, and long or strange values do no harm", async () => {
  let asked = 0;
  const key = { site: "https://x.example", email: "a", token: "b" }, read = async (page) => JSON.parse(await readJira(async (url) => ({ status: 200, text: JSON.stringify(url.includes("/search/") ? page(asked++) : { baseUrl: key.site }) }), key, "x"));
  assert.deepEqual(await read(() => ({ issues: [], nextPageToken: "again" })), { cards: [], more: true });
  assert.ok(asked < 100, `${asked} requests`);
  const long = "x".repeat(100_000), { cards: [one, two] } = await read(() => ({ issues: [
    { id: "1", key: long, fields: { summary: long, status: { name: long }, assignee: { displayName: long }, labels: [long, ...Array(500).fill("label")] } }, { id: "2", key: "OPS-2", fields: { labels: "text" } }], isLast: true }));
  assert.ok(JSON.stringify(one).length < 5000, `${JSON.stringify(one).length} characters`);
  assert.deepEqual([one.tags.length, two.tags], [50, []]);
});

test("an open page gets the cards of a changed query and the new name of a data source", async (t) => {
  const jira = await jiraServer(t), { call, add, savedView } = await start(t), dataSource = (await add(jira.site)).data, id = await savedView([dataSource.id]), url = `/organisations/o-default/data-sources/${dataSource.id}`;
  for (const change of [{ jql: "project = OPS" }, { title: "Robots" }]) {
    const { version } = (await call("GET", `/projects/${id}`)).data;
    assert.equal((await call("GET", `/projects/${id}/delta?since=${version}`)).data.full, false);
    await call("PATCH", url, change);
    assert.equal((await call("GET", `/projects/${id}/delta?since=${version}`)).data.full, true, JSON.stringify(change));
  }
});

test("a data source that fails says so, and the others show", async (t) => {
  const jira = await jiraServer(t), { root, store, call, add, savedView } = await start(t), [one, two] = [(await add(jira.site)).data, (await add(jira.site, { title: "Other" })).data];
  const dataSources = new DataSources(store, { get: async () => { throw new Error("no network"); }, links: { get: async (id) => (id === one.id ? "https://calendar.example/a.ics" : JSON.stringify({ site: jira.site, email: EMAIL, token: TOKEN })) }, saved: { get: async (id) => (id === two.id ? "{damaged" : null), set: async () => {} } });
  const known = outsideSources((await call("GET", "/organisations/o-default")).data), issues = await dataSources.cards(known);
  assert.deepEqual(issues.map(({ data_source: dataSource, cards }) => [dataSource.title, cards.length, Boolean(dataSource.error)]), [["Work", 0, true], ["Other", 0, true]]);
  assert.equal(await dataSources.newer(known, 0), false);
});

test("a change that comes while an answer waits for a source reaches the page", async (t) => {
  const jira = await jiraServer(t), { store, add, savedView, garden } = await start(t), dataSource = (await add(jira.site)).data, id = await savedView([dataSource.id]);
  let answer;
  const slow = { cards: async () => { const [{ id: card, revision }] = (await store.snapshot(garden.id)).tasks; await store.updateTask(garden.id, card, { title: "Plant", revision }); return []; } };
  const record = await store.read(store.file(id, "project"));
  await savedViewRequest({ store, dataSources: slow, auth: { allow: () => true }, user: null, method: "GET", project: id, url: new URL("http://x"), json: (_status, data) => { answer = data; } }, record);
  assert.ok(answer.version < store.version, "the page asks for this change again");
});

test("a change of the query keeps the token, and a change of the site needs it again", async (t) => {
  const jira = await jiraServer(t), { call, add, savedView } = await start(t), dataSource = (await add(jira.site)).data, id = await savedView([dataSource.id]), url = `/organisations/o-default/data-sources/${dataSource.id}`;
  await call("GET", `/projects/${id}`);
  assert.equal((await call("PATCH", url, { title: "Robots", jql: "project = OPS" })).data.jql, "project = OPS");
  assert.equal(jira.asked.at(-1), "project = OPS");
  assert.equal((await call("GET", `/projects/${id}`)).data.data_sources[1].title, "Robots");
  assert.match((await call("PATCH", url, { jql: "nonsense = 1" })).data.error, /does not exist/);
  const other = await call("PATCH", url, { site: "https://other.example" });
  assert.deepEqual([other.status, /API token/.test(other.data.error)], [400, true], "a token goes only to the site that it is for");
  assert.equal((await call("GET", "/organisations/o-default")).data.data_sources[0].site, jira.site);
});

test("nobody changes an issue in Pencils, and a new card never goes to Jira", async (t) => {
  const jira = await jiraServer(t), { call, garden, add, savedView } = await start(t), dataSource = (await add(jira.site)).data, id = await savedView([dataSource.id]);
  for (const [method, url] of [["PATCH", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`], ["PATCH", `/projects/${id}/tasks/${dataSource.id}-1`], ["GET", `/projects/${dataSource.id}`]]) assert.ok((await call(method, url, method === "PATCH" ? { title: "x" } : undefined)).status >= 400, url);
  assert.equal((await call("POST", `/projects/${id}/tasks`, { title: "x", project: dataSource.id })).status, 400);
  assert.equal((await call("POST", `/projects/${id}/tasks`, { title: "x" })).data.project, garden.id);
  const only = await savedView([dataSource.id], []), shown = (await call("GET", `/projects/${only}`)).data;
  assert.deepEqual([shown.tasks.length, shown.project.saved_view.new_cards], [3, null], "a view can have Jira only");
  assert.equal((await call("POST", `/projects/${only}/tasks`, { title: "x" })).status, 400);
});

test("the page gets new issues without a wait, and an error keeps the issues of the last time", async (t) => {
  const jira = await jiraServer(t), { store, call, add, savedView } = await start(t), dataSource = (await add(jira.site)).data, id = await savedView([dataSource.id]);
  const first = (await call("GET", `/projects/${id}`)).data, now = Date.now, changes = [];
  store.events.on("change", (_version, change) => changes.push(change.project));
  const since = (data) => call("GET", `/projects/${id}/delta?since=${data.version}`).then((answer) => answer.data);
  assert.deepEqual((await since(first)).records, []);
  t.after(() => { Date.now = now; });
  Date.now = () => now() + 16 * 60_000;
  let go;
  jira.slow = new Promise((done) => { go = done; });
  jira.issues = [issue(1, "Robot runs again", { updated: "2027-01-01T10:00:00.000+0000" })];
  assert.deepEqual((await since(first)).records, [], "a slow Jira does not keep the page waiting");
  assert.deepEqual(changes, []);
  go();
  await later(() => changes.includes(dataSource.id));
  assert.equal((await since(first)).full, true);
  const second = (await call("GET", `/projects/${id}`)).data;
  assert.deepEqual(second.tasks.filter((task) => task.project === dataSource.id).map((task) => task.title), ["Robot runs again"]);
  assert.deepEqual((await since(second)).records, []);
  // The same issues again are no change for the page.
  Date.now = () => now() + 32 * 60_000;
  const reads = jira.reads;
  await since(second);
  await later(() => jira.reads > reads);
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(changes.length, 1);
  jira.status = 503;
  Date.now = () => now() + 48 * 60_000;
  await since(second);
  await later(() => changes.length === 2);
  const third = (await call("GET", `/projects/${id}`)).data;
  assert.match(third.outside[0].error, /error 503/);
  assert.ok(third.outside[0].at > 0);
  assert.equal(third.tasks.filter((task) => task.project === dataSource.id).length, 1);
});

test("a very large query shows its first part and says so", async (t) => {
  const jira = await jiraServer(t), { call, add, savedView } = await start(t);
  jira.page = 100;
  jira.issues = Array.from({ length: 1001 }, (_, i) => issue(i + 1, `Issue ${i + 1}`));
  const dataSource = (await add(jira.site)).data, shown = (await call("GET", `/projects/${await savedView([dataSource.id], [])}`)).data;
  assert.deepEqual([shown.tasks.length, shown.outside[0].more], [1000, true]);
});

test("a viewer sees the issues and cannot change the data source", async (t) => {
  const jira = await jiraServer(t), { call, add, savedView } = await start(t, { accounts: true });
  assert.equal((await add(jira.site, {}, "viewer")).status, 403);
  const dataSource = (await add(jira.site, {}, "editor")).data, shown = (await call("GET", `/projects/${await savedView([dataSource.id])}`, undefined, "viewer")).data;
  assert.equal(shown.tasks.filter((task) => task.project === dataSource.id).length, 3);
  assert.equal((await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { jql: "project = X" }, "viewer")).status, 403);
});

test("a device uses its copy without a network, and not after another device changed the query", async (t) => {
  const jira = await jiraServer(t), { store } = await start(t), links = new Map(), saved = new Map(), map = (of) => ({ get: async (id) => of.get(id), set: async (id, value) => void of.set(id, value) });
  const host = { get: async (url, headers) => { const answer = await fetch(url, { headers }); return { status: answer.status, text: await answer.text() }; }, links: map(links), saved: map(saved) };
  const first = new DataSources(store, host), made = await first.save("o-default", await first.prepare("o-default", { kind: "jira", title: "Work", site: jira.site, email: EMAIL, token: TOKEN, jql: QUERY }));
  const offline = () => new DataSources(store, { ...host, get: async () => { throw new Error("offline"); } }), cards = async (dataSources, dataSource = made) => (await dataSources.cards([dataSource]))[0];
  assert.equal((await cards(offline())).cards.length, 3);
  const changed = await cards(offline(), { ...made, jql: "project = OPS" });
  assert.deepEqual([changed.cards.length, changed.data_source.error], [0, "Pencils cannot reach Jira."]);
  jira.asked.length = 0;
  await cards(first, { ...made, jql: "project = OPS" });
  assert.deepEqual(jira.asked.slice(0, 1), ["project = OPS"]);
  // The site in the note is another one: the token stays here.
  const moved = await cards(first, { ...made, site: "https://other.example" });
  assert.deepEqual([moved.cards.length, /does not have the API token/.test(moved.data_source.error)], [0, true]);
  links.clear();
  assert.match((await cards(new DataSources(store, host))).data_source.error, /does not have the API token/, "another device needs the token too");
});
