// The notes of a folder or with a tag are a data source: a project shows them as read-only cards (F0.24-64).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { noteCards, notesBelow, notesPlace } from "../server/notes-read.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";
import { Store } from "../server/store.js";

async function vault(t, notes) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-notes-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(notes)) { await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true }); await fs.writeFile(path.join(root, file), text); }
  return root;
}
const note = (props, text = "") => `---\n${props}\n---\n${text}`;
const cardsIn = async (root, place, skip) => JSON.parse(noteCards({ vault: "My vault", notes: await notesBelow(root, notesPlace(place), skip) })).cards;

test("a note of a folder becomes a card with the properties that people use", async (t) => {
  const root = await vault(t, {
    "Reading/Dune.md": note('status: Reading\ndue: 2027-01-20\nstart: 2027-01-05\npriority: High\nowner: "[[People/Ada|Ada]]"\ntags: [book, novel]'),
    "Reading/Old/Emma.md": note("title: Emma (again)\nstatus: finished"), "Reading/Plain.md": "No properties here.", "Reading/Ticked.md": note("done: true\ndeadline: 2027-01-02T09:00"),
    "Reading/picture.png": "x", "Reading/.hidden/No.md": "x", "Other/Away.md": "x",
  });
  const cards = await cardsIn(root, { folder: "/Reading/" });
  assert.deepEqual(cards.map(({ title, status, start, due, priority, assignee, tags }) => [title, status, start, due, priority, assignee, tags]), [
    ["Ticked", "done", null, "2027-01-02", "none", "", []], ["Dune", "in-progress", "2027-01-05", "2027-01-20", "high", "Ada", ["book", "novel"]],
    ["Emma (again)", "done", null, null, "none", "", []], ["Plain", "todo", null, null, "none", "", []],
  ]);
  const { source, id } = cards[1];
  assert.deepEqual([source.status, source.url, source.read_only], ["Reading", "obsidian://open?vault=My%20vault&file=Reading%2FDune.md", true]);
  assert.equal(new Set(cards.map((card) => card.id)).size, 4);
  assert.match(id, /^[a-f0-9]{12}$/);
});

test("a tag finds the notes that have it or a tag below it, in the properties or in the text", async (t) => {
  const root = await vault(t, {
    "A.md": note("tags: book"), "B.md": "Text with #Book/novel and #layoffs here.", "C.md": "`#book` in code, and https://example.test/#book in a link.", "D.md": note("tags: bookshop"), "In/E.md": note('tags: ["#book"]'),
    "F.md": note("Tags: book"), "G.md": note("tag: book\ntags: other"), "H.md": "An #📚 and a number #2027.",
  });
  const found = await cardsIn(root, { tag: "#book" });
  assert.deepEqual(found.map((card) => card.title), ["A", "B", "E", "F", "G"]);
  assert.deepEqual(found.map((card) => card.tags), [["book"], [], ["book"], ["book"], ["other", "book"]], "a card has no word of the text");
  assert.deepEqual((await cardsIn(root, { tag: "book", folder: "In" })).map((card) => card.title), ["E"]);
  assert.deepEqual([(await cardsIn(root, { tag: "📚" })).length, (await cardsIn(root, { tag: "2027" })).length], [1, 0]);
});

test("only the properties of a note count, and a value that is no text is as good as none", async (t) => {
  const root = await vault(t, { "N/Empty.md": "---\n---\nstatus: a private line\nassignee: Bob\n\n---\nmore", "N/Template.md": note("title: {{title}}\nstatus: {{status}}\npriority: constructor\ntags: {x: 1}\nowner: [[Ada]]") }), warned = [];
  const warn = process.emitWarning;
  process.emitWarning = (text) => warned.push(text);
  t.after(() => { process.emitWarning = warn; });
  assert.deepEqual((await cardsIn(root, { folder: "N" })).map(({ title, status, assignee, priority, tags, source }) => [title, status, assignee, priority, tags, source.status]), [["Empty", "todo", "", "none", [], ""], ["Template", "todo", "Ada", "none", [], ""]]);
  assert.deepEqual(warned, []);
});

