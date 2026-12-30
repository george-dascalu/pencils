// The boards in a vault: a small file with paths that Obsidian knows, Undo after a restart, and two devices that edit one
// board with no connection. Sync takes the last version of a board, so the other one is gone from the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as desktop from "../dist/test-host.mjs";
import * as mobile from "../dist/test-host.mjs?phone"; // its own copy of the code, because one copy knows one vault

const P = "Pencils/Projects/p-garden01", BOARD = `${P}/boards/b-plan0001.canvas`;
const garden = (more = {}) => desktop.memoryVault({
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 2\ntasks:\n  t-one00001: 1\n---\nTask number registry.\n",
  [`${P}/tasks/t-one00001.md`]: "---\nid: t-one00001\nkind: task\nproject: p-garden01\ntitle: Dig\ntype: task\nstatus: todo\npriority: medium\nparent: null\ntags: []\ncreated: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\nnumber: 1\nkey: GARD-1\n---\n",
  [BOARD]: JSON.stringify({ nodes: [
    { id: "n-card", type: "file", file: "Projects/p-garden01/tasks/t-one00001.md", x: 0, y: 0, width: 200, height: 80, pencils: { type: "task" } },
    { id: "n-note", type: "text", text: "Seeds", x: 300, y: 0, width: 200, height: 80, pencils: { type: "sticky" } },
    { id: "n-own", type: "file", file: "Projects/My own note.md", x: 600, y: 0, width: 200, height: 80 },
  ], edges: [], pencils: { id: "b-plan0001", kind: "board", project: "p-garden01", title: "Plan", created: "2026-12-01T10:00:00.000Z", updated: "2026-12-01T10:00:00.000Z", operations: [] } }, null, 2),
  ...more,
});
const read = (memory, path = BOARD) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const open = (memory, kind = desktop, device = "desk") => kind.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: kind === desktop, device, person: device === "desk" ? "Linux PC" : "iPhone" });
const ask = async (store, method, url, body) => { const answer = await (store instanceof mobile.Store ? mobile : desktop).dispatch(store, { method, url: `/api/projects/p-garden01${url}`, body: body && JSON.stringify(body) }); return { ...answer, data: JSON.parse(answer.body) }; };
const board = async (store, id = "b-plan0001") => (await ask(store, "GET", `/boards/${id}`)).data;
const boards = async (store) => { const { boards, warnings } = (await ask(store, "GET", "")).data; assert.deepEqual(warnings, []); return boards; };
const edit = async (store, change) => { const now = await board(store), answer = await ask(store, "PATCH", "/boards/b-plan0001", { nodes: change(now.nodes), revision: now.revision }); assert.equal(answer.status, 200, answer.body); return answer.data; };
const add = (id, text = id) => (nodes) => [...nodes, { id, type: "sticky", text, x: 10, y: 10, w: 100, h: 100 }];
const set = (id, fields) => (nodes) => nodes.map((node) => (node.id === id ? { ...node, ...fields } : node));
const node = (one, id) => one.nodes.find((node) => node.id === id);

test("a board names its cards from the root of the vault, on one line for each object, and its undo log is not in it", async () => {
  const memory = garden(), store = open(memory);
  assert.equal(node(await board(store), "n-card").task, "t-one00001", "the paths of a server");
  await edit(store, add("n-new"));
  const text = read(memory), files = JSON.parse(text).nodes.map(({ file }) => file).filter(Boolean);
  assert.deepEqual(files, ["Pencils/Projects/p-garden01/tasks/t-one00001.md", "Projects/My own note.md"]);
  assert.doesNotMatch(text, /operations/);
  assert.equal(text.split("\n").filter((line) => line.startsWith('{"')).length, 4);
  const again = await board(open(memory));
  assert.deepEqual([node(again, "n-card").task, node(again, "n-own").file, again.nodes.length], ["t-one00001", "Projects/My own note.md", 4]);
});

