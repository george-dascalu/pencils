// The home device gives a file a new name, and a device with no connection changes the old file at the same time. Obsidian
// Sync carries a new name as a deleted file and a new one, and it keeps a file that one side deleted and the other changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as desktop from "../dist/test-host.mjs";
import * as mobile from "../dist/test-host.mjs?phone"; // its own copy of the code, because one copy knows one vault

const stamp = "created: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\n", P = "Pencils/Projects/Garden";
const note = (id, title, number, body = "First line.\n\nLast line.") => `---\nid: ${id}\nkind: task\nproject: p-garden01\ntitle: ${title}\ntype: task\nstatus: todo\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags: []\n${stamp}aliases:\n  - GARD-${number}\n  - ${title}\nnumber: ${number}\nkey: GARD-${number}\nsaved_as: GARD-${number} ${title}\n---\n${body}\n`;
const garden = (more = {}) => desktop.memoryVault({
  "Pencils/Organisations/Ours.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\nsaved_as: Ours\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\nsaved_as: Garden\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 3\ntasks:\n  t-one00001: 1\n  t-two00001: 2\n---\nTask number registry.\n",
  [`${P}/tasks/GARD-1 Dig.md`]: note("t-one00001", "Dig", 1), [`${P}/tasks/GARD-2 Plant.md`]: note("t-two00001", "Plant", 2),
  [`${P}/documents/Brief.md`]: `---\nid: d-brief0001\nkind: document\nproject: p-garden01\ntitle: Brief\n${stamp}saved_as: Brief\n---\nAll about the garden.\n`,
  [`${P}/boards/Plan.canvas`]: JSON.stringify({ nodes: [{ id: "n-card", type: "file", file: `${P}/tasks/GARD-1 Dig.md`, x: 0, y: 0, width: 200, height: 80 }], edges: [], pencils: { id: "b-plan0001", kind: "board", project: "p-garden01", title: "Plan", saved_as: "Plan", created: "2026-12-01T10:00:00.000Z", updated: "2026-12-01T10:00:00.000Z" } }, null, 2),
  ...more,
});
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const visible = (memory) => [...memory.files.keys()].filter((path) => !path.includes("/.")).sort();
const ask = async (store, method, url, body) => { const answer = await (store instanceof mobile.Store ? mobile : desktop).dispatch(store, { method, url: `/api/projects${url}`, body: body && JSON.stringify(body) }), data = JSON.parse(answer.body); assert.ok(answer.status < 300, `${method} ${url}: ${answer.body}`); return data; };
const change = async (store, url, input) => ask(store, "PATCH", url, { ...input, revision: (await ask(store, "GET", url)).revision ?? (await ask(store, "GET", "")).projects.find(({ id }) => url === `/${id}`).revision });
const all = async (store) => { const { tasks, documents, boards, project, warnings } = await ask(store, "GET", "/p-garden01"); return { tasks: tasks.sort((a, b) => (a.id < b.id ? -1 : 1)), documents, boards, project, warnings }; };
const draw = async (store, id) => { const now = await ask(store, "GET", "/p-garden01/boards/b-plan0001"); return ask(store, "PATCH", "/p-garden01/boards/b-plan0001", { nodes: [...now.nodes, { id, type: "sticky", text: id, x: 10, y: 10, w: 100, h: 100 }], revision: now.revision }); };

async function devices(base = garden()) {
  let old = base;
  const side = (home) => { const memory = base.copy(); return { memory, store: (home ? desktop : mobile).makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home, device: home ? "desk" : "phone", person: home ? "Desk" : "Phone" }) }; };
  const desk = side(true), phone = side(false), both = [desk, phone], said = [];
  desk.store.events.on("joined", (one) => said.push(one));
  const carry = async () => {
    const news = [[], []];
    for (const path of new Set(both.flatMap(({ memory }) => visible(memory)))) {
      const [before, mine, theirs] = [old, desk.memory, phone.memory].map((memory) => read(memory, path));
      if (mine === theirs) continue;
      const now = mine === before ? theirs : theirs === before ? mine : mine ?? theirs; // a changed file wins over a deleted one
      assert.ok(mine === before || theirs === before || mine === undefined || theirs === undefined, `both devices changed ${path}`);
      both.forEach(({ memory }, at) => { if (read(memory, path) === now) return; if (now === undefined) memory.files.delete(path); else memory.put(path, now); news[at].push(path); });
    }
    old = desk.memory.copy();
    for (const [at, { store }] of both.entries()) for (const path of news[at]) { store.changed(`/${path}`); if (!path.endsWith(".canvas") || read(both[at].memory, path)) await store.outside(`/${path}`); } // as native.js
  };
  for (const { store } of both) await all(store);
  return { desk, phone, carry, said, async sync() {
    await carry(); await desk.store.tidy(); await carry(); await carry();
    const [one, two] = [await all(desk.store), await all(phone.store)];
    assert.deepEqual(one.warnings, []);
    assert.deepEqual(visible(desk.memory), visible(phone.memory));
    assert.deepEqual(two.tasks, one.tasks);
    return one;
  } };
}

