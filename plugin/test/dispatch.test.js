// The same question to the server and to the plugin gives the same answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Store } from "../../server/store.js";
import { createServer } from "../../server/http/application.js";
import { DataSources } from "../../server/data-sources.js";
import { dispatch } from "../dist/dispatch.mjs";

test("each GET of a tab has the answer of the server", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-"));
  const online = new Store(root), project = await online.demo({}), id = project.id ?? project.project?.id;
  const full = await online.snapshot(id), card = full.tasks[0], board = full.boards[0], document = full.documents[0];
  const picture = await online.mutate(() => online.attach(id, { name: "dot.png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }));
  const server = createServer(online), store = new Store(root, { readOnly: true, adapter: true });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { await new Promise((done) => server.close(done)); await fs.rm(root, { recursive: true, force: true }); });
  const address = `http://127.0.0.1:${server.address().port}`, own = ({ version, ...rest }) => rest; // each store has its own count
  for (const url of [
    "/api/projects", "/api/organisations", "/api/organisations/o-default", "/api/overview", `/api/projects/${id}`, `/api/projects/${id}/trash`, `/api/projects/${id}/delta?since=1`, "/api/project-key?key=NEW", "/api/project-key?key=1",
    `/api/projects/${id}?boards=summary`, `/api/projects/${id}?boards=summary&board=${board.id}`,
    `/api/projects/${id}/tasks/${card.id}`, `/api/projects/${id}/boards/${board.id}`, `/api/projects/${id}/boards/${board.id}/operations`,
    ...(document ? [`/api/projects/${id}/documents/${document.id}`] : []), `/api/projects/${id}/tasks/t-none`, `/api/history?file=${encodeURIComponent(card.file)}`, "/api/nothing",
  ]) {
    const there = await fetch(address + url), here = await dispatch(store, { url });
    assert.equal(here.status, there.status, url);
    assert.deepEqual(own(JSON.parse(here.body)), own(await there.json()), url);
  }
  // The answers that the plugin gives itself have the form of the server's.
  for (const url of ["/api/session", "/api/health", "/api/bookmarks", "/api/bar", "/api/hotkeys", "/api/search-items", "/api/home", "/api/visits?days=30"]) {
    const [there, here] = [await (await fetch(address + url)).json(), JSON.parse((await dispatch(store, { url })).body)], form = (value) => Object.entries(value).map(([key, one]) => [key, Array.isArray(one) ? "list" : typeof one]).sort();
    for (const field of form(there)) assert.ok(form(here).some((one) => String(one) === String(field)), `${url}: ${field}`);
  }
  const url = `/api/projects/${id}/attachments/${(picture.file ?? picture.path ?? picture.name).split("/").at(-1)}`;
  assert.deepEqual(Buffer.from((await dispatch(store, { url })).body), Buffer.from(await (await fetch(address + url)).arrayBuffer()));
});

test("each write of a tab has the answer of the server, and leaves the same notes", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-")), roots = ["there", "here"].map((name) => path.join(base, name)), first = new Store(roots[0]), { id } = await first.createProject({ title: "Garden" });
  const cards = [await first.createTask(id, { title: "Dig" }), await first.createTask(id, { title: "Plant" })], [one, two] = cards.map((card) => card.id);
  await fs.cp(roots[0], roots[1], { recursive: true });
  const server = createServer(new Store(roots[0])), store = new Store(roots[1], { adapter: true });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { await new Promise((done) => server.close(done)); await fs.rm(base, { recursive: true, force: true }); });
  const address = `http://127.0.0.1:${server.address().port}`, at = `/api/projects/${id}`, sides = [
    async (method, url, body) => { const answer = await fetch(address + url, { method, body, headers: { "Content-Type": "application/json" } }); return { status: answer.status, body: await answer.text() }; },
    (method, url, body) => dispatch(store, { method, url, body }),
  ];
  // The two sides make their own IDs, times and revisions.
  const plain = (text) => text.replace(/\b(?!t-none)([a-z])-[0-9a-f]{8}(-[0-9a-f-]+)?(?![\w-])/g, (all) => (cards.some((card) => card.id === all) || all === id ? all : "ID")).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/\b[0-9a-f]{64}\b/g, "HASH").replace(/"version":\d+/g, "");
  const made = [{}, {}]; // the last answer of each side
  const both = async (method, url, body, name = `${method} ${url}`) => {
    const [there, here] = await Promise.all(sides.map(async (ask, side) => {
      const value = (part) => (typeof part === "function" ? part(made[side]) : part), answer = await ask(method, at + value(url), body === undefined ? undefined : JSON.stringify(value(body)));
      if (answer.status < 300) made[side] = JSON.parse(answer.body);
      return answer;
    }));
    assert.deepEqual([here.status, plain(here.body)], [there.status, plain(there.body)], String(name));
    return there.status;
  };
  assert.equal(await both("PATCH", `/tasks/${one}`, { priority: "high", tags: ["bed"], due: "2026-12-30", revision: cards[0].revision }), 200);
  assert.equal(await both("PATCH", `/tasks/${one}`, { priority: "low", revision: cards[0].revision }, "an old revision"), 409);
  assert.equal(await both("PATCH", `/tasks/${one}`, (last) => ({ comments: [{ id: "c-1", author: "Ada", created: "2026-12-30T10:00:00.000Z", text: "Hello" }], revision: last.revision })), 200);
  assert.equal(await both("PATCH", `/tasks/${one}`, (last) => ({ status: "done", recurrence: { unit: "week", interval: 1 }, revision: last.revision })), 200);
  for (const wrong of [{ title: "" }, { title: 5 }, { title: "x".repeat(301) }, { body: "x".repeat(200_001) }, { body: null }, { folder: 5 }, { priority: "now" }, { priority: 4 }, { revision: 1 }, { status: "never" }, { due: "soon" }, { parent: two, dependencies: ["t-none"] }, { title: "😀".repeat(300) }])
    await both("PATCH", `/tasks/${two}`, { revision: cards[1].revision, ...wrong }, JSON.stringify(wrong).slice(0, 60));
  for (const wrong of [[], "text", 5]) assert.equal(await both("POST", "/tasks", wrong), 400);
  assert.equal(await both("POST", "/tasks", { title: "Huge", more: "x".repeat(2_000_000) }), 413);
  assert.equal(await both("POST", "/tasks", { title: "Water", subtasks: [{ title: "Fill the can" }], parent: two }), 201);
  assert.equal(await both("DELETE", (last) => `/tasks/${last.id}`, (last) => ({ revision: last.revision }), "a card with a subtask"), 400);
  assert.equal(await both("POST", "/tasks", { title: "Weed", type: "task" }), 201);
  assert.equal(await both("DELETE", (last) => `/tasks/${last.id}`, (last) => ({ revision: last.revision })), 200);
  assert.equal(await both("POST", "/documents", { title: "Plan", body: "# Spring" }), 201);
  assert.equal(await both("PATCH", (last) => `/documents/${last.id}`, (last) => ({ body: "# Summer", revision: last.revision })), 200);
  assert.equal(await both("POST", "/boards", { title: "Beds" }), 201);
  assert.equal(await both("POST", "/attachments", { name: "note.txt", data: "SGVsbG8=" }), 201);
  assert.equal(await both("POST", "/attachments", { name: "run.exe", data: "SGVsbG8=" }), 400);
  assert.equal(await both("PATCH", "", (last) => ({ title: "Other", revision: "0" })), 409);
  assert.equal(await both("DELETE", "/nothing/x", {}), 404);
  const notes = async (root) => (await Promise.all((await fs.readdir(root, { recursive: true })).filter((name) => /^(Projects|Organisations)\/.*\.(md|canvas)$/.test(name)).map(async (name) => plain(`${name}\n${await fs.readFile(path.join(root, name), "utf8")}`)))).sort();
  assert.deepEqual(await notes(roots[1]), await notes(roots[0]));
});