test("the notes of Pencils itself never show, also under another path", async (t) => {
  const root = await vault(t, { "Idea.md": "#x", "Pencils/Projects/p-1/tasks/t-1.md": "#x", "Pencils/Notes/Own.md": "#x" }), own = path.join(root, "Pencils"), alias = `${root}-alias`;
  await fs.symlink(own, alias); // as a second mount of the same folder in Docker
  t.after(() => fs.rm(alias));
  for (const skip of [own, alias]) {
    assert.deepEqual((await cardsIn(root, { tag: "x" }, skip)).map((card) => card.title), ["Idea"]);
    for (const folder of ["Pencils", "Pencils/Projects"]) await assert.rejects(cardsIn(root, { folder }, skip), /belongs to Pencils/);
  }
  await assert.rejects(cardsIn(own, { tag: "x" }, own), /belongs to Pencils/);
  await assert.rejects(cardsIn(path.join(own, "Notes"), { tag: "x" }, own), /belongs to Pencils/);
});

test("an item that nobody can read does not stop the others, and a link inside the vault works", async (t) => {
  const root = await vault(t, { "N/Good.md": "x", "N/Locked.md": "x", "N/closed/In.md": "x" });
  await fs.chmod(path.join(root, "N/Locked.md"), 0);
  await fs.chmod(path.join(root, "N/closed"), 0);
  await fs.symlink(path.join(root, "N"), path.join(root, "Alias"));
  for (const folder of ["N", "Alias"]) assert.deepEqual((await cardsIn(root, { folder })).map((card) => [card.title, card.source.key]), [["Good", "N/Good.md"]]);
  await fs.chmod(path.join(root, "N/closed"), 0o700); // else nobody can delete it
});

test("a place outside the vault is refused, and the folder of Pencils and a damaged note do no harm", async (t) => {
  const outside = await vault(t, { "Secret.md": "x" }), root = await vault(t, { "Notes/Good.md": "x", "Notes/Bad.md": note("due: [2027-01-01\nstatus: : :"), "Notes/Strange.md": note("status: {a: 1}\ndue: 2027-02-31\npriority: [1]\ntags: {x: 1}"), "Notes/Pencils/Projects/p-1/tasks/t-1.md": note("kind: task") });
  await fs.symlink(outside, path.join(root, "Notes", "link"));
  await fs.symlink(outside, path.join(root, "away"));
  assert.deepEqual((await cardsIn(root, { folder: "Notes" }, path.join(root, "Notes", "Pencils"))).map((card) => [card.title, card.due]), [["Bad", null], ["Good", null], ["Strange", null]]);
  for (const folder of ["../x", "a/../../x", ".trash", "a/.b"]) assert.throws(() => notesPlace({ folder }), /folder of this vault/);
  assert.throws(() => notesPlace({}), /folder, a tag, or both/);
  assert.throws(() => notesPlace({ tag: "two tags" }), /one tag/);
  for (const folder of ["away", "missing"]) await assert.rejects(cardsIn(root, { folder }), /There is no folder/);
});

test("a start after its end does not count, and a large folder says that it has more", () => {
  const one = (i, props = {}) => ({ file: `N/${i}.md`, props, tags: [], created: 1, updated: 2 });
  const { cards, more } = JSON.parse(noteCards({ vault: "V", notes: [...Array(1001).keys()].map((i) => one(i)) }));
  assert.deepEqual([cards.length, more], [1000, true]);
  assert.equal(JSON.parse(noteCards({ vault: "V", notes: [...[...Array(1001).keys()].map((i) => one(i)), one("last", { due: "2027-01-01" })] })).cards[0].title, "last", "a note with a date comes before the limit");
  assert.deepEqual(JSON.parse(noteCards({ vault: "V", notes: [one(1, { start: "2027-02-01", due: "2027-01-01" })] })).cards.map(({ start, due }) => [start, due]), [[null, "2027-01-01"]]);
});