test("a card gets a new name while a phone with no connection changes it: one file, with both changes", async () => {
  const { desk, phone, sync, said } = await devices();
  await change(desk.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds" });
  await change(phone.store, "/p-garden01/tasks/t-one00001", { status: "done", tags: ["bed"], body: "First line.\n\nA line from the phone.\n\nLast line." });
  const { tasks: [one] } = await sync();
  assert.deepEqual([one.title, one.status, one.tags, one.body.trim()], ["Dig the beds", "done", ["bed"], "First line.\n\nA line from the phone.\n\nLast line."]);
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("/tasks/")), [`${P}/tasks/GARD-1 Dig the beds.md`, `${P}/tasks/GARD-2 Plant.md`]);
  assert.deepEqual(said, []);
  await change(phone.store, "/p-garden01/tasks/t-one00001", { status: "todo" }); // the card is not locked
  assert.equal((await sync()).tasks[0].status, "todo");
});

test("an old file that comes back with no change goes away", async () => {
  const { desk, sync } = await devices(), text = read(desk.memory, `${P}/tasks/GARD-1 Dig.md`);
  await change(desk.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds" });
  await sync();
  desk.memory.put(`${P}/tasks/GARD-1 Dig.md`, text);
  desk.store.changed(`/${P}/tasks/GARD-1 Dig.md`);
  const { tasks } = await sync();
  assert.deepEqual(tasks.map(({ title }) => title), ["Dig the beds", "Plant"]);
  assert.ok(!visible(desk.memory).includes(`${P}/tasks/GARD-1 Dig.md`));
});

test("both devices change the same text of a card or a document that gets a new name: the other text is in a second one", async () => {
  const { desk, phone, sync, said } = await devices();
  await change(desk.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds", body: "Text from the desk." });
  await change(phone.store, "/p-garden01/tasks/t-one00001", { body: "Text from the phone." });
  await change(desk.store, "/p-garden01/documents/d-brief0001", { title: "The brief", body: "Another text from the desk." });
  await change(phone.store, "/p-garden01/documents/d-brief0001", { body: "Another text from the phone." });
  const { tasks, documents } = await sync();
  assert.deepEqual(tasks.map(({ body }) => body.trim()).sort(), ["First line.\n\nLast line.", "Text from the desk.", "Text from the phone."]);
  assert.deepEqual(documents.map(({ body }) => body.trim()).sort(), ["Another text from the desk.", "Another text from the phone."]);
  assert.deepEqual(said.map(({ title, copy }) => [title, copy.startsWith(`${title} (another device, `)]).sort(), [["Dig the beds", true], ["The brief", true]]);
});

// The time of a save finds the version that the phone had. Here it is the time of a later version, with the new name.
test("a phone saves a card with the old name in the same millisecond as the home device one with the new name: both texts stay", async () => {
  const { desk, phone, sync } = await devices(), url = "/p-garden01/tasks/t-one00001", old = `${P}/tasks/GARD-1 Dig.md`;
  await change(desk.store, url, { title: "Dig the beds" });
  const { updated } = await change(desk.store, url, { body: "First line.\n\nLast line.\n\nText from the desk." });
  await change(desk.store, url, { priority: "high" }); // the version from before is in the log now
  await change(phone.store, url, { body: "First line.\n\nText from the phone.\n\nLast line." });
  phone.memory.put(old, read(phone.memory, old).replace(/^updated: .*$/m, `updated: ${updated}`));
  phone.store.changed(`/${old}`);
  const text = (await sync()).tasks.map(({ body }) => body).join("\n");
  for (const one of ["desk", "phone"]) assert.ok(text.includes(`Text from the ${one}.`), one);
});

test("a project gets a new name while a phone with no connection works in it: all its work is in the new folder", async () => {
  const { desk, phone, sync } = await devices();
  await draw(desk.store, "n-desk");
  await change(desk.store, "/p-garden01", { title: "Beds" });
  await change(phone.store, "/p-garden01/tasks/t-one00001", { status: "done" });
  const made = await ask(phone.store, "POST", "/p-garden01/tasks", { title: "From the phone" });
  await draw(phone.store, "n-phone");
  await change(phone.store, "/p-garden01", { color: "#123456" });
  const { tasks, boards, project } = await sync();
  assert.deepEqual([project.title, project.color], ["Beds", "#123456"]);
  assert.deepEqual(tasks.map(({ id, status }) => [id, status]).sort(), [["t-one00001", "done"], ["t-two00001", "todo"], [made.id, made.status]].sort());
  assert.deepEqual([boards.length, boards[0].nodes.map(({ id }) => id).sort(), boards[0].nodes.find(({ id }) => id === "n-card").task], [1, ["n-card", "n-desk", "n-phone"], "t-one00001"]);
  assert.deepEqual(visible(desk.memory).filter((path) => path.startsWith(P)), []);
  assert.ok(!desk.memory.folders.has(P), "the empty folder is gone too");
  assert.ok(visible(desk.memory).includes("Pencils/Projects/Beds/tasks/GARD-3 From the phone.md"));
});

test("a document and a board that come back to a renamed project, where another file has their name, still follow their titles", async () => {
  const { desk, phone, sync } = await devices();
  await change(desk.store, "/p-garden01", { title: "Yard" });
  await ask(desk.store, "DELETE", "/p-garden01/documents/d-brief0001", { revision: (await ask(desk.store, "GET", "/p-garden01/documents/d-brief0001")).revision });
  await ask(desk.store, "POST", "/p-garden01/tasks", { title: "Brief" });
  await change(phone.store, "/p-garden01/documents/d-brief0001", { title: "The brief", body: "From the phone." });
  const sketch = await ask(phone.store, "POST", "/p-garden01/boards", { title: "Sketch" });
  const { documents: [one] } = await sync();
  assert.deepEqual([one.title, one.body.trim(), one.on_disk], ["The brief", "From the phone.", "Projects/Yard/documents/The brief.md"]);
  await change(desk.store, `/p-garden01/boards/${sketch.id}`, { title: "Ideas" });
  assert.ok(visible(desk.memory).includes("Pencils/Projects/Yard/boards/Ideas.canvas"), visible(desk.memory).join("\n"));
});

test("an old file in the new folder and one in the old folder come back together: one document and one board, with all lines", async () => {
  const { desk } = await devices(), { memory, store } = desk, brief = read(memory, `${P}/documents/Brief.md`), note = read(memory, `${P}/project.md`), plan = JSON.parse(read(memory, `${P}/boards/Plan.canvas`)), Y = "Pencils/Projects/Yard";
  const board = (id) => JSON.stringify({ ...plan, nodes: [...plan.nodes, { id, type: "text", text: id, x: 0, y: 0, width: 50, height: 50 }] }, null, 2);
  await change(store, "/p-garden01", { title: "Yard" });
  await change(store, "/p-garden01/documents/d-brief0001", { title: "The brief" });
  await change(store, "/p-garden01/boards/b-plan0001", { title: "Sketch" });
  for (const [path, text] of [
    [`${Y}/documents/Brief.md`, brief.replace("All about", "From the tablet.\n\nAll about")], [`${Y}/boards/Plan.canvas`, board("tablet")],
    [`${P}/project.md`, note], [`${P}/documents/Brief.md`, brief.replace("garden.\n", "garden.\n\nFrom the phone.\n")], [`${P}/boards/Plan.canvas`, board("phone")],
  ]) { memory.put(path, text); store.changed(`/${path}`); }
  await store.tidy();
  const { documents, boards, warnings } = await all(store), text = documents.map(({ body }) => body).join("\n");
  assert.deepEqual(warnings, []);
  assert.deepEqual(visible(memory).filter((path) => path.startsWith(`${P}/`) || /\/(Brief|Plan)( \d+)?\.(md|canvas)$/.test(path)), []);
  for (const line of ["From the tablet.", "From the phone.", "All about the garden."]) assert.ok(text.includes(line), `${line}\n${text}`);
  assert.ok(boards.some(({ title }) => title === "Sketch"));
});

for (const moment of ["before the join", "during the join"]) test(`a person types on the board ${moment} while the version of the phone comes back: both texts stay, and a message says so`, async () => {
  const { desk, said } = await devices(), { memory, store } = desk, old = `${P}/boards/Plan.canvas`, now = `${P}/boards/Map.canvas`;
  const write = (path, id) => { const board = JSON.parse(read(memory, path)); board.nodes.push({ id, type: "text", text: `From the ${id}`, x: 0, y: 200, width: 100, height: 50 }); return JSON.stringify(board, null, "\t"); };
  await draw(store, "n-first"); // from now on, the file says if somebody changed it after the save
  const phone = write(old, "phone");
  await change(store, "/p-garden01/boards/b-plan0001", { title: "Map" });
  const type = () => memory.put(now, write(now, "desk"));
  if (moment === "before the join") type(); else { const { temporary } = store; store.temporary = (file) => { if (file === `/${now}`) { store.temporary = temporary; type(); } return temporary.call(store, file); }; }
  memory.put(old, phone);
  store.changed(`/${old}`);
  for (let n = 0; n < 3; n++) { store.changed(`/${now}`); await store.tidy(); await store.returned(`/${now}`); }
  const { boards, warnings } = await all(store), text = [...memory.files.keys()].filter((path) => path.startsWith("Pencils/.pencils/old/") || path.startsWith(`${P}/`)).map((path) => read(memory, path)).join("\n");
  assert.deepEqual([boards.length, warnings], [1, []]);
  assert.match(JSON.stringify(boards[0].nodes), /From the phone/);
  assert.match(text, /From the desk/);
  assert.deepEqual(said, [{ title: "Map", copy: null }]);
});

test("a board that no plugin saved comes back with a change: the board stays, and a message says where the other version is", async () => {
  const { desk, said } = await devices(), { memory, store } = desk, old = `${P}/boards/Plan.canvas`, board = JSON.parse(read(memory, old));
  await change(store, "/p-garden01/boards/b-plan0001", { title: "Map" });
  memory.put(old, JSON.stringify(board, null, 2));
  store.changed(`/${old}`);
  await store.tidy();
  assert.deepEqual(said, []);
  board.nodes.push({ id: "phone", type: "text", text: "From the phone", x: 0, y: 200, width: 100, height: 50 });
  memory.put(old, JSON.stringify(board, null, 2));
  store.changed(`/${old}`);
  await store.tidy();
  assert.deepEqual([said, visible(memory).filter((path) => path.endsWith(".canvas"))], [[{ title: "Map", copy: null }], [`${P}/boards/Map.canvas`]]);
  assert.ok([...memory.files.keys()].some((path) => path.startsWith("Pencils/.pencils/old/") && read(memory, path).includes("From the phone")));
});

test("an organisation gets a new name while a phone changes it", async () => {
  const { desk, phone, sync } = await devices(), update = async (store, kind, input) => { const { revision } = (await store.listOrganisations()).organisations[0]; await store.mutate(() => store.updateOrganisation("o-default", { ...input, revision })); };
  await update(desk.store, desktop, { title: "Our home" });
  await update(phone.store, mobile, { color: "#123456" });
  await sync();
  const { organisations, warnings } = await desk.store.listOrganisations();
  assert.deepEqual([organisations.map(({ id, title, color }) => [id, title, color]), warnings ?? []], [[["o-default", "Our home", "#123456"]], []]);
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("Organisations")), ["Pencils/Organisations/Our home.md"]);
});

