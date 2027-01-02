// The links of Pencils, and the list "Today".
import { test } from "node:test";
import assert from "node:assert/strict";
import { follow, shared } from "../src/links.js";
import { cardsOf, dueCards } from "../src/today.js";
import { homeOf } from "../../server/home-note.js";

const projects = [
  { id: "p-garden01", key: "GARD", title: "The garden", done: ["done"], due: true, places: [{ view: "overview" }, { view: "list" }, { view: "board", board: "b-plan0001" }, { view: "documents", document: "d-one00001" }] },
  { id: "p-house001", key: "HOUS", title: "House", done: ["done", "closed"], due: true, places: [{ view: "overview" }] },
];
const cards = (project) => ({ "p-garden01": [{ id: "t-one00001", key: "GARD-1" }], "p-house001": [{ id: "t-roof0001", key: "HOUS-1" }] })[project];

test("a link opens a card, a view, a board or the form of a new card", () => {
  const open = (query) => follow(Object.fromEntries(new URLSearchParams(query)), projects, cards);
  assert.deepEqual(open("card=hous-1"), { card: { project: "p-house001", id: "t-roof0001" } });
  assert.deepEqual(open("card=t-one00001"), { card: { project: "p-garden01", id: "t-one00001" } });
  assert.equal(open("project=GARD&view=list").place, projects[0].places[1]);
  assert.equal(open("project=the%20garden").place, projects[0].places[1]);
  assert.equal(open("project=HOUS").place, projects[1].places[0], "a project with no List");
  assert.equal(open("project=p-garden01&view=board&board=b-plan0001").place, projects[0].places[2]);
  assert.deepEqual(open("new=card&project=gard"), { form: "p-garden01" });
  assert.deepEqual(open("new=card"), { form: undefined }, "the person chooses the project");
  assert.deepEqual(follow({ new: "card" }, [{ ...projects[0], key: undefined }], cards), { form: undefined }, "a project with no key yet");
  assert.ok(follow({ view: "list" }, [{ ...projects[0], key: undefined }], cards).error);
  for (const wrong of ["", "card=NO-1", "project=NO", "project=GARD&view=kanban", "project=GARD&view=documents", "project=GARD&board=b-gone", "project=GARD&view=board&board=b-gone", "new=project&project=GARD"]) assert.ok(open(wrong).error, wrong);
});

test("a link opens the list Today", () => {
  const open = (link) => follow(link, projects, cards);
  assert.deepEqual(open({ view: "today" }), { today: true });
  assert.deepEqual(open({ view: "Today" }), { today: true });
  assert.match(open({ view: "today", project: "GARD" }).error, /does not have this view/, "the list has the cards of all projects");
});

test("a link asks for a new document in a project, and the title in it is only a proposal", () => {
  const open = (link) => follow({ new: "document", ...link }, projects, cards);
  assert.deepEqual(open({ project: "gard" }), { document: { project: projects[0], title: "" } });
  assert.deepEqual(open({ project: "House", title: " Roof: 2027-01-04 10:30 " }), { document: { project: projects[1], title: "Roof: 2027-01-04 10:30" } });
  assert.deepEqual(open({ project: "GARD", title: "x".repeat(300) }).document.title.length, 300);
  assert.equal(open({ project: "GARD", title: `${"x".repeat(300)}\n` }).document?.title.length, 300, "the end of a text from a shortcut");
  assert.equal(open({ project: "GARD", title: "x".repeat(301) }).error, "The title in this link is too long. A title has 300 characters or fewer.");
  assert.equal(open({ project: "NO", title: "Roof" }).error, 'There is no project "NO" here.');
  assert.equal(open({ title: "Roof" }).error, "This link has no project for the new document.");
});

test("a copied link of the page opens the same place, and another text stays", () => {
  const link = shared("null/#project/p-garden01/board/b-plan0001", "My vault & more");
  assert.equal(link, "obsidian://pencils?vault=My%20vault%20%26%20more&project=p-garden01&view=board&board=b-plan0001");
  assert.equal(follow(Object.fromEntries(new URL(link).searchParams), projects, cards).place, projects[0].places[2]);
  assert.match(shared("about:srcdoc#project/p-garden01/board/b-plan0001/frame/n-1", "v"), /board=b-plan0001$/);
  for (const text of ["GARD-1", "https://example.com/#project/p-garden01/list", "a,b\n1,2"]) assert.equal(shared(text, "v"), text);
});

test("Today has the open cards that are due, the oldest first", () => {
  const now = new Date(2026, 11, 30, 9), card = (id, due, more) => ({ id, title: id, status: "todo", due, ...more });
  const list = { "p-garden01": [card("later", "2026-12-31"), card("now", "2026-12-30"), card("at-ten", "2026-12-30", { due_time: "10:00" }), card("late", "2026-12-28"), card("closed", "2026-12-28", { status: "closed" }), card("done", "2026-12-28", { status: "done" }),
    card("old", "2026-12-28", { archived: true }), card("none", null), card("wrong", "soon")], "p-house001": [card("closed-here", "2026-12-28", { status: "closed" })] };
  const found = dueCards(projects, (project) => list[project], now);
  assert.deepEqual(found.map(({ id }) => id), ["closed", "late", "at-ten", "now"]);
  assert.deepEqual(found.map(({ late }) => Boolean(late)), [true, true, false, false]);
  assert.deepEqual(dueCards([{ ...projects[0], due: false }], (project) => list[project], now), [], "a project with no field Due");
});

test("the note of the home device gives its ID, its name and the format", () => {
  const note = (id, more = "") => `---\ndevice: ${id}\nname: "Desk \\"2\\""\n${more}---\n`, id = "0f0f0f0f-0000-4000-8000-000000000001";
  assert.deepEqual(homeOf(note(id, "format: 1\n")), { id, name: "Desk \"2\"", format: 1 });
  for (const half of [note(id), note(id, "format:"), "x"]) assert.equal(homeOf(half).format, null, "half a note says nothing about the files");
  for (const none of [null, "", "\n"]) assert.equal(homeOf(none), null, "no note, or a write that stopped");
  assert.equal(homeOf(note(id, "format: 7\n")).format, 7);
  assert.equal(homeOf(note(id, "format: 1\nformat: 12\n")).format, 12, "Sync joined the notes of an old and a new version");
  assert.deepEqual(homeOf(note(`${id}${id}`, "format: 2\n")), { id: null, name: "Desk \"2\"", format: 2 }, "two notes that Sync joined");
});

test("Today shows a card one time when Sync kept a second version of its note", () => {
  const note = (basename) => ({ basename, extension: "md" }), files = [note("t-one00001"), note("t-one00001 (Conflicted copy phone 202612301000)")];
  const app = { vault: { getAbstractFileByPath: () => ({ children: files }) }, metadataCache: { getFileCache: () => ({ frontmatter: { kind: "task", id: "t-one00001" } }) } };
  assert.deepEqual(cardsOf(app, "Pencils/Projects/Garden/tasks", ({ basename }) => basename).map(({ file }) => file), [files[0]]);
});
