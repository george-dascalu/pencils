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
  const memory = garden(), size = () => [...memory.files].find(([path]) => path.includes("/.pencils/undo/"))[1].stat.size;
  await edit(open(memory), add("n-new"));
  const store = open(memory), { data } = await ask(store, "GET", "/boards/b-plan0001/operations");
  assert.deepEqual(data.operations.map(({ summary }) => summary), ["Added 1 object"]);
  assert.equal((await ask(store, "POST", "/boards/b-plan0001/undo", { operation: data.operations[0].id })).status, 200);
  assert.equal(node(await board(store), "n-new"), undefined);
  store.undoBytes = 3000;
  for (let i = 0; i < 40; i++) await edit(store, set("n-note", { text: `Seeds ${i}` }));
  assert.ok(size() < 7000, String(size()));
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

// A person's words on all boards of a device, and how many boards there are.
const everywhere = async (store) => { const all = await boards(store), found = new Set(); for (const { id } of all) for (const word of words(await board(store, id))) found.add(word); return { found, count: all.length }; };
const stroke = (store, revision, text, id = `n-${text}`) => ask(store, "PATCH", "/boards/b-plan0001", { revision, operationId: `op-${text}`, changes: [{ kind: "nodes", id, before: null, after: { id, type: "sticky", text, x: 0, y: 0, w: 100, h: 100 } }] });

for (const [name, theirs, count] of [["a merge", add("n-phone", "Roses"), 1], ["a conflict", set("n-note", { text: "Roses" }), 2]])
  test(`a stop or a failed write at any place of ${name} loses no saved work`, async () => {
    const { desk, phone } = await devices();
    await edit(desk.store, set("n-note", { text: "Tulips" }));
    await edit(desk.store, add("n-desk", "From the desk"));
    await edit(phone.store, theirs);
    desk.memory.put(BOARD, read(phone.memory));
    const base = desk.memory, whole = base.copy();
    await open(whole).settleAll();
    assert.ok(whole.writes() > 5);
    for (let at = 1; at <= whole.writes(); at++) for (const kind of ["stop", "fail"]) {
      const memory = base.copy({ [kind]: at }), first = open(memory);
      await first.settleAll().catch(() => {});
      for (const store of kind === "stop" ? [open(memory.copy())] : [first, open(memory)]) { // after a failed write, also without a restart
        await store.settleAll();
        const { found, count: all } = await everywhere(store);
        assert.deepEqual(["Tulips", "Roses", "From the desk"].filter((word) => !found.has(word)), [], `${kind} ${at}`);
        assert.equal(all, count, `${kind} ${at}`);
        assert.equal((await stroke(store, (await board(store)).revision, "Later", `n-${kind}${at}`)).status, 200, `${kind} ${at}`);
      }
    }
  });

test("a stop or a failed write at any place of a save, and then the version of another device: each answered change is there", async () => {
  const { desk, phone } = await devices();
  await edit(desk.store, add("n-one", "One"));
  await edit(phone.store, add("n-phone", "From the phone"));
  const { revision } = await board(desk.store), whole = desk.memory.copy();
  await stroke(open(whole), revision, "Two");
  for (let at = 1; at <= whole.writes(); at++) for (const kind of ["stop", "fail"]) {
    const memory = desk.memory.copy({ [kind]: at }), first = open(memory);
    const answered = (await stroke(first, revision, "Two").catch(() => ({}))).status === 200;
    if (kind === "stop") {
      // The page sends the change again before the start looked at this board, or after it.
      for (const early of [true, false]) {
        const copy = memory.copy(), again = open(copy);
        if (!early) await again.settleAll();
        const found = await board(again), sent = await stroke(again, found.revision, "Two");
        assert.equal(sent.status, 200, `${kind} ${at}, ${early}: ${JSON.stringify(found).slice(0, 200)} ${sent.body.slice(0, 200)}`);
        await again.settleAll();
        let seen = await everywhere(again);
        assert.deepEqual([["One", "Two"].filter((word) => !seen.found.has(word)), seen.count], [[], 1], `${kind} ${at}, ${early}`);
        copy.put(BOARD, read(phone.memory)); again.changed(`/${BOARD}`);
        await again.mutate(() => again.settle(`/${BOARD}`));
        seen = await everywhere(again);
        assert.deepEqual(["One", "Two", "From the phone"].filter((word) => !seen.found.has(word)), [], `${kind} ${at}, ${early}, then the phone`);
      }
    } else {
      if (!answered) assert.equal((await stroke(first, (await board(first)).revision, "Two")).status, 200, `${kind} ${at}`);
      memory.put(BOARD, read(phone.memory)); first.changed(`/${BOARD}`);
      await first.mutate(() => first.settle(`/${BOARD}`));
      const seen = await everywhere(first);
      assert.deepEqual(["One", "Two", "From the phone"].filter((word) => !seen.found.has(word)), [], `${kind} ${at}`);
      assert.ok(seen.count <= 2); // a second board, if the disk refused a file of this device
    }
  }
});

