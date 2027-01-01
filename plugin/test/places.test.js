import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore, indexFile, places, memoryVault } from "../dist/test-host.mjs";

const INDEX = ".obsidian/plugins/pencils/index.json";
const organisation = (id, title) => ({ [`Pencils/Organisations/${id}.md`]: `---\nid: ${id}\nkind: organisation\ntitle: ${title}\ncolor: "#66856f"\n---\n` });
const project = (id, title, more = "", owner = "o-default") => ({ [`Pencils/Projects/${id}/project.md`]: `---\nid: ${id}\nkind: project\nkey: ${id.slice(2, 6).toUpperCase()}\norganisation: ${owner}\ntitle: ${title}\ncolor: "#587563"\n${more}---\n` });
const page = (id, title, more = "") => ({ [`Pencils/Projects/p-garden01/documents/${id}.md`]: `---\nid: ${id}\nkind: document\nproject: p-garden01\ntitle: ${title}\n${more}---\nText\n` });
const board = (title, size = 0) => JSON.stringify({ nodes: Array.from({ length: Math.max(1, size / 10_000) }, (_, n) => ({ id: `n${n}`, type: "text", x: 0, y: 0, width: 100, height: 100, text: "x".repeat(size ? 10_000 : 1) })), edges: [], pencils: { title } });
const start = async (memory) => {
  const store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils"), index = indexFile(store, memory.adapter, INDEX);
  await index.load();
  const projects = await places(store, memory.vault);
  await index.save();
  return { store, projects, reads: store.calls.read || 0 };
};
const titles = ({ places }) => places.map(({ title }) => title);

test("the second start reads no board, and one changed board gives one read", async () => {
  const boards = Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`Pencils/Projects/p-garden01/boards/b-${String(n).padStart(8, "0")}.canvas`, board(`Board ${n}`, 1_000_000)]));
  const memory = memoryVault({ ...organisation("o-default", "Ours"), ...project("p-garden01", "Garden"), ...page("d-plan0001", "The plan"), ...boards });
  const first = await start(memory), second = await start(memory);
  const names = first.projects[0].places.filter((one) => one.board).map(({ title }) => title);
  assert.equal(names.length, 40);
  assert.equal(names[7], "Board 7");
  assert.deepEqual(second.projects, first.projects);
  assert.equal(second.reads, 0, "the titles of the boards and the documents come from the index");
  memory.put("Pencils/Projects/p-garden01/boards/b-00000007.canvas", board("A new name"));
  const third = await start(memory);
  assert.equal(third.reads, 1);
  assert.ok(titles(third.projects[0]).includes("A new name"));
  console.log({ first: first.store.calls, second: second.store.calls, third: third.store.calls });
});

test("each project has its overview, views, boards and documents in their folders", async () => {
  const folders = "document_folders:\n  - id: f-a\n    title: Plans\n    parent: null\n  - id: f-b\n    title: Spring\n    parent: f-a\n";
  const memory = memoryVault({
    ...organisation("o-default", "Ours"), ...organisation("o-two", "Theirs"),
    ...project("p-garden01", "Garden", folders),
    ...project("p-quiet001", "Quiet", "schema:\n  views_off:\n    - kanban\n    - board\n    - documents\n", "o-two"),
    ...page("d-plan0001", "Beans", "folder: f-b\n"), ...page("d-plan0002", "About"),
    "Pencils/Projects/p-garden01/boards/My sketch.canvas": "{\"nodes\":[],\"edges\":[]}",
    "Pencils/Projects/p-quiet001/boards/b-hidden01.canvas": board("Not shown"),
    "Pencils/Projects/p-quiet001/documents/d-hidden01.md": "---\nid: d-hidden01\nkind: document\nproject: p-quiet001\ntitle: Not shown\n---\n",
  });
  const [garden, quiet] = (await start(memory)).projects;
  assert.deepEqual(titles(garden), ["Overview", "List", "Tree", "Table", "Kanban", "Calendar", "Timeline", "Capacity", "My sketch", "About", "Beans"]);
  assert.deepEqual(titles(quiet), ["Overview", "List", "Tree", "Table", "Calendar", "Timeline", "Capacity"]);
  assert.deepEqual([garden.organisation, quiet.organisation], [{ id: "o-default", title: "Ours" }, { id: "o-two", title: "Theirs" }]);
  const beans = garden.places.at(-1);
  assert.deepEqual([beans.view, beans.document, beans.folder.map(({ title }) => title)], ["documents", "d-plan0001", ["Plans", "Spring"]]);
});

test("a personal space has documents only, and a folder without projects gives none", async () => {
  const memory = memoryVault({ ...organisation("o-default", "Ours"), ...project("p-garden01", "Mine", "personal: me\n"), ...page("d-plan0001", "Note") });
  assert.deepEqual(titles((await start(memory)).projects[0]), ["Note"]);
  const empty = memoryVault({ "Notes/a.md": "x" }), before = [...empty.files.keys()];
  const store = makeStore({ adapter: empty.adapter, vault: empty.vault }, "Pencils");
  assert.deepEqual(await places(store, empty.vault), []);
  assert.deepEqual([...empty.files.keys()], before);
});

test("a saved view has the layouts of its cards, comes after the projects, and needs no repair", async () => {
  const views = "schema:\n  views_off:\n    - board\n    - documents\n    - capacity\n";
  const memory = memoryVault({ ...organisation("o-default", "Ours"), ...project("p-aweek001", "A week", `saved_view:\n  data_sources:\n    - project: p-garden01\n      show: open\n  new_cards: p-garden01\n${views}`), ...project("p-garden01", "Garden") });
  const file = "Pencils/Projects/p-aweek001/project.md";
  memory.put(file, memory.files.get(file).text.replace(/^key: .*\n/m, "")); // a saved view gives no numbers
  const { projects } = await start(memory);
  assert.deepEqual(projects.map(({ title, saved_view: savedView }) => [title, savedView]), [["Garden", false], ["A week", true]]);
  assert.deepEqual(titles(projects[1]), ["Overview", "List", "Tree", "Table", "Kanban", "Calendar", "Timeline"]);
  const home = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true });
  assert.equal(await home.untidy(), true, "the project has no numbers yet");
  await home.repair();
  assert.equal(await home.untidy(), false);
  assert.equal(memory.files.has("Pencils/Projects/p-aweek001/identity.md"), false);
});
