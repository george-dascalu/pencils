// A calendar link is a data source of the organisation: a saved view shows its events, and no note has its link or its data.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { DataSources } from "../server/data-sources.js";

const PASSWORD = "test-password-long", LINK = "secret-address-7781";
const text = (title = "Call with the team") => ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:call", `SUMMARY:${title}`, "DTSTART:20270104T150000Z", "DTEND:20270104T153000Z", "RRULE:FREQ=WEEKLY;COUNT=3", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
// The calendar that another program keeps.
async function calendarServer(t) {
  const remote = { text: text(), status: 200, reads: 0 };
  const server = http.createServer((req, res) => {
    remote.reads++;
    if (req.url === "/moved.ics") return res.writeHead(302, { location: `/${LINK}.ics` }).end();
    if (req.url.split("?")[0] !== `/${LINK}.ics`) return res.writeHead(200, { "Content-Type": "text/html" }).end("<html>Sign in</html>");
    res.writeHead(remote.status, { "Content-Type": "text/calendar" }).end(remote.text);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
  return Object.assign(remote, { base: `http://127.0.0.1:${server.address().port}`, link: `http://127.0.0.1:${server.address().port}/${LINK}.ics` });
}
async function start(t, { accounts = false, dataSources = { allowPrivate: true } } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-data-sources-")), store = new Store(root);
  await store.init();
  const auth = new Auth(store, accounts), cookies = {}, garden = await store.createProject({ title: "Garden", key: "GAR" });
  if (accounts) for (const [username, role] of [["editor", "editor"], ["viewer", "viewer"]]) await auth.save({ username, password: PASSWORD, admin: false, organisations: { "o-default": role } });
  const server = createServer(store, { auth, dataSources });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { store.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)); await fs.rm(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  if (accounts) for (const username of ["editor", "viewer"]) cookies[username] = (await fetch(`${base}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: PASSWORD }) })).headers.get("set-cookie").split(";")[0];
  const call = async (method, url, body, who) => {
    const answer = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(who && { Cookie: cookies[who] }) }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json() };
  };
  return { root, store, call, garden, add: (link, who) => call("POST", "/organisations/o-default/data-sources", { kind: "calendar", title: "Work", link }, who) };
}
const WEEK = "from=2027-01-04&to=2027-01-10&zone=Europe/London";
const everyFile = async (root, skip) => (await fs.readdir(root, { recursive: true, withFileTypes: true })).filter((one) => one.isFile() && !skip.includes(one.name)).map((one) => path.join(one.parentPath, one.name));

test("a saved view shows the events of a calendar, and no note has its link or its events", async (t) => {
  const remote = await calendarServer(t), { root, call, garden, add } = await start(t);
  const dataSource = await add(remote.link);
  assert.equal(dataSource.status, 201);
  assert.deepEqual(Object.keys(dataSource.data).sort(), ["color", "id", "kind", "title"], "the answer does not give the link back");
  const savedView = (await call("POST", "/projects", { title: "My week", saved_view: { data_sources: [{ project: garden.id }], outside: [dataSource.data.id] } })).data.id;
  const shown = (await call("GET", `/projects/${savedView}`)).data;
  assert.deepEqual([shown.outside, shown.project.saved_view.outside], [[dataSource.data], [dataSource.data.id]]);
  assert.deepEqual(shown.tasks, [], "an event is not a card");
  const { data } = await call("GET", `/projects/${savedView}/events?${WEEK}`);
  assert.deepEqual(data.events.map(({ title, start, start_time, due_time, data_source: dataSource }) => [title, start, start_time, due_time, dataSource]), [["Call with the team", "2027-01-04", "15:00", "15:30", dataSource.data.id]]);
  assert.deepEqual([data.data_sources[0].title, data.data_sources[0].error], ["Work", null]);
  assert.equal(remote.reads, 1, "the copy answers for the next 15 minutes");
  for (const file of await everyFile(root, [])) {
    const saved = await fs.readFile(file, "latin1");
    assert.ok(!saved.includes(LINK) && !saved.includes("Call with the team"), `${file} has data of the calendar`);
  }
  assert.ok((await call("GET", "/organisations/o-default")).data.data_sources[0].title === "Work");
});

test("a link that gives no calendar is not saved", async (t) => {
  const remote = await calendarServer(t), { call, add } = await start(t);
  for (const [link, words] of [[`${remote.base}/other`, /not a calendar/], ["ftp://example.test/a.ics", /full link/], ["", /full link/], ["http://127.0.0.1:1/x.ics", /cannot reach/]]) {
    const { status, data } = await add(link);
    assert.ok(status >= 400 && words.test(data.error), `${link}: ${status} ${data.error}`);
  }
  remote.status = 404;
  assert.match((await add(remote.link)).data.error, /no calendar at this link/);
  assert.equal((await call("GET", "/organisations/o-default")).data.data_sources, undefined);
  remote.status = 200;
  assert.equal((await add(`${remote.base}/moved.ics`)).status, 201, "a link that goes on to another address");
});

test("the server does not read a private address or an address without a lock", async (t) => {
  const remote = await calendarServer(t), { add } = await start(t, { dataSources: {} });
  assert.match((await add(remote.link)).data.error, /https/);
  assert.match((await add(remote.link.replace("http:", "https:"))).data.error, /Private and local/);
  assert.equal(remote.reads, 0);
});

test("a calendar that does not answer keeps its last events and says so", async (t) => {
  const remote = await calendarServer(t), { store } = await start(t), links = new Map(), saved = new Map();
  const host = { get: async (url) => { const answer = await fetch(url); return { status: answer.status, text: await answer.text() }; }, links: { get: async (id) => links.get(id), set: async (id, link) => void links.set(id, link) }, saved: { get: async (id) => saved.get(id), set: async (id, value) => void saved.set(id, value) } };
  const dataSources = new DataSources(store, host), made = await dataSources.save("o-default", await dataSources.prepare("o-default", { kind: "calendar", title: "Work", link: remote.link })), ask = (from) => from.events([made], { from: "2027-01-04", to: "2027-01-10", zone: "UTC" });
  assert.equal((await ask(dataSources)).events.length, 1);
  remote.status = 403;
  dataSources.copies.get(made.id).tried = 0;
  const later = await ask(dataSources);
  assert.equal(later.events.length, 1);
  assert.match(later.data_sources[0].error, /refused this link/);
  // The copy of the device is there after a restart, also without a network.
  const again = new DataSources(store, { ...host, get: async () => { throw new Error("offline"); } });
  assert.equal((await ask(again)).events.length, 1);
  saved.clear(); links.clear();
  const other = await ask(new DataSources(store, host));
  assert.deepEqual([other.events, /does not have the link/.test(other.data_sources[0].error)], [[], true], "another device needs the link too");
});

test("a changed name keeps the link, and a deleted calendar leaves its saved views", async (t) => {
  const remote = await calendarServer(t), { root, store, call, garden, add } = await start(t), { id } = (await add(remote.link)).data;
  const savedView = (await call("POST", "/projects", { title: "My week", saved_view: { data_sources: [{ project: garden.id }], outside: [id] } })).data.id;
  const renamed = await call("PATCH", `/organisations/o-default/data-sources/${id}`, { title: "Team", color: "#aa3366" });
  assert.deepEqual(renamed.data, { id, kind: "calendar", title: "Team", color: "#aa3366" });
  assert.equal((await call("GET", `/projects/${savedView}/events?${WEEK}`)).data.events.length, 1);
  const organisation = await store.getOrganisation("o-default");
  await store.mutate(() => store.updateOrganisation("o-default", { title: "New name", revision: organisation.revision }));
  assert.equal((await store.getOrganisation("o-default")).data_sources.length, 1, "a change of the organisation keeps its data sources");
  assert.equal((await call("DELETE", `/organisations/o-default/data-sources/${id}`, {})).status, 200);
  assert.equal((await store.getOrganisation("o-default")).data_sources, undefined);
  const shown = (await call("GET", `/projects/${savedView}`)).data;
  assert.deepEqual([shown.outside, shown.project.saved_view.outside, shown.unavailable], [[], [], 0]);
  assert.deepEqual((await call("GET", `/projects/${savedView}/events?${WEEK}`)).data, { data_sources: [], events: [] });
  assert.equal(await fs.readFile(path.join(root, ".pencils", "data-source-links.json"), "utf8"), "{}");
});

test("a person who cannot change the organisation cannot add a calendar, and can see its events", async (t) => {
  const remote = await calendarServer(t), { call, garden, add } = await start(t, { accounts: true });
  assert.equal((await add(remote.link, "viewer")).status, 403);
  assert.equal(remote.reads, 0);
  const { id } = (await add(remote.link, "editor")).data;
  const savedView = (await call("POST", "/projects", { title: "My week", organisation: "o-default", saved_view: { data_sources: [{ project: garden.id }], outside: [id] } }, "editor")).data.id;
  assert.equal((await call("GET", `/projects/${savedView}/events?${WEEK}`, undefined, "viewer")).data.events.length, 1);
  assert.equal((await call("GET", `/projects/${savedView}/events?${WEEK}`)).status, 401);
  assert.equal((await call("GET", `/projects/${garden.id}/events?${WEEK}`, undefined, "editor")).status, 404);
  for (const query of ["", "from=2027-01-01&to=2032-01-01", "from=x&to=y", `${WEEK}&zone=Nowhere/Here`.replace("&zone=Europe/London", "")]) assert.equal((await call("GET", `/projects/${savedView}/events?${query}`, undefined, "editor")).status, 400, query);
});

test("a person of one organisation cannot delete a data source of another one", async (t) => {
  const remote = await calendarServer(t), { store, call, add } = await start(t), other = await store.mutate(() => store.createOrganisation({ title: "Other" })), { id } = (await add(remote.link)).data;
  assert.equal((await call("DELETE", `/organisations/${other.id}/data-sources/${id}`, {})).status, 404);
  const { data } = await call("GET", "/organisations/o-default");
  assert.equal(data.data_sources.length, 1);
  assert.equal((await call("PATCH", `/organisations/o-default/data-sources/${id}`, { title: "Work 2" })).status, 200);
});

test("a slow calendar holds back neither the page nor the other calendars, and a broken secret stops only its own", async (t) => {
  const remote = await calendarServer(t), { store } = await start(t), links = new Map(), host = (more) => ({ patience: 60, links: { get: async (id) => { const link = links.get(id); if (link === "broken") throw new Error("No key"); return link || null; }, set: async (id, link) => void links.set(id, link) },
    get: async (url) => { const answer = await fetch(url); return { status: answer.status, text: await answer.text() }; }, ...more });
  const made = new DataSources(store, host()), dataSources = [];
  for (const title of ["Fast", "Slow", "Broken"]) dataSources.push(await made.save("o-default", await made.prepare("o-default", { kind: "calendar", title, link: `${remote.link}?${title}` })));
  links.set(dataSources[2].id, "broken");
  let go;
  const wait = new Promise((done) => { go = done; }), { get } = host(), after = new DataSources(store, host({ get: async (url) => { if (url.includes("Slow")) await wait; return get(url); } }));
  const ask = () => after.events(dataSources, { from: "2027-01-04", to: "2027-01-10", zone: "UTC" });
  const first = await ask();
  assert.deepEqual([first.events.map((one) => one.data_source), first.data_sources.map((one) => one.reading)], [[dataSources[0].id], [false, true, false]]);
  assert.match(first.data_sources[2].error, /does not have the link/);
  assert.ok(!first.data_sources[2].error.includes("No key"));
  go();
  await new Promise((done) => setTimeout(done, 50));
  assert.equal((await ask()).events.length, 2);
});

test("an old read that ends late does not replace the copy of a new link", async (t) => {
  const remote = await calendarServer(t), { store } = await start(t), links = new Map(), saved = new Map(), map = (of) => ({ get: async (id) => of.get(id), set: async (id, value) => void of.set(id, value) });
  let go;
  const wait = new Promise((done) => { go = done; }), dataSources = new DataSources(store, { patience: 20, links: map(links), saved: map(saved), get: async (url) => { const answer = await fetch(remote.link), old = url.endsWith("old"); if (old && saved.size) await wait; return { status: answer.status, text: (await answer.text()).replace("Call with the team", old ? "Old" : "New") }; } });
  const dataSource = await dataSources.save("o-default", await dataSources.prepare("o-default", { kind: "calendar", title: "Work", link: `${remote.link}?old` }));
  dataSources.copies.get(dataSource.id).tried = 0;
  await dataSources.events([dataSource], { from: "2027-01-04", to: "2027-01-10", zone: "UTC" }); // it starts the read that ends late
  await dataSources.save("o-default", await dataSources.prepare("o-default", { link: `${remote.link}?new` }, dataSource.id));
  go();
  await new Promise((done) => setTimeout(done, 50));
  assert.match(saved.get(dataSource.id), /SUMMARY:New/);
});