test("Undo works after a restart, and the log stays small", async () => {
  const memory = garden(), log = `Pencils/.pencils/undo/p-garden01.b-plan0001.desk.jsonl`;
  await edit(open(memory), add("n-new"));
  const store = open(memory), { data } = await ask(store, "GET", "/boards/b-plan0001/operations");
  assert.deepEqual(data.operations.map(({ summary }) => summary), ["Added 1 object"]);
  assert.equal((await ask(store, "POST", "/boards/b-plan0001/undo", { operation: data.operations[0].id })).status, 200);
  assert.equal(node(await board(store), "n-new"), undefined);
  store.undoBytes = 3000;
  for (let i = 0; i < 40; i++) await edit(store, set("n-note", { text: `Seeds ${i}` }));
  assert.ok(memory.files.get(log).stat.size < 7000, String(memory.files.get(log).stat.size));
  const last = (await ask(open(memory), "GET", "/boards/b-plan0001/operations")).data.operations.at(-1);
  assert.equal((await ask(store, "POST", "/boards/b-plan0001/undo", { operation: last.id })).status, 200);
  assert.equal(node(await board(store), "n-note").text, "Seeds 38");
});

test("a board with 600 pen strokes is below 1 MB", async () => {
  const memory = garden(), store = open(memory), stroke = (at) => ({ id: `n-s${at}`, type: "draw", x: at, y: at, w: 200, h: 50, color: "#334455", strokeWidth: 3, brush: "pen", pressure: true,
    points: Array.from({ length: 60 }, (_, i) => [i * 3.25, Math.round(Math.sin(i) * 1000) / 40]), pressures: Array.from({ length: 60 }, (_, i) => (i % 10) / 10) });
  await edit(store, (nodes) => [...nodes, ...Array.from({ length: 600 }, (_, at) => stroke(at))]);
  assert.ok(memory.files.get(BOARD).stat.size < 1_000_000, String(memory.files.get(BOARD).stat.size));
});

// Two devices with the same notes. The one that saved a file last wins, as in Sync.
async function devices() {
  const base = garden();
  await edit(open(base), add("n-first"));
  const side = (kind, device) => { const memory = base.copy(); for (const path of [...memory.files.keys()]) if (path.includes("/.pencils/") && device !== "desk") memory.files.delete(path); return { memory, store: open(memory, kind, device), copies: [] }; };
  const desk = side(desktop, "desk"), phone = side(mobile, "phone"), both = [desk, phone];
  for (const { store, copies } of both) { await boards(store); store.events.on("board-copy", (one) => copies.push(one)); }
  const visible = ({ memory }) => [...memory.files.keys()].filter((path) => !path.includes("/."));
  return { desk, phone, async carry(from) { // from: the device that saved last
    const to = both.find((one) => one !== from);
    for (const path of visible(from)) if (read(from.memory, path) !== read(to.memory, path)) { to.memory.put(path, read(from.memory, path)); to.store.changed(`/${path}`); await to.store.mutate(() => to.store.settle(`/${path}`)); }
  } };
}
const words = (one) => one.nodes.map(({ text, task, file }) => text || task || file).sort();

test("two devices edit one board with no connection: both edits are in the board of both", async () => {
  const { desk, phone, carry } = await devices();
  await edit(desk.store, add("n-desk", "From the desk"));
  await edit(desk.store, set("n-card", { x: 40 }));
  await edit(phone.store, add("n-phone", "From the phone"));
  await edit(phone.store, set("n-note", { text: "Seeds and soil" }));
  await carry(phone); // the phone saved last, so its file replaces the one of the desk
  await carry(desk); // the desk put its edits back, and that is the last save now
  for (const { store, copies } of [desk, phone]) {
    const one = await board(store);
    assert.deepEqual(words(one), ["From the desk", "From the phone", "Projects/My own note.md", "Seeds and soil", "n-first", "t-one00001"]);
    assert.deepEqual([node(one, "n-card").x, (await boards(store)).length, copies], [40, 1, []]);
  }
  await edit(phone.store, add("n-later")); // nothing starts again after that
  await carry(phone);
  assert.deepEqual([words(await board(desk.store)).includes("n-later"), (await boards(desk.store)).length], [true, 1]);
});

test("both devices change the same object: the board has one version, and a second board has the other one", async () => {
  const { desk, phone, carry } = await devices();
  await edit(desk.store, set("n-note", { text: "Tulips" }));
  await edit(desk.store, add("n-desk", "From the desk"));
  await edit(phone.store, set("n-note", { text: "Roses" }));
  await carry(phone);
  await carry(desk);
  for (const { store } of [desk, phone]) {
    const all = await boards(store), copy = all.find(({ id }) => id !== "b-plan0001");
    assert.deepEqual([all.length, node(await board(store), "n-note").text, node(await board(store, copy.id), "n-note").text, words(await board(store, copy.id)).includes("From the desk")], [2, "Roses", "Tulips", true]);
    assert.match(copy.title, /^Plan \(Linux PC, .+\)$/);
  }
  assert.deepEqual([desk.copies.map(({ board }) => board), phone.copies], [["Plan"], []]);
  await carry(phone);
  assert.equal((await boards(desk.store)).length, 2, "one copy only");
});