test("a saved view of a tab has the answers of the server, and a new card goes to its project", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-")), roots = ["there", "here"].map((name) => path.join(base, name)), first = new Store(roots[0]);
  const garden = await first.createProject({ title: "Garden" }), house = await first.createProject({ title: "House" });
  const beans = await first.createTask(garden.id, { title: "Plant" }), savedView = await first.createProject({ title: "My week", saved_view: { data_sources: [{ project: garden.id, show: "open" }, { project: house.id, show: "all" }], new_cards: house.id } });
  await fs.cp(roots[0], roots[1], { recursive: true });
  const server = createServer(new Store(roots[0])), store = new Store(roots[1], { adapter: true });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { await new Promise((done) => server.close(done)); await fs.rm(base, { recursive: true, force: true }); });
  const address = `http://127.0.0.1:${server.address().port}/api/projects/${savedView.id}`;
  const both = async (method, url, body) => {
    const there = await fetch(address + url, { method, ...(body && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }), here = await dispatch(store, { method, url: `/api/projects/${savedView.id}${url}`, body: body && JSON.stringify(body) });
    assert.equal(here.status, there.status, `${method} ${url}`);
    return [JSON.parse(here.body), await there.json()];
  };
  const same = ({ version, ...rest }) => rest, [here, there] = await both("GET", "");
  assert.deepEqual(same(here), same(there));
  assert.deepEqual([here.tasks.map(({ title }) => title), here.data_sources.map(({ title }) => title)], [["Plant"], ["Garden", "House"]]);
  const [refused] = await both("GET", `/tasks/${beans.id}`);
  assert.match(refused.error, /A view shows the cards of other projects/);
  const [made] = await both("POST", "/tasks", { title: "Paint" });
  assert.equal(made.project, house.id);
  const [delta] = await both("GET", `/delta?since=${here.version}`);
  assert.deepEqual(delta.records.map(({ value }) => value.title), ["Paint"]);
});