async function start(t, root, accounts = false) {
  const data = path.join(root, "Pencils"), store = new Store(data);
  await store.init();
  const auth = new Auth(store, Boolean(accounts)), cookies = {}, garden = await store.createProject({ title: "Garden", key: "GAR" });
  await store.createTask(garden.id, { title: "Dig the bed", status: "todo" });
  if (accounts) for (const [username, admin] of [["boss", true], ["editor", false]]) await auth.save({ username, password: "test-password-long", admin, organisations: { "o-default": "editor" } });
  const server = createServer(store, { auth, sources: { env: { OBSIDIAN_ROOT: accounts === null ? undefined : root } } });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => { store.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  if (accounts) for (const username of ["boss", "editor"]) cookies[username] = (await fetch(`${base}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: "test-password-long" }) })).headers.get("set-cookie").split(";")[0];
  const call = async (method, url, body, who) => {
    const answer = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(who && { Cookie: cookies[who] }) }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json() };
  };
  return { store, call, garden, add: (more, who) => call("POST", "/organisations/o-default/data-sources", { kind: "notes", title: "Books", ...more }, who) };
}

test("a project shows the notes of the server beside the cards, and a changed note changes its card", async (t) => {
  const root = await vault(t, { "Reading/Dune.md": note("status: Reading\ndue: 2027-01-20\ntags: book") }), { store, call, garden, add } = await start(t, root);
  const { status, data: dataSource } = await add({ folder: "Reading" });
  assert.deepEqual([status, dataSource], [201, { id: dataSource.id, kind: "notes", title: "Books", color: dataSource.color, folder: "Reading", tag: "" }]);
  const { data: { id } } = await call("POST", "/projects", { title: "My week", data_sources: [{ id: garden.id }, { id: dataSource.id }] }), shown = async () => (await call("GET", `/projects/${id}`)).data;
  const first = await shown(), book = first.tasks.find((task) => task.project === dataSource.id);
  assert.deepEqual([book.title, book.status, book.due, book.source.status], ["Dune", "in-progress", "2027-01-20", "Reading"]);
  assert.match(book.id, new RegExp(`^${dataSource.id}-[a-f0-9]{12}$`));
  assert.deepEqual([first.sources.at(-1).write, first.sources.at(-1).config.statuses], [false, ["todo", "in-progress", "done"]]);
  assert.equal((await call("PATCH", `/projects/${id}/tasks/${book.id}`, { title: "No" })).status >= 400, true);
  // The next question after a minute reads the notes again.
  await fs.writeFile(path.join(root, "Reading/Dune.md"), note("status: finished"));
  const { now } = Date;
  Date.now = () => now() + 61_000;
  t.after(() => { Date.now = now; });
  assert.equal((await shown()).tasks.find((task) => task.id === book.id).status, "done");
  const changed = await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { folder: "", tag: "#book" });
  assert.deepEqual([changed.data.folder, changed.data.tag, (await shown()).tasks.length], ["", "book", 1], "the changed note has no tag now");
  // The record has the place, and the folder of Pencils has no copy of a note.
  for (const one of await fs.readdir(store.root, { recursive: true, withFileTypes: true })) if (one.isFile()) assert.ok(!(await fs.readFile(path.join(one.parentPath, one.name), "latin1")).includes("Dune"), one.name);
});

test("only an administrator chooses which notes of the server other people see", async (t) => {
  const root = await vault(t, { "Private/Diary.md": "x", "Shared/Plan.md": "x" }), { store, call, garden, add } = await start(t, root, true);
  assert.equal((await add({ folder: "Private" }, "editor")).status, 403);
  const dataSource = (await add({ folder: "Shared" }, "boss")).data;
  assert.equal((await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { folder: "Private" }, "editor")).status, 403);
  const { id } = (await call("POST", "/projects", { title: "Mine", data_sources: [{ id: garden.id }, { id: dataSource.id }] }, "editor")).data, shown = (await call("GET", `/projects/${id}`, null, "editor")).data;
  assert.deepEqual(shown.tasks.map((task) => task.title), ["Dig the bed", "Plan"]);
  for (const [who, notes] of [["editor", false], ["boss", true]]) assert.equal((await call("GET", "/organisations", null, who)).data.notes, notes);
  assert.equal((await call("DELETE", `/organisations/o-default/data-sources/${dataSource.id}`, {}, "editor")).status, 403);
  // An older version of the organisation does not bring back the notes that an administrator took away.
  assert.equal((await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { folder: "Private" }, "boss")).status, 200);
  assert.equal((await call("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { folder: "Shared" }, "boss")).status, 200);
  const file = "Organisations/o-default.md", { versions } = (await call("GET", `/history?file=${file}`, null, "editor")).data, now = await store.read(store.organisationFile("o-default"));
  for (const { revision } of versions) {
    const { revision: current } = await store.read(store.organisationFile("o-default"));
    await call("POST", "/history", { file, version: revision, revision: current }, "editor");
    assert.deepEqual((await store.read(store.organisationFile("o-default"))).data.data_sources, now.data.data_sources);
  }
  assert.ok(versions.length > 2);
});

test("a server without notes says what it needs", async (t) => {
  const { call, garden, add } = await start(t, await vault(t, {}), null), { status, data } = await add({ tag: "book" });
  assert.deepEqual([status, /OBSIDIAN_ROOT/.test(data.error)], [400, true]);
  const { id } = (await call("POST", "/projects", { title: "Mine", data_sources: [{ id: garden.id }] })).data;
  assert.equal((await call("GET", `/projects/${id}`)).status, 200);
  assert.equal((await call("GET", "/organisations")).data.notes, false, "the page offers no list of notes");
});