test("a version that Sync brought while the app was closed gives back the edits at the start, and before the first save", async () => {
  const stroke = async (store) => { // as the page saves: only the change
    const { revision } = await board(store), after = { id: "n-now", type: "sticky", text: "After the start", x: 0, y: 0, w: 100, h: 100 };
    assert.equal((await ask(store, "PATCH", "/boards/b-plan0001", { revision, operationId: "op-1", changes: [{ kind: "nodes", id: "n-now", before: null, after }] })).status, 200);
    assert.ok(words(await board(store)).includes("After the start"));
  };
  for (const start of [(store) => store.settleAll(), stroke]) {
    const { desk, phone } = await devices();
    await edit(desk.store, add("n-desk", "From the desk"));
    await edit(phone.store, add("n-phone", "From the phone"));
    desk.memory.put(BOARD, read(phone.memory));
    const store = open(desk.memory);
    await start(store);
    const found = words(await board(store));
    assert.deepEqual(["From the desk", "From the phone"].filter((text) => !found.includes(text)), []);
  }
});

for (const [when, saves, settle] of [["while Obsidian is open", 1, (store) => store.mutate(() => store.settle(`/${BOARD}`))], ["while Obsidian is closed", 2, (store) => store.settleAll()]])
  test(`an older version that comes back ${when} stays, and the newer one is in a second board`, async () => {
    const { desk: { store, memory } } = await devices(), old = read(memory);
    for (let save = 0; save < saves; save++) await edit(store, add(`n-desk${save}`, "From the desk"));
    memory.put(BOARD, old); store.changed(`/${BOARD}`);
    await settle(store);
    assert.deepEqual([(await boards(store)).length, words(await board(store)).includes("From the desk")], [2, false]);
    await store.settleAll();
    assert.equal((await boards(store)).length, 2);
  });

test("a stop during the save of a stroke makes no second board, and the page can send the stroke again", async () => {
  const base = garden(), first = open(base);
  await edit(first, add("n-one", "One"));
  const { revision } = await board(first), save = (store, revision) => ask(store, "PATCH", "/boards/b-plan0001", { revision, operationId: "op-two", changes: [{ kind: "nodes", id: "n-two", before: null, after: { id: "n-two", type: "sticky", text: "Two", x: 0, y: 0, w: 100, h: 100 } }] });
  const whole = base.copy();
  assert.equal((await save(open(whole), revision)).status, 200);
  assert.ok(whole.writes() > 5);
  for (let stop = 1; stop <= whole.writes(); stop++) {
    const memory = base.copy({ stop });
    await save(open(memory), revision).catch(() => {});
    const store = open(memory.copy());
    await store.settleAll();
    assert.equal((await boards(store)).length, 1, `write ${stop}: ${(await boards(store)).map(({ title }) => title)}`);
    assert.equal((await save(store, (await board(store)).revision)).status, 200, `write ${stop}`);
    const now = (await ask(store, "GET", "/boards/b-plan0001/operations")).data, seen = await board(store);
    assert.deepEqual(words(seen).filter((word) => ["One", "Two"].includes(word)).sort(), ["One", "Two"], `write ${stop}`);
    const last = now.operations.at(-1);
    const undone = await ask(store, "POST", "/boards/b-plan0001/undo", { operation: last.id });
    assert.equal(undone.status, 200, `write ${stop}: ${undone.body}`);
    assert.ok(!words(await board(store)).includes("Two"), `write ${stop}`);
  }
});

test("a second version beside a board, as Sync can make it, is a board of its own", async () => {
  const memory = garden();
  memory.put(BOARD.replace(".canvas", " (Conflicted copy iPhone 202612301405).canvas"), read(memory).replace("Seeds", "Other seeds"));
  const store = open(memory);
  assert.equal(node(await board(store), "n-note").text, "Seeds");
  assert.equal(new Set((await boards(store)).map(({ id }) => id)).size, 2);
});
