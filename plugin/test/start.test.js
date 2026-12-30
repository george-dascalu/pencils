import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore, indexFile, dispatch, places, memoryVault } from "../dist/test-host.mjs";

const card = (n) => `---\nid: t-${String(n).padStart(8, "0")}\nkind: task\nproject: p-garden01\ntitle: Card ${n}\ntype: task\nstatus: backlog\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags:\n  - bed\ncreated: 2026-12-30T14:43:15.062Z\nupdated: 2026-12-30T14:43:15.063Z\naliases:\n  - GARD-${n}\n  - Card ${n}\nnumber: ${n}\nkey: GARD-${n}\n---\n## Steps\n- [ ] Dig\n- [ ] Plant ${n}\n`;
const board = (id, title) => JSON.stringify({ nodes: [{ id: "n1", type: "text", x: 0, y: 0, width: 100, height: 100, text: "Beans" }], edges: [], pencils: { id, kind: "board", project: "p-garden01", title } });
const vaultOf = (cards) => memoryVault({
  "Notes/Mine.md": "A note of the owner",
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\n---\n",
  "Pencils/Projects/p-garden01/project.md": "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\n---\n",
  "Pencils/Projects/p-garden01/documents/d-plan0001.md": "---\nid: d-plan0001\nkind: document\nproject: p-garden01\ntitle: The plan\n---\n# Spring\n\n- [ ] Beans\n",
  "Pencils/Projects/p-garden01/boards/b-plan0001.canvas": board("b-plan0001", "The beds"),
  "Pencils/Projects/p-garden01/boards/My sketch.canvas": "{\"nodes\":[],\"edges\":[]}",
  "Pencils/Projects/p-garden01/boards/b-broken01.canvas": "{\"nodes\":",
  ...Object.fromEntries(Array.from({ length: cards }, (_, n) => [`Pencils/Projects/p-garden01/tasks/t-${String(n + 1).padStart(8, "0")}.md`, card(n + 1)])),
});
const plain = ({ status, body }) => { const { version, ...rest } = JSON.parse(body); return [status, rest]; }; // each store has its own count
const INDEX = ".obsidian/plugins/pencils/index.json";
const start = async (memory, tree = true) => {
  const store = makeStore({ adapter: memory.adapter, vault: tree ? memory.vault : null }, "Pencils"), index = indexFile(store, memory.adapter, INDEX), before = memory.total();
  const kept = await index.load(), from = performance.now(), snapshot = await store.snapshot("p-garden01", { summaries: true });
  return { store, index, kept, snapshot, calls: memory.total() - before, ms: Math.round(performance.now() - from) };
};

test("a start with an index reads only the notes that changed", async () => {
  const memory = vaultOf(1300), bare = await start(memory, false), first = await start(memory);
  assert.equal(first.snapshot.tasks.length, 1300);
  assert.deepEqual(first.snapshot.tasks, bare.snapshot.tasks);
  await first.index.save();
  const second = await start(memory);
  assert.equal(second.kept, 1303);
  assert.deepEqual(second.snapshot.tasks, first.snapshot.tasks);
  assert.deepEqual([first.snapshot.boards, first.snapshot.warnings], [bare.snapshot.boards, bare.snapshot.warnings]);
  assert.deepEqual([second.snapshot.boards, second.snapshot.warnings.length], [first.snapshot.boards, 1]);
  // Each answer that comes from the index is the answer that comes from the note.
  for (const url of ["/api/projects", "/api/organisations/o-default", "/api/projects/p-garden01", "/api/projects/p-garden01?boards=summary", "/api/projects/p-garden01?boards=summary&board=b-plan0001", "/api/projects/p-garden01/boards/b-plan0001", "/api/projects/p-garden01/tasks/t-00000007", "/api/projects/p-garden01/documents/d-plan0001", "/api/overview"])
    assert.deepEqual(plain(await dispatch(second.store, { url })), plain(await dispatch(first.store, { url })), url);
  memory.put("Pencils/Projects/p-garden01/tasks/t-00000007.md", card(7).replace("Card 7", "Card seven"));
  const third = await start(memory);
  assert.equal(third.snapshot.tasks.find(({ id }) => id === "t-00000007").title, "Card seven");
  console.log({ bare: [bare.calls, bare.ms], tree: [first.calls, first.ms], index: [second.calls, second.ms], oneChange: [third.calls, third.ms], indexBytes: memory.files.get(INDEX).stat.size });
  assert.deepEqual([second.calls, third.calls], [3, 4]); // the index, the folder of the journal, the file that is not a board, and then the changed card
});

test("the text of a deleted note does not stay in the index", async () => {
  const memory = vaultOf(3), { index } = await start(memory), kept = () => memory.files.get(INDEX).text;
  await index.save();
  assert.match(kept(), /Card 2/);
  memory.files.delete("Pencils/Projects/p-garden01/tasks/t-00000002.md");
  const again = await start(memory);
  await places(again.store, memory.vault);
  await again.index.save();
  assert.doesNotMatch(kept(), /Card 2/);
});

test("half an index, or one of another version, is not used", async () => {
  const memory = vaultOf(3), { index } = await start(memory);
  await index.save();
  const { text } = memory.files.get(INDEX);
  for (const bad of [text.slice(0, 200), text.replace('{"app":"', '{"app":"0')]) {
    memory.put(INDEX, bad);
    const again = await start(memory);
    assert.equal(again.kept, 0);
    assert.equal(again.snapshot.tasks.length, 3);
  }
});

test("the index of another folder is not used", async () => {
  const memory = vaultOf(3), { index } = await start(memory);
  await index.save();
  assert.equal(await indexFile(makeStore({ adapter: memory.adapter, vault: memory.vault }, "Other"), memory.adapter, INDEX).load(), 0);
});

test("the store writes nothing into the vault", async () => {
  const memory = vaultOf(3), before = [...memory.files.keys()].join();
  await (await start(memory)).store.list();
  assert.equal([...memory.files.keys()].join(), before);
  assert.deepEqual(Object.keys(memory.calls).filter((name) => !["stat", "read", "readBinary", "list", "exists"].includes(name)), []);
});
