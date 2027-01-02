import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { calendarFeed } from "../server/icalendar.js";

const card = (fields) => ({ id: "t-1", title: "Card", updated: "2026-12-01T09:30:15.123Z", ...fields });
const render = (...tasks) => calendarFeed({ title: "Plan", tasks: tasks.map(card), done: ["done"] });
const unfold = (text) => text.replaceAll("\r\n ", "").split("\r\n");

test("a feed has the calendar's header and one event per dated card, with CRLF line ends", () => {
  assert.equal(render({ start: "2026-12-29", due: "2026-12-29", start_time: "09:00", due_time: "10:30" }), [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pencils//Calendar feed//EN", "X-WR-CALNAME:Plan",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M",
    "BEGIN:VEVENT", "UID:t-1@pencils", "DTSTAMP:20261201T093015Z", "LAST-MODIFIED:20261201T093015Z",
    "DTSTART:20261229T090000", "DTEND:20261229T103000", "SUMMARY:Card", "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n"));
});

test("dates without both times are all-day events whose end is the day after the last", () => {
  const dates = (fields) => unfold(render(fields)).filter((line) => /^DT(START|END)/.test(line));
  const day = ["DTSTART;VALUE=DATE:20261231", "DTEND;VALUE=DATE:20270101"];
  assert.deepEqual(dates({ start: "2026-12-29", due: "2026-12-31" }), ["DTSTART;VALUE=DATE:20261229", "DTEND;VALUE=DATE:20270101"]);
  assert.deepEqual(dates({ start: "2026-12-31" }), day);
  assert.deepEqual(dates({ due: "2026-12-31" }), day);
  assert.deepEqual(dates({ due: "2026-12-31", due_time: "10:00" }), day, "as the app reads it");
  assert.deepEqual(dates({ start: "2026-12-31", due: "2027-01-01", start_time: "23:00", due_time: "01:00" }), ["DTSTART:20261231T230000", "DTEND:20270101T010000"]);
  assert.deepEqual(dates({ start: "2026-12-31", due: "2026-12-31", start_time: "15:45", due_time: "15:45" }), ["DTSTART:20261231T154500"], "one time has no end");
});

test("undated and archived cards stay out, and done cards are marked", () => {
  assert.doesNotMatch(render({}, { start: "2026-12-29", archived: true }), /VEVENT/);
  assert.match(render({ due: "2026-12-29", status: "done" }), /\r\nSUMMARY:✓ Card\r\n/);
});

test("titles are escaped, so none can add a line of its own", () => {
  const text = render({ due: "2026-12-29", title: "a\\b; c, d\r\nBEGIN:VALARM\rx\u0000\u0007y" });
  assert.ok(text.includes("\r\nSUMMARY:a\\\\b\\; c\\, d\\nBEGIN:VALARM\\nxy\r\n"));
  assert.doesNotMatch(text.replaceAll("\r\n", ""), /[\r\n]/);
});

test("lines fold at 75 octets without splitting a character", () => {
  for (const title of ["x".repeat(300), "é".repeat(200), "a" + "日本語".repeat(60), "👩‍💻".repeat(50)]) {
    const text = render({ due: "2026-12-29", title });
    assert.ok(text.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
    assert.ok(text.split("\r\n").some((line) => Buffer.byteLength(line) >= 72), "lines are filled");
    assert.doesNotMatch(Buffer.from(text).toString(), /\uFFFD/);
    assert.ok(unfold(text).includes(`SUMMARY:${title}`));
  }
});

test("a card with no usable change date still gives a valid event", () => {
  for (const updated of [undefined, "soon"]) assert.match(render({ due: "2026-12-29", updated }), /DTSTAMP:19700101T000000Z/);
});

async function serve(t, mode = true) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-feed-"));
  const store = new Store(root);
  await store.init();
  const auth = new Auth(store, mode);
  const server = createServer(store, { auth });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    store.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = (cookie) => (url, method = "GET", body = {}) => fetch(base + url, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), "Content-Type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body) });
  const session = async (username) => {
    const login = await client()("/api/session", "POST", { username, password: "test-password-long" });
    return client(login.headers.get("set-cookie").split(";")[0]);
  };
  return { root, store, auth, client: client(), session, base };
}