test("a change that the store refuses leaves no trace: no second board, and nothing in Undo", async () => {
  const memory = garden({ [`${P}/tasks/t-two00001.md`]: read(garden(), `${P}/tasks/t-one00001.md`).replaceAll("t-one00001", "t-two00001").replace("number: 1", "number: 2").replace("GARD-1", "GARD-2").replace("parent: null", "parent: null\ndependencies:\n  - t-one00001") });
  const store = open(memory);
  await edit(store, (nodes) => [...nodes, { id: "n-two", type: "task", task: "t-two00001", x: 0, y: 200, w: 200, h: 80 }]);
  const { revision } = await board(store);
  await assert.rejects(store.mutate(() => store.boardDependency("p-garden01", "b-plan0001", { revision, edge: "e-circle", newEdge: { id: "e-circle", from: "n-two", to: "n-card" } })), /cycle/);
  await edit(store, add("n-after"));
  const now = await board(store);
  assert.deepEqual([(await boards(store)).length, now.edges.length, (await ask(store, "GET", "/boards/b-plan0001/operations")).data.operations.length], [1, 0, 2]);
});

test("an older version that a person restores on the phone stays, also after the phone draws on it", async () => {
  const { desk, phone, carry } = await devices(), old = read(phone.memory);
  await edit(desk.store, add("n-wrong", "A mistake"));
  await carry(desk);
  assert.ok(words(await board(phone.store)).includes("A mistake"));
  phone.memory.put(BOARD, old); phone.store.changed(`/${BOARD}`);
  await phone.store.mutate(() => phone.store.settle(`/${BOARD}`));
  await edit(phone.store, add("n-phone", "From the phone"));
  await carry(phone);
  await carry(desk);
  for (const { store, copies } of [desk, phone]) assert.deepEqual([words(await board(store)).includes("A mistake"), words(await board(store)).includes("From the phone"), (await boards(store)).length, copies], [false, true, 1, []]);
});

for (const name of ["My plan", "Plan v1.2", "План ".repeat(12)]) test(`a board with the file name "${name}" gets its changes back at the start`, async () => {
  const file = `${P}/boards/${name.trim()}.canvas`, { desk, phone } = await devices();
  for (const { memory } of [desk, phone]) { memory.put(file, read(memory)); memory.files.delete(BOARD); }
  const stores = [open(desk.memory), open(phone.memory, mobile, "phone")];
  for (const [at, text] of ["From the desk", "From the phone"].entries()) {
    const [{ id }] = await boards(stores[at]), now = await board(stores[at], id);
    assert.equal((await ask(stores[at], "PATCH", `/boards/${id}`, { nodes: add(`n-${at}`, text)(now.nodes), revision: now.revision })).status, 200);
  }
  desk.memory.put(file, read(phone.memory, file));
  const store = open(desk.memory);
  await store.settleAll();
  const { found, count } = await everywhere(store);
  assert.deepEqual([found.has("From the desk"), found.has("From the phone"), count], [true, true, 1]);
  assert.ok([...desk.memory.files.keys()].every((path) => path.split("/").every((part) => Buffer.byteLength(part) < 200)), "a file name has a limit of 255 bytes");
});