test("a calendar of a saved view has the same answers in the plugin and on the server, and its link is in no note", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-")), roots = ["there", "here"].map((name) => path.join(base, name)), first = new Store(roots[0]);
  const garden = await first.createProject({ title: "Garden" }), week = await first.createProject({ title: "Week", saved_view: { data_sources: [{ project: garden.id }] } });
  await fs.cp(roots[0], roots[1], { recursive: true });
  const feed = http.createServer((_req, res) => res.end("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Call\r\nDTSTART;VALUE=DATE:20270105\r\nEND:VEVENT\r\nEND:VCALENDAR"));
  const server = createServer(new Store(roots[0]), { dataSources: { allowPrivate: true } }), store = new Store(roots[1], { adapter: true });
  for (const one of [feed, server]) await new Promise((done) => one.listen(0, "127.0.0.1", done));
  t.after(async () => { for (const one of [feed, server]) { one.closeAllConnections(); await new Promise((done) => one.close(done)); } await fs.rm(base, { recursive: true, force: true }); });
  const link = `http://127.0.0.1:${feed.address().port}/private-7781`, links = new Map();
  store.dataSources = new DataSources(store, { get: async (url) => { const answer = await fetch(url); return { status: answer.status, text: await answer.text() }; }, links: { get: async (id) => links.get(id), set: async (id, text) => links.set(id, text) } });
  const sides = [
    async (method, url, body) => { const answer = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, body, headers: { "Content-Type": "application/json" } }); return { status: answer.status, data: await answer.json() }; },
    async (method, url, body) => { const answer = await dispatch(store, { method, url, body }); return { status: answer.status, data: JSON.parse(answer.body) }; },
  ];
  const plain = (answer, id) => JSON.parse(JSON.stringify(answer).replaceAll(id, "SOURCE").replace(/"at":\d+/g, '"at":0'));
  const answers = await Promise.all(sides.map(async (ask) => {
    const made = await ask("POST", "/api/organisations/o-default/data-sources", JSON.stringify({ kind: "calendar", title: "Work", link })), { id } = made.data, { data: savedView } = await ask("GET", `/api/projects/${week.id}`);
    const saved = await ask("PATCH", `/api/projects/${week.id}`, JSON.stringify({ revision: savedView.project.revision, saved_view: { data_sources: [{ project: garden.id }], outside: [id] } }));
    const events = await ask("GET", `/api/projects/${week.id}/events?from=2027-01-01&to=2027-01-31&zone=Europe/London`), none = await ask("GET", `/api/projects/${garden.id}/events?from=2027-01-01&to=2027-01-31`);
    return [made, events, { ...none }].map((answer) => plain(answer, id)).concat(saved.status);
  }));
  assert.deepEqual(answers[1], answers[0]);
  assert.deepEqual(answers[1][1].data.events.map((event) => event.title), ["Call"]);
  for (const file of await fs.readdir(roots[1], { recursive: true, withFileTypes: true })) if (file.isFile()) assert.doesNotMatch(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), /private-7781/);
});