test("a phone gives no names: the home device gives them when the file rests", async () => {
  const { desk, phone, carry, sync } = await devices();
  const made = await ask(phone.store, "POST", "/p-garden01/tasks", { title: "Water" });
  await change(phone.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds" });
  await change(phone.store, "/p-garden01", { title: "Beds" });
  assert.deepEqual(visible(phone.memory).filter((path) => path.includes("/tasks/")), [`${P}/tasks/GARD-1 Dig.md`, `${P}/tasks/GARD-2 Plant.md`, `${P}/tasks/${made.id}.md`]);
  desk.store.patience = Date.now(); // a moment ago is too early
  await carry();
  assert.equal(await desk.store.tidy(), true);
  assert.ok(read(desk.memory, `${P}/tasks/${made.id}.md`));
  desk.store.patience = 0;
  const { tasks } = await sync();
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("/tasks/")), ["GARD-1 Dig the beds", "GARD-2 Plant", "GARD-3 Water"].map((name) => `Pencils/Projects/Beds/tasks/${name}.md`));
  assert.deepEqual(tasks.map(({ number }) => number).sort(), [1, 2, 3]);
});

test("another document does not get a name that a document had, because Sync would join their texts, and a card has its ID", async () => {
  const { desk, sync } = await devices();
  const { id } = await ask(desk.store, "POST", "/p-garden01/documents", { title: "Plant" });
  await change(desk.store, "/p-garden01/documents/d-brief0001", { title: "The brief" });
  await ask(desk.store, "POST", "/p-garden01/documents", { title: "Brief" });
  for (const title of ["Sow", "Plant"]) await change(desk.store, `/p-garden01/documents/${id}`, { title });
  await change(desk.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds" });
  await ask(desk.store, "POST", "/p-garden01/tasks", { title: "Dig" });
  await sync();
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("/documents/")), ["Brief 2", "Plant", "The brief"].map((name) => `${P}/documents/${name}.md`));
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("/tasks/")), ["GARD-1 Dig the beds", "GARD-2 Plant", "GARD-3 Dig"].map((name) => `${P}/tasks/${name}.md`));
});

