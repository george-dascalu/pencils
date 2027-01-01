// A change of an issue goes to Jira, its dates stay in Pencils as a plan, and a change of a note goes to its properties (F0.24-65).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { changeNote, noteCard, wordsOf } from "../server/notes-read.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { Store } from "../server/store.js";
import { EMAIL, TOKEN, fakeJira } from "./helpers/fake-jira.mjs";

const jiraServer = async (t) => { const jira = await fakeJira(); t.after(jira.close); return jira; };
async function start(t, jira, { accounts = false, more = { write: true }, who = "ada", env = {} } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-changes-")), store = new Store(root);
  await store.init();
  const auth = new Auth(store, accounts), cookies = {}, garden = await store.createProject({ title: "Garden", key: "GAR" });
  if (accounts) for (const [username, role] of [["ada", "editor"], ["bob", "editor"], ["eve", "viewer"]]) await auth.save({ username, password: "test-password-long", admin: false, organisations: { "o-default": role } });
  const server = createServer(store, { auth, sources: { env }, dataSources: { allowPrivate: true } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { store.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)); await fs.rm(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  if (accounts) for (const username of ["ada", "bob", "eve"]) cookies[username] = (await fetch(`${base}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: "test-password-long" }) })).headers.get("set-cookie").split(";")[0];
  const call = async (method, url, body, user = who) => {
    const answer = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(accounts && { Cookie: cookies[user] }) }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json() };
  };
  const dataSource = (await call("POST", "/organisations/o-default/data-sources", { kind: "jira", title: "Work", site: jira.site, email: EMAIL, token: TOKEN, jql: "project = OPS", ...more })).data;
  const savedView = (await call("POST", "/projects", { title: "My week", saved_view: { data_sources: [{ project: garden.id }], outside: [dataSource.id] } })).data;
  const shown = async (user) => (await call("GET", `/projects/${savedView.id}`, null, user)).data, card = async (user, n = 1) => (await shown(user)).tasks.find((task) => task.id === `${dataSource.id}-${n}`);
  const change = async (body, user) => call("PATCH", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`, { revision: (await card(user)).revision, ...body }, user);
  return { root, store, call, dataSource, savedView, shown, card, change };
}

test("a new status goes to Jira by the one step that leads there, and each page gets the answer of Jira", async (t) => {
  const jira = await jiraServer(t), { call, dataSource, savedView, shown, card, change } = await start(t, jira);
  assert.deepEqual([dataSource.write, (await card()).source.fields], [true, ["start", "due", "start_time", "due_time", "status"]]);
  const { version } = await shown(), searches = jira.searches, { status, data } = await change({ status: "todo" });
  assert.deepEqual([status, data.id, data.project, data.status, data.source.status], [200, `${dataSource.id}-1`, dataSource.id, "todo", "To Do"]);
  assert.deepEqual(jira.writes, [["POST", "/rest/api/3/issue/1/transitions", { transition: { id: "31" } }]]);
  assert.equal((await call("GET", `/projects/${savedView.id}/delta?since=${version}`)).data.full, true);
  assert.deepEqual([(await card()).status, jira.searches], ["todo", searches], "the search of Jira can be behind, so Pencils does not ask it again");
});

test("with more than one step the person chooses, and without one Pencils says so", async (t) => {
  const jira = await jiraServer(t), { call, dataSource, card, change } = await start(t, jira), many = await change({ status: "done" });
  assert.equal(many.status, 400);
  assert.match(many.data.error, /more than one step to Done: Done, Won't do\. Open the card/);
  assert.deepEqual(jira.writes, []);
  const { data } = await call("GET", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`);
  assert.deepEqual([data.id, data.steps], [`${dataSource.id}-1`, [{ id: "31", name: "To Do" }, { id: "33", name: "Done" }, { id: "34", name: "Won't do" }]]);
  const chosen = await change({ step: "34" });
  assert.deepEqual([chosen.data.status, chosen.data.source.status], ["done", "Won't do"]);
  jira.steps = ["1"];
  const none = await change({ status: "in-progress" });
  assert.match(none.data.error, /no step from Won't do to In progress/);
  assert.match((await change({ step: "99" })).data.error, /does not have this step now/);
  jira.refuse = true;
  assert.match((await change({ status: "todo" })).data.error, /Jira refused this change: Resolution is required\./);
  assert.equal((await card()).source.status, "Won't do");
});

test("a change that Jira made counts, also if Jira does not answer after it", async (t) => {
  const jira = await jiraServer(t), { card, change } = await start(t, jira);
  jira.silent = true;
  const { status, data } = await change({ status: "todo" });
  assert.deepEqual([status, data.status, data.source.status, (await card()).source.status], [200, "todo", "To Do", "To Do"]);
});

test("two steps to one status have the name of the step, and a Jira that does not answer has its own words", async (t) => {
  const jira = await jiraServer(t), { call, dataSource, card, change } = await start(t, jira), steps = () => call("GET", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`);
  Object.assign(jira, { steps: ["1", "3"], reject: true });
  assert.deepEqual((await steps()).data.steps.map(({ name }) => name), ["To Do", "Done (Go to Done)", "Done (Reject)"]);
  assert.match((await change({ status: "done" })).data.error, /more than one step to Done: Done \(Go to Done\), Done \(Reject\)\./);
  for (const gone of [403, 404]) {
    jira.gone = gone;
    for (const { status, data } of [await steps(), await change({ status: "todo" })]) assert.ok(status === 400 && /deleted, or your Jira account cannot change it/.test(data.error), `${gone}: ${data.error}`);
  }
  await card();
  await jira.close();
  for (const { status, data } of [await steps(), await change({ status: "todo" })]) assert.deepEqual([status, data.error], [400, "Pencils cannot reach Jira."]);
});

test("a server never changes a note, also if the record of the list allows it", async (t) => {
  const vault = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-changes-")), jira = await jiraServer(t), { call, savedView } = await start(t, jira, { env: { OBSIDIAN_ROOT: vault } }), text = "---\nstatus: reading\n---\n";
  t.after(() => fs.rm(vault, { recursive: true, force: true }));
  await fs.mkdir(path.join(vault, "R"));
  await fs.writeFile(path.join(vault, "R/Dune.md"), text);
  const made = await call("POST", "/organisations/o-default/data-sources", { kind: "notes", title: "Books", folder: "R", write: true });
  assert.deepEqual([made.status, made.data.write], [201, true]);
  await call("PATCH", `/projects/${savedView.id}`, { saved_view: { ...savedView.saved_view, outside: [made.data.id] }, revision: (await call("GET", `/projects/${savedView.id}`)).data.project.revision });
  const dune = (await call("GET", `/projects/${savedView.id}`)).data.tasks.find((task) => task.title === "Dune");
  assert.deepEqual(dune.source.fields, []);
  assert.equal((await call("PATCH", `/projects/${made.data.id}/tasks/${dune.id}`, { status: "done" })).status, 403);
  assert.equal(await fs.readFile(path.join(vault, "R/Dune.md"), "utf8"), text);
});

test("a change of the status and the dates together changes no date if Jira refuses it", async (t) => {
  const jira = await jiraServer(t), { card, change } = await start(t, jira);
  assert.equal((await change({ status: "done", due: "2027-01-20" })).status, 400);
  assert.equal((await card()).due, "2027-01-08");
  const { data } = await change({ status: "todo", due: "2027-01-20" });
  assert.deepEqual([data.status, data.due], ["todo", "2027-01-20"]);
});

test("an issue that changed in Jira shows first, and Pencils changes nothing", async (t) => {
  const jira = await jiraServer(t), { card, change } = await start(t, jira);
  await card();
  Object.assign(jira, { status: "3", tick: 5 });
  const { status, data } = await change({ status: "todo" });
  assert.deepEqual([status, /changed in Jira/.test(data.error), jira.writes, (await card()).source.status], [409, true, [], "Done"]);
});

test("only the person of the token changes an issue, and only if the data source allows it", async (t) => {
  const jira = await jiraServer(t), { call, dataSource, card, change } = await start(t, jira, { accounts: true });
  assert.deepEqual([(await card("bob")).source.fields, (await card("eve")).source.fields], [["start", "due", "start_time", "due_time"], []]);
  for (const user of ["bob", "eve"]) assert.equal((await change({ status: "todo" }, user)).status, 403, user);
  assert.equal((await change({ due: "2027-01-06" }, "eve")).status, 403);
  assert.equal((await call("GET", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`, null, "bob")).status, 403, "the steps are those of the token");
  await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { write: false });
  assert.equal((await change({ status: "todo" })).status, 403);
  assert.deepEqual(jira.writes, []);
  for (const body of [{ title: "No" }, { assignee: "Bob" }, { archived: true }, {}]) assert.ok((await change(body)).status >= 400, JSON.stringify(body));
  for (const [method, url] of [["DELETE", `tasks/${dataSource.id}-1`], ["POST", "tasks"], ["GET", ""], ["PATCH", "tasks/other"]]) assert.ok((await call(method, `/projects/${dataSource.id}/${url}`, method === "GET" ? null : {})).status >= 400, `${method} ${url}`);
  assert.equal((await call("PATCH", "/projects/ds-00000000/tasks/ds-00000000-1", { status: "todo" })).status, 404);
});

test("the dates of an issue are a plan that stays in Pencils", async (t) => {
  const jira = await jiraServer(t), { root, store, call, dataSource, savedView, shown, card, change } = await start(t, jira, { more: {} });
  const { version } = await shown(), timed = { start: "2027-01-11", due: "2027-01-11", start_time: "09:00", due_time: "10:30" };
  const { data } = await change(timed), dates = ({ start, due, start_time, due_time }) => ({ start, due, start_time, due_time });
  assert.deepEqual([dates(data), data.source.due], [timed, "2027-01-08"]);
  assert.deepEqual([dates(await card()), (await card(undefined, 2)).due], [timed, "2027-01-08"]);
  assert.equal((await call("GET", `/projects/${savedView.id}/delta?since=${version}`)).data.full, true);
  assert.match(await fs.readFile(path.join(root, "Organisations/o-default.md"), "utf8"), /2027-01-11/);
  assert.ok(!JSON.stringify((await call("GET", "/organisations/o-default")).data).includes("2027-01-11") && !JSON.stringify((await shown()).outside).includes("2027-01-11"), "only the card has the plan");
  // A part of the dates keeps the others, and a wrong one changes nothing.
  assert.deepEqual(dates((await change({ due: "2027-01-12" })).data), { ...timed, due: "2027-01-12" });
  for (const wrong of [{ due: "2027-01-01" }, { start: "2027-02-31" }, { start_time: "25:00" }, { due: 5 }]) assert.equal((await change(wrong)).status, 400, JSON.stringify(wrong));
  // A new name of the data source keeps the plan. No date at all is no plan: the date of Jira shows again.
  await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { title: "Robots" });
  assert.equal((await card()).due, "2027-01-12");
  assert.deepEqual(dates((await change({ start: null, due: null, start_time: null, due_time: null })).data), { start: null, due: "2027-01-08", start_time: null, due_time: null });
  const kept = async () => "plan" in (await store.read(store.organisationFile("o-default"))).data.data_sources[0];
  assert.equal(await kept(), false);
  // The day that Jira has is no plan either, or a new day in Jira would not show.
  await change({ due: "2027-01-12" });
  await change({ due: "2027-01-08" });
  assert.equal(await kept(), false);
  assert.deepEqual(jira.writes, [], "Jira gets no date");
  // A file can hold anything. The plan of an issue that is not in this copy stays: another person or device can have it.
  const file = store.organisationFile("o-default"), record = await store.read(file);
  await store.write(file, { ...record.data, data_sources: [{ ...record.data.data_sources[0], plan: { 2: { start: "2027-01-05", due: "2027-01-04" }, 77: { due: "2027-01-09" }, 78: "x" } }] }, record.body, record);
  assert.equal((await card(undefined, 2)).due, "2027-01-08");
  await change({ due: "2027-01-13" });
  assert.deepEqual((await store.read(file)).data.data_sources[0].plan, { 1: { due: "2027-01-13" }, 77: { due: "2027-01-09" } });
  // Two changes at the same moment both count.
  await Promise.all([change({ start: "2027-01-04" }), change({ due: "2027-01-20" })]);
  assert.deepEqual((await store.read(file)).data.data_sources[0].plan[1], { start: "2027-01-04", due: "2027-01-20" });
  const { revision } = (await call("GET", "/organisations/o-default")).data, renamed = await call("PATCH", "/organisations/o-default", { title: "Ours", revision });
  assert.deepEqual([renamed.status, JSON.stringify(renamed.data).includes("2027-01-20")], [200, false]);
  const file2 = "Organisations/o-default.md", { versions: [{ revision: older }] } = (await call("GET", `/history?file=${file2}`)).data;
  for (const { status, data } of [await call("GET", `/history?file=${file2}&version=${older}`), await call("POST", "/history", { file: file2, version: older, revision: renamed.data.revision })]) assert.deepEqual([status, JSON.stringify(data).includes('"plan"')], [200, false]);
  assert.equal((await card()).due, "2027-01-20", "an older version of the organisation keeps the plan of now");
  // Another Jira has other issues with the same numbers.
  const other = await jiraServer(t);
  assert.equal((await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { site: other.site, email: EMAIL, token: TOKEN })).status, 200);
  assert.deepEqual(dates(await card()), { start: null, due: "2027-01-08", start_time: null, due_time: null });
});

test("a change of a note keeps the names and the forms of its properties", () => {
  const words = wordsOf(["Reading", "finished", "finished", "Done", "someday", "someday", "constructor", ""].map((status) => ({ source: { status } }))), after = (props, change) => { changeNote(props, change, words); return props; };
  assert.deepEqual(words, { todo: "To do", "in-progress": "Reading", done: "finished" });
  assert.deepEqual(after({ Status: "someday", deadline: "2027-01-02T09:00", other: 1 }, { status: "done", due: "2027-02-03" }), { Status: "finished", deadline: "2027-02-03T09:00", other: 1 });
  assert.deepEqual(after({}, { status: "in-progress", due: "2027-02-03", priority: "high" }), { status: "Reading", due: "2027-02-03", priority: "high" });
  assert.deepEqual(after({ done: false }, { status: "done" }), { done: true });
  assert.deepEqual(after({ done: true, status: "Done" }, { status: "todo" }), { done: false, status: "To do" });
  assert.deepEqual(after({ done: true }, { status: "in-progress" }), { done: false, status: "Reading" });
  assert.deepEqual(after({ status: ["[[Someday]]"], start: "[[2027-01-01]]", priority: 1 }, { status: "done", start: "2027-01-05", priority: "low" }), { status: ["[[finished]]"], start: "[[2027-01-05]]", priority: 3 });
  assert.deepEqual(after({ due: "2027-01-01", priority: "high" }, { due: null, start: null, priority: "none" }), { due: null, priority: null });
  // The property that the card shows is the one that changes.
  assert.deepEqual(after({ deadline: "2027-03-31", due: "2027-01-05" }, { due: "2027-01-09" }), { deadline: "2027-03-31", due: "2027-01-09" });
  assert.deepEqual(after({ stage: "draft 2", status: "doing" }, { status: "done" }), { stage: "draft 2", status: "finished" });
  assert.deepEqual(after({ due: "", deadline: "2027-03-31" }, { due: "2027-04-01" }), { due: "", deadline: "2027-04-01" });
  // "completed" can be a day, and then it is no mark.
  assert.deepEqual(after({ status: "reading", completed: "2026-11-02" }, { status: "done" }), { status: "finished", completed: "2026-11-02" });
  assert.deepEqual(after({ status: "done", completed: null, done: true }, { status: "todo" }), { status: "To do", completed: null, done: false });
  // Forms.
  assert.deepEqual(after({ due: ["[[2027-01-05]]", "2027-02-05"] }, { due: "2027-01-09" }), { due: ["[[2027-01-09]]", "2027-02-05"] });
  assert.deepEqual(after({ status: ["doing", "favourite"], priority: "1" }, { status: "done", priority: "medium" }), { status: ["finished", "favourite"], priority: "2" });
  assert.deepEqual(after({ due: "[[Daily/2027-01-05|2027-01-05]]" }, { due: "2027-01-09" }), { due: "[[Daily/2027-01-09|2027-01-09]]" });
  assert.deepEqual(after({ status: [["Someday"]] }, { status: "done" }), { status: [["finished"]] });
  assert.equal(noteCard({ file: "a.md", props: { due: "[[Daily/2027-01-05|Tuesday]]" }, created: 1, updated: 1 }, "").due, "2027-01-05");
  // These words count for their group, and a person who chooses the group does not mean them.
  assert.deepEqual(wordsOf(["cancelled", "cancelled", "done", "waiting", "blocked", "archived"].map((status) => ({ source: { status } }))), { todo: "To do", "in-progress": "In progress", done: "done" });
});