test("the issues of a Jira query have the same answers in the plugin and on the server, and the token is in no note", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-")), roots = ["there", "here"].map((name) => path.join(base, name)), first = new Store(roots[0]);
  const garden = await first.createProject({ title: "Garden" }), week = await first.createProject({ title: "Week", saved_view: { data_sources: [{ project: garden.id }] } });
  await fs.cp(roots[0], roots[1], { recursive: true });
  const issue = { id: "10", key: "OPS-10", fields: { summary: "Robot stops", status: { name: "In Review", statusCategory: { key: "indeterminate" } }, issuetype: { name: "Bug" }, duedate: "2027-01-05" } };
  const jira = http.createServer((req, res) => res.writeHead(req.url.endsWith("/serverInfo") || req.headers.authorization === `Basic ${btoa("ada@example.test:private-7781")}` ? 200 : 401).end(JSON.stringify(req.url.includes("/search/") ? { issues: [issue], isLast: true } : { baseUrl: `http://${req.headers.host}` })));
  const server = createServer(new Store(roots[0]), { dataSources: { allowPrivate: true } }), store = new Store(roots[1], { adapter: true });
  for (const one of [jira, server]) await new Promise((done) => one.listen(0, "127.0.0.1", done));
  t.after(async () => { for (const one of [jira, server]) { one.closeAllConnections(); await new Promise((done) => one.close(done)); } await fs.rm(base, { recursive: true, force: true }); });
  const links = new Map();
  store.dataSources = new DataSources(store, { get: async (url, headers) => { const answer = await fetch(url, { headers }); return { status: answer.status, text: await answer.text() }; }, links: { get: async (id) => links.get(id), set: async (id, text) => links.set(id, text) } });
  const sides = [
    async (method, url, body) => { const answer = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }); return { status: answer.status, data: await answer.json() }; },
    async (method, url, body) => { const answer = await dispatch(store, { method, url: `/api${url}`, body: JSON.stringify(body) }); return { status: answer.status, data: JSON.parse(answer.body) }; },
  ];
  const plain = (answer, id) => JSON.parse(JSON.stringify(answer).replaceAll(id, "SOURCE"));
  const answers = await Promise.all(sides.map(async (ask) => {
    const made = await ask("POST", "/organisations/o-default/data-sources", { kind: "jira", title: "Robots", site: `http://127.0.0.1:${jira.address().port}`, email: "ada@example.test", token: "private-7781", jql: "project = OPS" }), { id } = made.data, { data: savedView } = await ask("GET", `/projects/${week.id}`);
    await ask("PATCH", `/projects/${week.id}`, { revision: savedView.project.revision, saved_view: { data_sources: [{ project: garden.id }], outside: [id] } });
    const { data } = await ask("GET", `/projects/${week.id}`), change = await ask("PATCH", `/projects/${week.id}/tasks/${data.tasks[0].id}`, { title: "No" });
    return plain([made, data.tasks, data.data_sources.at(-1), change.status], id);
  }));
  assert.deepEqual(answers[1], answers[0]);
  assert.deepEqual(answers[1][1].map(({ key, status }) => [key, status]), [["OPS-10", "in-progress"]]);
  assert.ok(answers[1][3] >= 400);
  for (const file of await fs.readdir(roots[1], { recursive: true, withFileTypes: true })) if (file.isFile()) assert.doesNotMatch(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), /private-7781|ada@example|Robot stops/);
});

test("the notes of a list have the same answers in the plugin and on the server, and no note of Pencils holds them", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-")), roots = ["there", "here"].map((name) => path.join(base, name)), vault = path.join(base, "vault"), first = new Store(roots[0]);
  const garden = await first.createProject({ title: "Garden" }), week = await first.createProject({ title: "Week", saved_view: { data_sources: [{ project: garden.id }] } });
  await fs.cp(roots[0], roots[1], { recursive: true });
  await fs.mkdir(path.join(vault, "Reading"), { recursive: true });
  await fs.writeFile(path.join(vault, "Reading/Dune.md"), "---\nstatus: Reading\ndue: 2027-01-20\ntags: [book]\n---\nA private desert.");
  const server = createServer(new Store(roots[0]), { sources: { env: { OBSIDIAN_ROOT: vault } } }), store = new Store(roots[1], { adapter: true });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { server.closeAllConnections(); await new Promise((done) => server.close(done)); await fs.rm(base, { recursive: true, force: true }); });
  // Obsidian gives the properties and the tags from its memory.
  const { birthtimeMs, mtimeMs } = await fs.stat(path.join(vault, "Reading/Dune.md"));
  store.dataSources = new DataSources(store, { notes: async () => ({ vault: "vault", notes: [{ file: "Reading/Dune.md", props: { status: "Reading", due: "2027-01-20", tags: ["book"] }, tags: ["book"], created: birthtimeMs || mtimeMs, updated: mtimeMs }] }), links: { get: async () => null, set: async () => assert.fail("a list of notes has no secret") } });
  const sides = [
    async (method, url, body) => { const answer = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }); return { status: answer.status, data: await answer.json() }; },
    async (method, url, body) => { const answer = await dispatch(store, { method, url: `/api${url}`, body: JSON.stringify(body) }); return { status: answer.status, data: JSON.parse(answer.body) }; },
  ];
  const answers = await Promise.all(sides.map(async (ask) => {
    const made = await ask("POST", "/organisations/o-default/data-sources", { kind: "notes", title: "Books", folder: "Reading", tag: "#book" }), { id } = made.data, { data: savedView } = await ask("GET", `/projects/${week.id}`);
    await ask("PATCH", `/projects/${week.id}`, { revision: savedView.project.revision, saved_view: { data_sources: [{ project: garden.id }], outside: [id] } });
    const { data } = await ask("GET", `/projects/${week.id}`);
    return JSON.parse(JSON.stringify([made, data.tasks, data.data_sources.at(-1), await ask("DELETE", `/organisations/o-default/data-sources/${id}`, {})]).replaceAll(id, "SOURCE"));
  }));
  assert.deepEqual(answers[1], answers[0]);
  assert.deepEqual(answers[1][1].map(({ title, status, due }) => [title, status, due]), [["Dune", "in-progress", "2027-01-20"]]);
  for (const root of roots) for (const file of await fs.readdir(root, { recursive: true, withFileTypes: true })) if (file.isFile()) assert.doesNotMatch(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), /Dune|private desert/);
});