test("a long evening of drawing with no connection joins too", async () => {
  const { desk, phone } = await devices();
  for (let at = 0; at < 420; at++) await edit(desk.store, set("n-note", { text: `Seeds ${at}` }));
  await edit(phone.store, add("n-phone", "From the phone"));
  desk.memory.put(BOARD, read(phone.memory));
  const store = open(desk.memory);
  await store.settleAll();
  const { found, count } = await everywhere(store);
  assert.deepEqual([found.has("Seeds 419"), found.has("From the phone"), count], [true, true, 1]);
});

test("a folder that is gone, or a long name of the device, does not stop the saves of a board", async () => {
  const { desk, phone } = await devices();
  await edit(desk.store, set("n-note", { text: "Tulips" }));
  await edit(phone.store, set("n-note", { text: "Roses" }));
  desk.memory.put(BOARD, read(phone.memory).replace('"kind":"board"', '"kind":"board","folder":"f-gone"'));
  const store = open(desk.memory);
  store.person = "A very long name of a device ".repeat(20);
  assert.equal((await stroke(store, (await board(store)).revision, "Later")).status, 200);
  const { found, count } = await everywhere(store);
  assert.deepEqual([["Tulips", "Roses", "Later"].filter((word) => !found.has(word)), count], [[], 2]);
});

test("a move of a board to a folder survives the version of another device", async () => {
  const { desk, phone } = await devices(), project = (one) => one.memory.put(`${P}/project.md`, read(one.memory, `${P}/project.md`).replace("color:", "board_folders:\n  - id: f-plans\n    title: Plans\n    parent: null\ncolor:"));
  project(desk); project(phone);
  const stores = [open(desk.memory), open(phone.memory, mobile, "phone")], { revision } = await board(stores[0]);
  assert.equal((await ask(stores[0], "PATCH", "/boards/b-plan0001", { revision, folder: "f-plans" })).status, 200);
  await edit(stores[1], add("n-phone", "From the phone"));
  desk.memory.put(BOARD, read(phone.memory)); stores[0].changed(`/${BOARD}`);
  await stores[0].mutate(() => stores[0].settle(`/${BOARD}`));
  const now = await board(stores[0]);
  assert.deepEqual([now.folder, words(now).includes("From the phone"), (await boards(stores[0])).length], ["f-plans", true, 1]);
});