test("a new name comes to a phone file by file: the phone makes no second project and writes nothing", async () => {
  const { desk, phone } = await devices();
  const before = visible(desk.memory), old = desk.memory.copy();
  await change(desk.store, "/p-garden01", { title: "Beds" });
  const steps = [...before.filter((path) => !desk.memory.files.has(path)).map((path) => [path]), ...visible(desk.memory).filter((path) => read(old, path) !== read(desk.memory, path)).map((path) => [path, read(desk.memory, path)])];
  for (const order of [steps, [...steps].reverse(), [...steps].sort(([a], [b]) => (a.slice(-9) < b.slice(-9) ? -1 : 1))]) {
    const memory = phone.memory.copy(), store = mobile.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { device: "phone" });
    await store.list();
    for (const [path, text] of order) {
      if (text === undefined) memory.files.delete(path); else memory.put(path, text);
      store.changed(`/${path}`);
      const writes = memory.writes();
      await store.list();
      await store.settleAll();
      assert.equal(memory.writes(), writes);
    }
    const { tasks, boards, project, warnings } = await all(store);
    assert.deepEqual([tasks.length, boards[0].nodes[0].task, project.title, warnings], [2, "t-one00001", "Beds", []]);
  }
});

test("a stop at any write of the repair loses nothing, and the next start completes it", async () => {
  const { desk, phone, carry } = await devices();
  await draw(desk.store, "n-desk");
  await change(desk.store, "/p-garden01", { title: "Beds" });
  await change(desk.store, "/p-garden01/tasks/t-two00001", { title: "Sow", body: "Text from the desk." });
  await change(phone.store, "/p-garden01/tasks/t-one00001", { status: "done" });
  await change(phone.store, "/p-garden01/tasks/t-two00001", { body: "Text from the phone." });
  await draw(phone.store, "n-phone");
  await carry();
  const begin = async (memory) => { const store = desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk" }); await desktop.indexFile(store, memory.adapter, "index.json").load(); return store; };
  await desktop.indexFile(desk.store, desk.memory.adapter, "index.json").save();
  const whole = desk.memory.copy(), from = whole.writes();
  await (await begin(whole)).tidy();
  assert.ok(whole.writes() - from > 20);
  for (let stop = 1; stop <= whole.writes() - from; stop++) {
    const memory = desk.memory.copy({ stop });
    await (await begin(memory)).tidy().catch(() => {});
    const after = memory.copy(), store = await begin(after);
    await store.settleAll();
    await store.tidy(true);
    const { tasks, boards, warnings } = await all(store);
    assert.deepEqual([tasks.map(({ status, body }) => `${status}: ${body.trim()}`).sort(), ["n-desk", "n-phone"].filter((id) => !boards.some(({ nodes }) => nodes.some((one) => one.id === id))), warnings],
      [["done: First line.\n\nLast line.", "todo: Text from the desk.", "todo: Text from the phone."], [], []], `stop ${stop}`);
    assert.deepEqual(visible(after).filter((path) => path.startsWith(P)), [], `stop ${stop}`);
  }
});

// The home device writes the new name into the note before it moves the file, and Sync can take the note at that moment.
for (const [what, url, input, from, to] of [
  ["a card", "/p-garden01/tasks/t-one00001", { title: "Dig the beds" }, `${P}/tasks/GARD-1 Dig.md`, `${P}/tasks/GARD-1 Dig the beds.md`],
  ["a project", "/p-garden01", { title: "Yard" }, `${P}/project.md`, "Pencils/Projects/Yard/project.md"],
]) test(`a phone changes ${what} that has its new name in the note, but not yet on the file: one file, with both changes`, async () => {
  const { desk, phone, sync } = await devices(), change2 = what === "a card" ? { tags: ["bed"] } : { color: "#123456" };
  await change(desk.store, url, input);
  phone.memory.put(from, read(desk.memory, to));
  phone.store.changed(`/${from}`);
  await change(phone.store, url, change2);
  const { tasks: [card], project } = await sync(), now = what === "a card" ? card : project;
  assert.deepEqual([now.title, now.tags ?? now.color], [input.title, change2.tags ?? change2.color]);
  assert.deepEqual([visible(desk.memory).includes(from), visible(desk.memory).includes(to)], [false, true]);
});

// The correction waits for its turn, and the save before it gives the file another name. Then Sync brings the old file again.
test("the home device corrects no old file that came back while it waited: the text of the phone stays", async () => {
  const { desk, phone, carry, sync } = await devices(), url = "/p-garden01/tasks/t-one00001", from = `${P}/tasks/GARD-1 Dig.md`;
  await change(phone.store, url, { tags: ["bed"] });
  await carry();
  await desk.store.read(`/${from}`);
  assert.equal(desk.store.before.size, 1); // the home device looks at this change
  await change(phone.store, url, { body: "First line.\n\nA line from the phone.\n\nLast line." });
  const theirs = read(phone.memory, from).replace("saved_as: GARD-1 Dig\n", "saved_as: GARD-1 Dig the beds\n"); // Sync took the note of the desk before its file had the new name
  assert.match(theirs, /saved_as: GARD-1 Dig the beds/);
  let go; const gate = new Promise((done) => { go = done; }), { revision } = await desk.store.read(`/${from}`);
  const save = desk.store.mutate(async () => { await gate; await desk.store.updateTask("p-garden01", "t-one00001", { title: "Dig the beds", revision }); });
  const back = save.then(() => { for (const { memory } of [desk, phone]) memory.put(from, theirs); desk.store.changed(`/${from}`); });
  const look = desk.store.tidy();
  await new Promise((done) => setTimeout(done, 20));
  go();
  await back; await look;
  const { tasks: [one] } = await sync();
  assert.deepEqual([one.title, one.tags, one.body.trim()], ["Dig the beds", ["bed"], "First line.\n\nA line from the phone.\n\nLast line."]);
  assert.equal(desk.store.before.size, 0);
});

test("a copy from a person, and two files that nobody knows, stay as they are", async () => {
  const { desk, sync } = await devices(), at = `${P}/tasks/GARD-1 Dig.md`, text = read(desk.memory, at);
  desk.memory.put(`${P}/tasks/GARD-2 Sow.md`, text.replace("saved_as: GARD-1 Dig", "saved_as: GARD-2 Sow")); // the home device did not give this name
  desk.store.changed(`/${P}/tasks/GARD-2 Sow.md`);
  const before = visible(desk.memory);
  await desk.store.tidy();
  assert.deepEqual(visible(desk.memory), before);
  const { tasks, warnings } = await all(desk.store);
  assert.deepEqual([tasks.map(({ title }) => title), warnings.length], [["Plant"], 1]);
  assert.match(warnings[0], /"GARD-1 Dig" and "GARD-2 Sow" are the same card/);
  assert.ok(sync);
});

test("two files of one board with names that Pencils gave: an error, and the work of the home device goes on", async () => {
  const memory = garden(), plan = read(memory, `${P}/boards/Plan.canvas`), sketch = plan.replaceAll('"Plan"', '"Sketch"');
  memory.put(`${P}/boards/Sketch.canvas`, sketch);
  memory.put(`${P}/tasks/t-three001.md`, note("t-three001", "Water", 3).replace("saved_as: GARD-3 Water", "saved_as: t-three001"));
  const store = desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk", person: "Desk" });
  await store.tidy(true);
  const { boards, warnings } = await all(store);
  assert.deepEqual([boards.length, warnings.length], [0, 1]);
  assert.match(warnings[0], /^boards: "Plan" and "Sketch" are the same board/);
  assert.deepEqual([read(memory, `${P}/boards/Plan.canvas`), read(memory, `${P}/boards/Sketch.canvas`)], [plan, sketch]);
  assert.ok(memory.files.has(`${P}/tasks/GARD-3 Water.md`), visible(memory).join("\n"));
});

test("a stop in the middle of the log of the names spoils only its own line", async () => {
  const { desk, phone, sync } = await devices(), log = "Pencils/.pencils/renames.jsonl";
  desk.memory.put(log, '{"at":17988');
  await change(desk.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds" });
  desk.memory.put(log, `${read(desk.memory, log)}\n${JSON.stringify({ at: Date.now(), names: { "Projects/p-garden01/tasks/t-one00001.md": ["Dig the beds", "Never"] }, texts: {} })}`); // and a save that failed has its name there too
  desk.store.renamed = null; // the next start
  await change(phone.store, "/p-garden01/tasks/t-one00001", { status: "done" });
  const { tasks: [one] } = await sync();
  assert.deepEqual([one.title, one.status, one.on_disk], ["Dig the beds", "done", "Projects/Garden/tasks/GARD-1 Dig the beds.md"]);
});

test("two devices change the same thing on a board that gets a new name: one second board, and no more with each Sync", async () => {
  const { desk, phone, carry } = await devices(), url = "/p-garden01/boards/b-plan0001";
  for (const [{ store }, x, title] of [[desk, 100, "Sketch"], [phone, 200, "Plan"]]) {
    const { nodes, revision } = await ask(store, "GET", url);
    await ask(store, "PATCH", url, { title, revision, nodes: nodes.map((node) => ({ ...node, x })) });
  }
  for (let turn = 0; turn < 6; turn++) { await carry(); await desk.store.tidy(); }
  const { boards, warnings } = await all(phone.store);
  assert.deepEqual([boards.length, warnings], [2, []], boards.map(({ title }) => title).join(", "));
});

test("the home device corrects a name in a note that Sync merged wrongly", async () => {
  const { desk } = await devices(), file = `${P}/tasks/GARD-1 Dig.md`;
  desk.memory.put(file, read(desk.memory, file).replace("saved_as: GARD-1 Dig", "saved_as: GARD-1 Dig6").replace("status: todo", "status: done"));
  desk.store.changed(`/${file}`);
  await all(desk.store);
  await desk.store.tidy();
  assert.match(read(desk.memory, file), /\nsaved_as: GARD-1 Dig\n/);
  await change(desk.store, "/p-garden01/tasks/t-one00001", { title: "Dig the beds" });
  assert.ok(read(desk.memory, `${P}/tasks/GARD-1 Dig the beds.md`).includes("status: done"));
});

test("a refused save keeps the last correct version of a note for the correction", async () => {
  const { desk } = await devices(), file = `${P}/tasks/GARD-1 Dig.md`;
  const answer = await desktop.dispatch(desk.store, { method: "PATCH", url: "/api/projects/p-garden01/tasks/t-one00001", body: JSON.stringify({ title: "Too late", revision: "old" }) });
  assert.equal(answer.status, 409);
  desk.memory.put(file, read(desk.memory, file).replace("due: null\n", "due: null\ndue: 2027-01-02\n"));
  desk.store.changed(`/${file}`);
  await desktop.dispatch(desk.store, { method: "GET", url: "/api/projects/p-garden01" });
  await desk.store.tidy();
  assert.deepEqual((await all(desk.store)).warnings, []);
});

// Sync is a part of Obsidian and waits for no lock of Pencils. So it can write a card between two steps of a save.
test("a version of a card that Sync brings at any step of a save stays, and the save starts again", async () => {
  const at = `${P}/tasks/GARD-1 Dig.md`, url = "/p-garden01/tasks/t-one00001", { desk, phone } = await devices(), whole = desk.memory.copy();
  await change(phone.store, url, { body: "First line.\n\nA line from the phone.\n\nLast line." });
  const theirs = read(phone.memory, at), open = (memory) => desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk" });
  const store = open(whole); await all(store);
  const before = whole.total(); await change(store, url, { tags: ["bed"] });
  const count = whole.total() - before;
  assert.ok(count > 20, String(count));
  for (let step = 1; step <= count; step++) {
    const memory = desk.memory.copy(), one = open(memory); let left = step;
    await all(one);
    for (const [name, run] of Object.entries(memory.adapter)) memory.adapter[name] = (...values) => { if (!--left) memory.put(at, theirs); return run(...values); };
    await change(one, url, { tags: ["bed"] }).catch((error) => assert.match(error.message, /409|changed/, `${step}: ${error.stack}`));
    assert.match(read(memory, at), /A line from the phone/, String(step));
    assert.deepEqual(await one.issues(), [], String(step));
    one.changed(`/${at}`);
    await change(one, url, { tags: ["bed"] });
    const { body, tags } = await ask(one, "GET", url);
    assert.deepEqual([/A line from the phone/.test(body), tags], [true, ["bed"]], String(step));
  }
});

test("a version of a card that Sync brings at any step of the repair after a stop stays", async () => {
  const at = `${P}/tasks/GARD-1 Dig.md`, url = "/p-garden01/tasks/t-one00001", { desk, phone } = await devices(), old = read(desk.memory, at);
  await change(phone.store, url, { body: "First line.\n\nA line from the phone.\n\nLast line." });
  const theirs = read(phone.memory, at), open = (memory) => desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk" });
  let stopped; // in the middle of the new text
  for (let stop = 1; !stopped; stop++) {
    const memory = desk.memory.copy({ stop }), one = open(memory);
    await change(one, url, { tags: ["bed"] }).catch(() => {});
    if (read(memory, at) !== old) stopped = memory;
  }
  const whole = stopped.copy(); await all(open(whole));
  assert.equal(read(whole, at), old);
  for (let step = 1; step <= whole.total(); step++) {
    const memory = stopped.copy(); let left = step;
    for (const [name, run] of Object.entries(memory.adapter)) memory.adapter[name] = (...values) => { if (!--left) memory.put(at, theirs); return run(...values); };
    await all(open(memory));
    assert.match(read(memory, at), /A line from the phone/, String(step));
  }
});

// Sync does `change` before one call to Obsidian: the call with the number `step`.
const between = (memory, step, change) => { let left = step; for (const [name, run] of Object.entries(memory.adapter)) memory.adapter[name] = (...values) => { if (!--left) change(memory); return run(...values); }; };
const atHome = (memory) => desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk" });
const DIG = `${P}/tasks/GARD-1 Dig.md`, ONE = "/p-garden01/tasks/t-one00001", LINE = "A line from the phone";
const fromPhone = async () => { const { desk, phone } = await devices(); await change(phone.store, ONE, { body: `First line.\n\n${LINE}.\n\nLast line.` }); return { base: desk.memory, theirs: read(phone.memory, DIG) }; };
const seen = (memory, text) => visible(memory).filter((path) => read(memory, path).includes(text));

test("an old file that Sync brings back while a new name is taken back stays", async () => {
  const { base, theirs } = await fromPhone();
  const work = async (store) => { await all(store); await store.mutate(async () => { const { revision } = await store.read(`/${DIG}`); await store.updateTask("p-garden01", "t-one00001", { title: "Dig the beds", revision }); await store.settleNames(); throw new Error("no"); }); };
  const whole = base.copy(); await assert.rejects(work(atHome(whole)), /no/);
  assert.ok(whole.total() > 60, String(whole.total()));
  for (let step = 1; step <= whole.total(); step++) {
    const memory = base.copy(); between(memory, step, () => memory.put(DIG, theirs));
    await work(atHome(memory)).catch(() => {});
    assert.ok(seen(memory, LINE).length, String(step));
  }
});

test("an old file that Sync brings back during the repair of a new name stays", async () => {
  const { base, theirs } = await fromPhone(), stops = [];
  for (let stop = 1, done = false; !done; stop++) {
    const memory = base.copy({ stop }), store = atHome(memory);
    done = await all(store).then(() => change(store, ONE, { title: "Dig the beds" })).then(() => true, () => false);
    if (!done && !memory.files.has(DIG)) stops.push(memory); // the file has its new name, and the save is not complete
  }
  assert.ok(stops.length);
  for (const stopped of stops) {
    const whole = stopped.copy(); await all(atHome(whole));
    for (let step = 1; step <= whole.total(); step++) {
      const memory = stopped.copy(); between(memory, step, () => memory.put(DIG, theirs));
      await all(atHome(memory));
      assert.ok(seen(memory, LINE).length, String(step));
    }
  }
});

test("a file that Sync puts in the way of a new name stays", async () => {
  const { base } = await fromPhone(), to = `${P}/tasks/GARD-1 Dig the beds.md`, theirs = note("t-new00001", "Dig the beds", 3, LINE);
  const whole = base.copy(); await change(atHome(whole), ONE, { title: "Dig the beds" });
  for (let step = 1; step <= whole.total(); step++) {
    const memory = base.copy(); let put = false; between(memory, step, () => { if (!memory.files.has(to)) { memory.put(to, theirs); put = true; } });
    await change(atHome(memory), ONE, { title: "Dig the beds" }).catch((error) => assert.match(error.message, /409|name of another file|changed/, `${step}: ${error.stack}`));
    if (put) assert.ok(seen(memory, LINE).length, String(step));
  }
});

test("the repair after a stop gives the whole note back, also if the stop was inside a letter", async () => {
  const base = garden({ [DIG]: note("t-one00001", "Dig", 1, "Caf\u00e9 \u20ac100 \u2013 na\u00efve.\n\nLast line.") }), old = read(base, DIG), memory = base.copy(), store = atHome(memory); await all(store);
  let full = null;
  for (const [name, run] of Object.entries(memory.adapter)) memory.adapter[name] = async (...values) => {
    if (full === null && name === "process" && values[0] === DIG) full = values[1](old);
    if (full !== null) throw new Error("The app stopped.");
    return run(...values);
  };
  await assert.rejects(change(store, ONE, { priority: "high" }));
  const bytes = new TextEncoder().encode(full), from = bytes.length - 40;
  for (let cut = from; cut < bytes.length; cut++) {
    const next = memory.copy(); next.put(DIG, bytes.slice(0, cut).buffer);
    const two = atHome(next); await all(two);
    assert.equal(read(next, DIG), old, String(cut));
    assert.deepEqual(await two.issues(), [], String(cut));
  }
});

test("a card whose note has a byte order mark can be saved", async () => {
  const memory = garden(), store = atHome(memory); memory.put(DIG, `\uFEFF${read(memory, DIG)}`);
  for (const priority of ["high", "low"]) assert.equal((await change(store, ONE, { priority })).priority, priority);
});

test("the correction of a damaged note comes again after Sync wrote the note in that moment", async () => {
  const memory = garden(), store = atHome(memory), { process } = memory.adapter; await all(store); await store.tidy(true);
  const bad = read(memory, DIG).replace("tags: []\n", "tags:\n  - bed\ntags:\n  - soil\n"); let met = 0;
  memory.put(DIG, bad); store.changed(`/${DIG}`); await all(store);
  memory.adapter.process = (path, run) => { if (path === DIG && !met++) memory.put(DIG, `${bad.trimEnd()}\n${LINE}.\n`); return process(path, run); };
  for (let n = 0; n < 2; n++) await store.tidy();
  assert.ok(met > 1, String(met));
  const { tasks: [one], warnings } = await all(store);
  assert.deepEqual([one.title, one.body.includes(LINE), warnings, store.before.size], ["Dig", true, [], 0]);
});

test("a card that Sync deletes at any step before a save wrote it leaves no conflict", async () => {
  const base = garden(), whole = base.copy(), store = atHome(whole); await all(store);
  const before = whole.total(); await change(store, ONE, { tags: ["bed"] });
  for (let step = 1; step <= whole.total() - before; step++) {
    const memory = base.copy(), one = atHome(memory); let written; await all(one); between(memory, step, () => { written = /- bed/.test(read(memory, DIG)); memory.files.delete(DIG); });
    await change(one, ONE, { tags: ["bed"] }).catch(() => {});
    if (!written) assert.deepEqual(await one.issues(), [], String(step));
  }
});

test("a board that the phone changed joins, also if its new name is in it but not yet on its file", async () => {
  const { desk, phone, carry } = await devices(), from = `${P}/boards/Plan.canvas`;
  await change(desk.store, "/p-garden01/boards/b-plan0001", { title: "Sketch" });
  phone.memory.put(from, read(desk.memory, `${P}/boards/Sketch.canvas`)); phone.store.changed(`/${from}`);
  await draw(phone.store, "n-phone");
  for (let n = 0; n < 2; n++) { await carry(); await desk.store.tidy(); }
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("/boards/")), [`${P}/boards/Sketch.canvas`]);
  const { nodes, title } = await ask(desk.store, "GET", "/p-garden01/boards/b-plan0001");
  assert.deepEqual([title, nodes.map(({ id }) => id)], ["Sketch", ["n-card", "n-phone"]]);
});