test("a change of a card goes to the properties of its note, if the list allows it", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-dispatch-")), store = new Store(root, { adapter: true });
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const garden = await store.createProject({ title: "Garden" }), notes = { "R/Dune.md": { status: "Reading", deadline: "2027-01-20" }, "R/Emma.md": { status: "finished" }, "R/Plain.md": {}, "R/Text.md": { start: "after the holidays", due: "2027-01-05", status: "waiting" } };
  store.dataSources = new DataSources(store, { links: { get: async () => null }, notes: async () => ({ vault: "My vault", notes: Object.entries(notes).map(([file, props]) => ({ file, props: { ...props }, created: 1, updated: 2 })) }), changeNote: async (file, work) => work(notes[file]) });
  const ask = async (method, url, body) => { const answer = await dispatch(store, { method, url: `/api${url}`, body: body && JSON.stringify(body) }); return { status: answer.status, data: JSON.parse(answer.body) }; };
  const dataSource = (await ask("POST", "/organisations/o-default/data-sources", { kind: "notes", title: "Books", folder: "R" })).data, savedView = (await ask("POST", "/projects", { title: "Week", saved_view: { data_sources: [{ project: garden.id }], outside: [dataSource.id] } })).data;
  const card = async (title) => (await ask("GET", `/projects/${savedView.id}`)).data.tasks.find((task) => task.title === title), change = async (title, body) => ask("PATCH", `/projects/${dataSource.id}/tasks/${(await card(title)).id}`, body);
  assert.deepEqual([(await card("Dune")).source.fields, (await change("Dune", { status: "done" })).status], [[], 403]);
  await ask("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { write: true });
  assert.deepEqual((await card("Dune")).source.fields, ["status", "priority", "start", "due"]);
  const { version } = (await ask("GET", `/projects/${savedView.id}`)).data, { data } = await change("Dune", { status: "done", due: "2027-01-22", priority: "high" });
  assert.deepEqual(notes["R/Dune.md"], { status: "finished", deadline: "2027-01-22", priority: "high" });
  assert.deepEqual([data.title, data.status, data.due, data.priority, data.source.status, data.source.url], ["Dune", "done", "2027-01-22", "high", "finished", "obsidian://open?vault=My%20vault&file=R%2FDune.md"]);
  assert.equal((await ask("GET", `/projects/${savedView.id}/delta?since=${version}`)).data.full, true);
  assert.equal((await card("Dune")).status, "done");
  // A page sends both dates and the same status. What the card shows already stays as it is in the note.
  await change("Text", { start: null, due: "2027-01-06", status: "in-progress" });
  assert.deepEqual(notes["R/Text.md"], { start: "after the holidays", due: "2027-01-06", status: "waiting" });
  for (const body of [{ start: "2027-01-30" }, { due: "soon" }, { status: "other" }, { priority: "top" }, { start_time: "09:00" }, { title: "No" }, { step: "1" }]) assert.ok((await change("Dune", body)).status >= 400, JSON.stringify(body));
  assert.deepEqual(notes["R/Dune.md"], { status: "finished", deadline: "2027-01-22", priority: "high" });
});