test("cards stay cards after a new name of the folder, and a path of the person's own notes stays", async () => {
  const memory = garden(), own = "Projects/Work/documents/Spec.md";
  await edit(open(memory), (nodes) => [...nodes, { id: "n-spec", type: "file", file: own, x: 0, y: 0, w: 200, h: 80 }]);
  assert.ok(JSON.parse(read(memory)).nodes.some(({ file }) => file === own));
  const moved = desktop.memoryVault(Object.fromEntries([...memory.files.keys()].map((path) => [path.replace(/^Pencils\//, "Work/"), read(memory, path)])));
  const store = desktop.makeStore({ adapter: moved.adapter, vault: moved.vault }, "Work", { home: true, device: "desk" });
  await edit(store, add("n-new"));
  const files = JSON.parse(read(moved, BOARD.replace("Pencils/", "Work/"))).nodes.map(({ file }) => file).filter(Boolean);
  assert.deepEqual([node(await board(store), "n-card").task, files], ["t-one00001", ["Work/Projects/p-garden01/tasks/t-one00001.md", "Projects/My own note.md", own]]);
});

test("Obsidian's Canvas and a later save here: the version of another device does not take the text of the Canvas without a word", async () => {
  const { desk, phone } = await devices();
  await edit(desk.store, add("n-desk", "From the desk"));
  desk.memory.put(BOARD, read(desk.memory).replace('"nodes":[\n', '"nodes":[\n{"id":"c1","type":"text","text":"From the Canvas","x":0,"y":0,"width":100,"height":50},\n')); desk.store.changed(`/${BOARD}`);
  await edit(desk.store, add("n-later"));
  await edit(phone.store, add("n-phone", "From the phone"));
  desk.memory.put(BOARD, read(phone.memory)); desk.store.changed(`/${BOARD}`);
  await desk.store.mutate(() => desk.store.settle(`/${BOARD}`));
  const { found } = await everywhere(desk.store);
  assert.deepEqual(["From the desk", "From the Canvas", "n-later", "From the phone"].filter((word) => !found.has(word)), []);
});

test("a start reads and writes no board that did not change, and the files of a deleted board go after 30 days", async () => {
  const memory = garden(), index = ".obsidian/plugins/pencils/index.json", first = open(memory);
  for (let at = 0; at < 5; at++) await first.mutate(() => first.createBoard("p-garden01", { title: `Board ${at}`, canvas: { nodes: [], edges: [] } }));
  await boards(first);
  await desktop.indexFile(first, memory.adapter, index).save();
  const later = memory.copy();
  for (const [path, { stat }] of memory.files) later.files.get(path).stat = { ...stat }; // the same times
  const store = open(later), seen = [];
  await desktop.indexFile(store, later.adapter, index).load();
  await store.list();
  const before = later.writes();
  for (const name of ["read", "readBinary"]) { const run = later.adapter[name]; later.adapter[name] = (path) => { seen.push(path); return run(path); }; }
  await store.settleAll();
  assert.deepEqual([seen.filter((path) => /\.canvas|\.jsonl/.test(path)), later.writes() - before], [[], 0]);
  const [gone] = [...later.files.keys()].filter((path) => path.startsWith(`${P}/boards/b-`) && path !== BOARD), side = () => [...later.files.keys()].filter((path) => /\/\.pencils\/(boards|undo)\//.test(path)).length;
  later.files.delete(gone);
  store.summaries.clear();
  assert.equal(side(), 10);
  await store.settleAll();
  assert.equal(side(), 8, "the times in this test are from 2023");
});

test("the first save of a device, a stop or a failed write, and then the version of another device before any repair: an answered change stays", async () => {
  const { desk, phone } = await devices(), { revision } = await board(desk.store), whole = desk.memory.copy();
  await stroke(open(whole), revision, "First");
  await edit(phone.store, add("n-phone", "From the phone"));
  let checked = 0;
  for (let at = 1; at <= whole.writes(); at++) for (const kind of ["stop", "fail"]) {
    const memory = desk.memory.copy({ [kind]: at }), first = open(memory);
    if ((await stroke(first, revision, "First").catch(() => ({}))).status !== 200) continue; // the page sends it again
    checked++;
    const after = kind === "stop" ? memory.copy() : memory;
    after.put(BOARD, read(phone.memory));
    const store = kind === "stop" ? open(after) : first;
    store.changed(`/${BOARD}`);
    await store.settleAll();
    const { found, count } = await everywhere(store);
    assert.deepEqual([["First", "From the phone"].filter((word) => !found.has(word)), count], [[], 1], `${kind} ${at}`);
  }
  assert.ok(checked > 5, String(checked));
});

test("a device that only reads makes no folder when a board comes from outside", async () => {
  const memory = garden(), store = open(memory);
  await board(store);
  memory.put(BOARD, read(memory).replace("Seeds", "Bulbs")); store.changed(`/${BOARD}`);
  await store.returned(`/${BOARD}`);
  await store.settleAll();
  assert.equal(memory.writes(), 0);
  assert.deepEqual(words(await board(store)).includes("Bulbs"), true);
});