for (const how of ["draws on the copy", "gives a card on it another name"]) test(`a board that a person copied under its earlier name stays a board of its own after a person ${how}`, async () => {
  const { desk } = await devices(); desk.store.patience = 60_000; // as in Obsidian: the copy keeps the ID of the board for some minutes
  const at = (name) => `${P}/boards/${name}.canvas`, ids = async () => (await all(desk.store)).boards.map(({ id }) => id).sort();
  await change(desk.store, "/p-garden01/boards/b-plan0001", { title: "Alpha" });
  desk.memory.put(at("Plan"), read(desk.memory, at("Alpha"))); desk.store.changed(`/${at("Plan")}`);
  const both = await ids(), copy = both.find((id) => id !== "b-plan0001"); assert.equal(both.length, 2);
  const { now } = Date; let later = 0; Date.now = () => now() + later++; // each file gets a later time than the one before it
  try {
    if (how.startsWith("draws")) { const board = await ask(desk.store, "GET", `/p-garden01/boards/${copy}`); await ask(desk.store, "PATCH", `/p-garden01/boards/${copy}`, { nodes: [...board.nodes, { id: "n-copy", type: "sticky", text: "Mine", x: 0, y: 0, w: 50, h: 50 }], revision: board.revision }); }
    else await change(desk.store, ONE, { title: "Dig the beds" });
  } finally { Date.now = now; }
  for (const { stat } of desk.memory.files.values()) stat.mtime = Date.now() - 120_000; // no device writes them now
  for (let n = 0; n < 2; n++) await desk.store.tidy();
  assert.deepEqual(visible(desk.memory).filter((path) => path.includes("/boards/")), [at("Alpha"), at("Plan")]);
  assert.equal(read(desk.memory, at("Alpha")).includes("n-copy"), false);
});

test("a version that Sync brings while a save is taken back stays, also in a note with the sign for a broken letter", async () => {
  const base = garden({ [DIG]: note("t-one00001", "Dig", 1, "Caf\uFFFD\n\nLast line.") }), theirs = `${read(base, DIG).trimEnd()}\n${LINE}.\n`;
  const work = async (store) => { await all(store); await store.mutate(async () => { const { revision } = await store.read(`/${DIG}`); await store.updateTask("p-garden01", "t-one00001", { priority: "high", revision }); throw new Error("no"); }); };
  const whole = base.copy(); await assert.rejects(work(atHome(whole)), /no/);
  for (let step = 1; step <= whole.total(); step++) {
    const memory = base.copy(); between(memory, step, () => memory.put(DIG, theirs));
    await work(atHome(memory)).catch(() => {});
    assert.ok(seen(memory, LINE).length, String(step));
  }
});