test("a project's link serves its dated cards without a session until it is replaced or cancelled", async (t) => {
  const { root, store, auth, client, session, base } = await serve(t);
  const organisation = await store.createOrganisation({ title: "Other" });
  for (const [username, admin, organisations] of [["alice", false, { "o-default": "editor" }], ["bob", false, { "o-default": "viewer" }], ["boss", true, {}]])
    await auth.save({ username, password: "test-password-long", admin, organisations });
  const plan = await store.createProject({ title: "Plan" }), other = await store.createProject({ title: "Other plan" });
  const dates = { start: "2026-12-29", due: "2026-12-29", start_time: "09:00", due_time: "10:00" };
  await store.createTask(plan.id, { title: "Dentist", body: "Private body", ...dates });
  await store.createTask(other.id, { title: "Elsewhere", ...dates });
  const trashed = await store.createTask(plan.id, { title: "Trashed", ...dates });
  await store.deleteTask(plan.id, trashed.id, trashed.revision);
  const alice = await session("alice"), bob = await session("bob");
  const settings = `/api/projects/${plan.id}/calendar-feed`;

  // Only people who may change the project's settings make or cancel its link.
  for (const method of ["POST", "DELETE"]) {
    assert.equal((await bob(settings, method)).status, 403);
    assert.equal((await client(settings, method)).status, 401);
  }
  assert.deepEqual(await (await alice(settings)).json(), { created: null });
  assert.equal((await alice(settings, "DELETE")).status, 404);
  const { project: personal } = await (await alice("/api/personal", "POST")).json();
  assert.equal((await alice(`/api/projects/${personal.id}/calendar-feed`, "POST")).status, 400);

  const made = await alice(settings, "POST");
  assert.equal(made.status, 200);
  const { link, created } = await made.json();
  assert.match(link, /^\/api\/calendar\/[A-Za-z0-9_-]{43}\.ics$/);
  const token = link.split("/").at(-1).slice(0, -4);
  assert.deepEqual(await (await bob(settings)).json(), { created }, "the link itself shows once");
  const file = path.join(root, ".pencils", "calendar-feeds.json");
  assert.ok(!(await fs.readFile(file, "utf8")).includes(token), "only a hash is stored");
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);

  const feed = await client(link), text = await feed.text();
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get("content-type"), /^text\/calendar; ?charset=utf-8$/);
  assert.equal(feed.headers.get("cache-control"), "no-store");
  assert.equal(feed.headers.get("x-robots-tag"), "noindex");
  assert.match(text, /X-WR-CALNAME:Plan\r\n/);
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 1);
  assert.match(text, /SUMMARY:Dentist\r\n/);
  assert.doesNotMatch(text, /Private body|Elsewhere|Trashed/);

  // Anything but the whole address of a live link is not found, and it only reads.
  for (const url of ["wrong.ics", `${"x".repeat(43)}.ics`, token, `${token}.txt`, `${token}.ics.ics`, `${token}.ics/tasks`, `..%2F${token}.ics`, "__proto__.ics", "", `${"x".repeat(500)}.ics`])
    assert.equal((await client(`/api/calendar/${url}`)).status, 404, url);
  for (const method of ["POST", "PATCH", "DELETE"]) assert.equal((await client(link, method)).status, 404);
  assert.equal((await client("/api/projects")).status, 401);

  // A new link cancels the old one, and cancelling ends the new one.
  const next = (await (await alice(settings, "POST")).json()).link;
  assert.equal((await client(link)).status, 404);
  assert.equal((await client(next)).status, 200);
  assert.equal((await alice(settings, "DELETE")).status, 200);
  assert.equal((await client(next)).status, 404);
  assert.deepEqual(await (await alice(settings)).json(), { created: null });
  const { entries } = await (await alice(`/api/projects/${plan.id}/audit`)).json();
  assert.deepEqual(entries.filter((e) => e.kind === "link").map((e) => [e.user, e.action, e.title]), [
    ["alice", "cancelled", "Calendar feed"], ["alice", "created", "Calendar feed"], ["alice", "created", "Calendar feed"],
  ]);

  // The link opens no more than its maker may, as a capture token does.
  const last = (await (await alice(settings, "POST")).json()).link;
  await auth.save({ username: "alice", admin: false, organisations: { [organisation.id]: "editor" } });
  assert.equal((await client(last)).status, 404);
  assert.deepEqual(await (await bob(settings)).json(), { created: null });

  // Settings → Debug, the request figures and the server log never show a link's token, also for
  // a method or a spelling of the address that no route takes.
  const printed = [], log = console.log;
  console.log = (...args) => printed.push(args.join(" "));
  try {
    for (const method of ["HEAD", "OPTIONS", "PROPFIND", "POST"]) await fetch(`${base}/api/calendar/${token}.ics`, { method });
    for (const address of [`/api//calendar/${token}.ics`, `/api/Calendar/${token}.ics`, `/api/calendar/${token}.ics?x=1`]) await fetch(base + address);
    await fetch(`${base}/api/%63alendar/${token}.ics`, { method: "HEAD" });
  } finally {
    console.log = log;
  }
  assert.ok(printed.some((line) => line.includes("/api/calendar/*")), "the log names the route");
  assert.ok(!printed.join("\n").includes(token), "no token in the server log");
  const report = await (await (await session("boss"))("/api/diagnostics")).text();
  assert.match(report, /"\/api\/calendar\/\*"/);
  assert.ok(!report.includes(token));
});

test("the feed works in every sign-in mode, uses APP_ORIGIN and limits one address", async (t) => {
  const before = process.env.APP_ORIGIN;
  process.env.APP_ORIGIN = "https://pencils.example.test";
  t.after(() => { if (before === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = before; });
  for (const mode of ["shared", "local", "single-user"]) {
    const { store, client } = await serve(t, mode);
    const plan = await store.createProject({ title: "Plan" });
    const { link } = await (await client(`/api/projects/${plan.id}/calendar-feed`, "POST")).json();
    assert.match(link, /^https:\/\/pencils\.example\.test\/api\/calendar\//);
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await client(new URL(link).pathname)).status);
    assert.deepEqual([statuses[0], statuses[29], statuses[30]], [200, 200, 429], mode);
  }
});
