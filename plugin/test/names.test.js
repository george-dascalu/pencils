// The files of a vault with names that a person can read: a folder "Garden", a card "Dig the beds.md", a board "Plan.canvas".
import { test } from "node:test";
import assert from "node:assert/strict";
import * as desktop from "../dist/test-host.mjs";
import * as mobile from "../dist/test-host.mjs?phone"; // its own copy of the code, because one copy knows one vault

const P = "Pencils/Projects/Garden", CARD = `${P}/tasks/Dig the beds.md`, BOARD = `${P}/boards/Plan & sketch.canvas`;
const stamp = "created: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\n";
const garden = (more = {}) => desktop.memoryVault({
  "Pencils/Organisations/Ours.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 2\ntasks:\n  t-one00001: 1\n---\nTask number registry.\n",
  [CARD]: `---\nid: t-one00001\nkind: task\nproject: p-garden01\ntitle: Dig the beds\ntype: task\nstatus: todo\npriority: medium\nparent: null\ntags: []\n${stamp}number: 1\nkey: GARD-1\n---\nFirst text.\n`,
  [BOARD]: JSON.stringify({ nodes: [
    { id: "n-card", type: "file", file: `${P}/tasks/Dig the beds.md`, x: 0, y: 0, width: 200, height: 80 },
    { id: "n-note", type: "text", text: "Seeds", x: 300, y: 0, width: 200, height: 80, pencils: { type: "sticky" } },
    { id: "n-own", type: "file", file: "Projects/Garden/tasks/Dig the beds.md", x: 600, y: 0, width: 200, height: 80 }, // a note of the person, outside Pencils
  ], edges: [], pencils: { id: "b-plan0001", kind: "board", project: "p-garden01", title: "Plan", created: "2026-12-01T10:00:00.000Z", updated: "2026-12-01T10:00:00.000Z", operations: [] } }, null, 2),
  ...more,
});
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const open = (memory, kind = desktop, device = "desk") => kind.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: kind === desktop, device, person: device });
const ask = async (store, method, url, body) => { const answer = await (store instanceof mobile.Store ? mobile : desktop).dispatch(store, { method, url: `/api/projects/p-garden01${url}`, body: body && JSON.stringify(body) }), data = JSON.parse(answer.body); assert.ok(answer.status < 300, `${method} ${url}: ${answer.body}`); return data; };
const visible = (memory) => [...memory.files.keys()].filter((path) => !path.includes("/.")).sort();
const draw = async (store, id) => { const now = await ask(store, "GET", "/boards/b-plan0001"); return ask(store, "PATCH", "/boards/b-plan0001", { nodes: [...now.nodes, { id, type: "sticky", text: id, x: 10, y: 10, w: 100, h: 100 }], revision: now.revision }); };

for (const [name, kind] of [["the home device", desktop], ["another device", mobile]]) test(`${name} opens and saves files with names, and makes no second file`, async () => {
  const memory = garden(), before = visible(memory), store = open(memory, kind);
  const { tasks: [card], boards: [board], warnings } = await ask(store, "GET", "");
  assert.deepEqual([card.id, card.on_disk, board.id, board.on_disk, warnings], ["t-one00001", "Projects/Garden/tasks/Dig the beds.md", "b-plan0001", "Projects/Garden/boards/Plan & sketch.canvas", []]);
  assert.deepEqual(board.nodes.map(({ task, file, text }) => task || file || text), ["t-one00001", "Seeds", "Projects/Garden/tasks/Dig the beds.md"]);
  await ask(store, "PATCH", "/tasks/t-one00001", { body: "Second text.", revision: card.revision });
  await draw(store, "n-new");
  assert.match(read(memory, CARD), /Second text\./);
  assert.deepEqual(JSON.parse(read(memory, BOARD)).nodes.map(({ file }) => file).filter(Boolean), [CARD, "Projects/Garden/tasks/Dig the beds.md"]);
  assert.deepEqual(visible(memory), before);
  const again = open(memory, kind), { operations } = await ask(again, "GET", "/boards/b-plan0001/operations");
  await ask(again, "POST", "/boards/b-plan0001/undo", { operation: operations.at(-1).id });
  assert.equal((await ask(again, "GET", "/boards/b-plan0001")).nodes.length, 3);
  assert.deepEqual(visible(memory), before);
});

test("a device that only reads shows the files with names", async () => {
  const memory = garden(), store = desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { readOnly: true }), before = [...memory.files.keys()];
  const { tasks, boards, warnings } = await ask(store, "GET", "");
  assert.deepEqual([tasks.length, boards.length, warnings], [1, 1, []]);
  assert.deepEqual([...memory.files.keys()], before);
});

test("what a device knows of a board stays when the board and its folder get other names", async () => {
  const desk = garden(), phone = desk.copy(), first = open(desk), second = open(phone, mobile, "phone");
  await draw(first, "n-desk");
  const mine = read(desk, BOARD);
  await draw(second, "n-phone");
  // Sync brings the version of the phone, and a person gave the folder another name on the way.
  await desk.adapter.rename(P, "Pencils/Projects/Beds");
  await desk.adapter.rename("Pencils/Projects/Beds/boards/Plan & sketch.canvas", "Pencils/Projects/Beds/boards/Sketch.canvas");
  desk.put("Pencils/Projects/Beds/boards/Sketch.canvas", read(phone, BOARD));
  first.changed();
  await first.list();
  await first.returned("/Pencils/Projects/Beds/boards/Sketch.canvas");
  const { boards: [board], warnings } = await ask(first, "GET", "");
  assert.deepEqual([board.nodes.map(({ id }) => id).filter((id) => /desk|phone/.test(id)).sort(), warnings], [["n-desk", "n-phone"], []]);
  assert.equal(board.nodes.find(({ id }) => id === "n-card").task, "t-one00001");
  assert.ok(mine);
});

test("the second start reads no board and no card with a name", async () => {
  const memory = garden(), index = ".obsidian/plugins/pencils/index.json", begin = async () => { const store = open(memory), file = desktop.indexFile(store, memory.adapter, index); await file.load(); await desktop.places(store, memory.vault); await store.children("p-garden01", "tasks"); await file.save(); return store; };
  await begin();
  const before = memory.calls.read || 0, { calls } = await begin();
  assert.ok((calls.read || 0) <= 2, `${calls.read} reads after ${before}`); // the card register, and the journal
});

test("the home device corrects a note with a name", async () => {
  const memory = garden(), store = open(memory);
  await store.tidy(true);
  memory.put(CARD, read(memory, CARD).replace("status: todo", "status: nonsense"));
  store.changed(`/${CARD}`);
  await store.tidy();
  assert.match(read(memory, CARD), /^status: todo$/m);
});
