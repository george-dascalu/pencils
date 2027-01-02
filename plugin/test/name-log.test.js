// Each device writes down the names that a record gave up, and the home device the earlier versions of a note. So two
// records never get one name, and an old file that Sync brings back joins with the right version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD, P, garden, note, project, read, visible, world } from "./world.js";

const SCHEMA = { statuses: ["todo", "in-progress", "done"], types: ["epic", "task"], types_version: 1, done: ["done"], fields: [] };
const quiet = (t) => { const { error } = console, said = []; console.error = (one) => said.push(one); t.after(() => { console.error = error; }); return said; };

test("a new card, document, board or project does not get the name of a deleted one, and the work of another device on the deleted one stays apart", async () => {
  const { devices: [desk, phone], settle } = await world();
  await desk.remove(CARD);
  const card = await desk.ask("POST", "/p-garden01/tasks", { title: "Dig", body: "The new card." });
  await desk.remove("/p-garden01/boards/b-plan0001");
  const board = await desk.ask("POST", "/p-garden01/boards", { title: "Plan" });
  await desk.draw("n-new", board.id);
  await phone.change(CARD, { status: "done", body: "First line.\n\nFrom the phone.\n\nLast line." });
  await phone.draw("n-phone");
  const { tasks, boards } = await settle(), text = (id) => tasks.find((one) => one.id === id);
  assert.deepEqual([text(card.id).body.trim(), text(card.id).status], ["The new card.", "todo"]);
  assert.match(text("t-one00001").body, /From the phone/);
  assert.deepEqual(boards.find(({ id }) => id === board.id).nodes.map(({ id }) => id), ["n-new"]);
  assert.ok(boards.find(({ id }) => id === "b-plan0001").nodes.some(({ id }) => id === "n-phone"));
});

test("a name stays with its record after a restart, after a new name from a person, and on a device that becomes the home device", async () => {
  const { devices: [desk, phone], settle } = await world();
  // Two cards never have one ID, so the names of documents show that a new file gets no name that another record had.
  for (const title of ["Dig", "Plant"]) await desk.ask("POST", "/p-garden01/documents", { title });
  const { documents } = await desk.ask("GET", "/p-garden01");
  await desk.remove(`/p-garden01/documents/${documents.find(({ title }) => title === "Dig").id}`);
  await desk.index.save();
  await desk.open();
  await desk.ask("POST", "/p-garden01/documents", { title: "Dig" });
  await desk.put({ [`${P}/documents/Plant.md`]: undefined, [`${P}/documents/My plants.md`]: read(desk.memory, `${P}/documents/Plant.md`) });
  await desk.put({ [`${P}/tasks/GARD-2 Plant.md`]: undefined, [`${P}/tasks/My plants.md`]: read(desk.memory, `${P}/tasks/GARD-2 Plant.md`) });
  await desk.store.tidy();
  await desk.ask("POST", "/p-garden01/documents", { title: "Plant" });
  await desk.ask("POST", "/p-garden01/tasks", { title: "Plant" });
  assert.deepEqual(desk.names("documents"), ["Brief.md", "Dig 2.md", "My plants.md", "Plant 2.md"]);
  assert.deepEqual(desk.names(), ["GARD-1 Dig.md", "GARD-3 Plant.md", "My plants.md"]);
  await desk.change("/p-garden01/documents/d-brief0001", { title: "The brief" });
  await settle();
  [desk.store.home, phone.store.home] = [false, true];
  await phone.ask("POST", "/p-garden01/documents", { title: "Brief" });
  assert.deepEqual(phone.names("documents"), ["Brief 2.md", "Dig 2.md", "My plants.md", "Plant 2.md", "The brief.md"]);
});

test("a second reader waits while the first one reads the names at the start", async () => {
  const { devices: [desk] } = await world(), { store } = desk, { fileNames } = store;
  let open;
  const gate = new Promise((done) => { open = done; });
  store.fileNames = async function (...values) { await gate; return fileNames.apply(this, values); };
  store.stale = store.doubt = true; // as at a start
  for (const kept of [store.files, store.summaries, store.cache, store.childrenCache]) kept.clear();
  const first = store.list(), second = store.list().then(() => store.children("p-garden01", "boards", { summaries: true }));
  setTimeout(open, 20);
  await first;
  assert.deepEqual((await second).items.map(({ id }) => id), ["b-plan0001"]);
});

test("another card under the name of a card that is gone keeps its own ID", async (t) => {
  const said = quiet(t), { devices: [desk] } = await world(), plant = read(desk.memory, `${P}/tasks/GARD-2 Plant.md`);
  await desk.ask("GET", "/p-garden01");
  for (const restart of [false, true]) {
    await desk.index.save();
    if (restart) { desk.memory.put(`${P}/tasks/GARD-1 Dig.md`, plant); desk.memory.files.delete(`${P}/tasks/GARD-2 Plant.md`); await desk.open(); }
    else await desk.put({ [`${P}/tasks/GARD-2 Plant.md`]: undefined, [`${P}/tasks/GARD-1 Dig.md`]: plant });
    await desk.store.tidy();
    const { tasks, warnings } = await desk.ask("GET", "/p-garden01");
    assert.deepEqual([tasks.map(({ id, title, number }) => [id, title, number]), warnings, said], [[["t-two00001", "Plant", 2]], [], []], `restart: ${restart}`);
    await desk.put({ [`${P}/tasks/GARD-1 Dig.md`]: note("t-one00001", "Dig", 1), [`${P}/tasks/GARD-2 Plant.md`]: plant });
    await desk.store.tidy();
    await desk.ask("GET", "/p-garden01");
  }
});

test("a project folder that gets the name of another one keeps its own ID", async (t) => {
  quiet(t);
  const other = (text) => text.replaceAll("p-garden01", "p-other001").replace("t-one00001", "t-six00001").replace("GARD", "OTHER");
  const { devices: [desk] } = await world(garden({ "Pencils/Projects/Garden 2/project.md": other(project()).replace("title: Garden", "title: Garden").replace("saved_as: Garden", "saved_as: Garden 2"), "Pencils/Projects/Garden 2/tasks/GARD-1 Dig.md": other(note("t-one00001", "Dig", 1)) }));
  await desk.ask("GET", "/p-garden01"); await desk.ask("GET", "/p-other001");
  await desk.index.save();
  const files = visible(desk.memory), texts = Object.fromEntries(files.map((path) => [path, read(desk.memory, path)]));
  for (const path of files.filter((path) => path.startsWith(`${P}/`))) desk.memory.files.delete(path);
  for (const path of files.filter((path) => path.startsWith(`${P} 2/`))) { desk.memory.files.delete(path); desk.memory.put(path.replace(`${P} 2/`, `${P}/`), texts[path]); }
  await desk.open();
  const { tasks, warnings } = await desk.ask("GET", "/p-other001");
  assert.deepEqual([tasks.map(({ id }) => id), warnings], [["t-six00001"], []]);
});

test("a phone that was away for a long time changes only what it changed: the newer values of the home device stay", async () => {
  const { devices: [desk, phone], settle } = await world();
  await desk.change(CARD, { status: "in-progress", due: "2027-02-01" });
  await desk.change(CARD, { priority: "high" });
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.change("/p-garden01", { color: "#111111" });
  await desk.change("/p-garden01", { title: "Beds" });
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line.", tags: ["bed"] });
  await phone.change("/p-garden01", { default_view: "list" });
  const { tasks: [one], project } = await settle();
  assert.deepEqual([one.title, one.status, one.due, one.priority, one.tags], ["Dig the beds", "in-progress", "2027-02-01", "high", ["bed"]]);
  assert.match(one.body, /From the phone/);
  assert.deepEqual([project.title, project.color, project.default_view], ["Beds", "#111111", "list"]);
  assert.equal(desk.said.length, 0);
});

test("a workflow that the home device changed before the new name of the project stays", async () => {
  const { devices: [desk, phone], settle } = await world(garden({ [`${P}/project.md`]: project(`schema: ${JSON.stringify(SCHEMA)}\n`) }));
  await desk.change("/p-garden01", { schema: { ...SCHEMA, statuses: ["todo", "blocked", "done"] } });
  await desk.change(CARD, { status: "blocked" });
  await desk.change("/p-garden01", { title: "Beds" });
  await phone.change("/p-garden01", { color: "#123456" });
  const { tasks, project: now } = await settle();
  assert.deepEqual([tasks.find(({ id }) => id === "t-one00001").status, now.color, now.schema.statuses.includes("blocked")], ["blocked", "#123456", true]);
});

test("nobody knows if a phone set a value back or changed nothing: the value of the home device stays, and a message says so", async () => {
  for (const seen of [false, true]) {
    const { devices: [desk, phone], settle } = await world();
    if (!seen) await phone.sync();
    await desk.change(CARD, { status: "in-progress" });
    if (seen) await settle(1);
    await phone.change(CARD, { status: seen ? "todo" : "done" });
    if (!seen) await phone.change(CARD, { status: "todo" });
    await desk.change(CARD, { title: "Dig the beds" });
    const { tasks: [one] } = await settle();
    assert.deepEqual([one.title, one.status, desk.said], ["Dig the beds", "in-progress", [{ title: "Dig the beds", copy: null }]]);
  }
});

test("a small change of the text on a phone makes no second card, and a removed line stays away", async () => {
  const { devices: [desk, phone], settle } = await world();
  await phone.change(CARD, { body: "First line, longer." });
  await desk.change(CARD, { title: "Dig the beds" });
  const { tasks } = await settle();
  assert.deepEqual([tasks.length, tasks.find(({ id }) => id === "t-one00001").body.trim(), desk.said], [2, "First line, longer.", []]);
});

test("when both devices change one property, a message says where the other value is", async () => {
  const { devices: [desk, phone], settle } = await world();
  await phone.change(CARD, { title: "Dig from the phone" });
  await desk.change(CARD, { title: "Dig the beds" });
  const { tasks } = await settle();
  assert.deepEqual(tasks.map(({ title }) => title).sort(), ["Dig the beds", "Plant"]);
  assert.deepEqual(desk.said, [{ title: "Dig the beds", copy: null }]);
  assert.ok([...desk.memory.files].some(([path]) => path.includes("/.pencils/old/") && read(desk.memory, path).includes("Dig from the phone")));
});

test("a file that cannot join goes into the hidden folder, and the others join", async () => {
  const rules = `schema: ${JSON.stringify({ ...SCHEMA, hierarchy: { mode: "enforced", roots: ["epic"], children: { epic: ["task"], task: [] } } })}\n`;
  const { devices: [desk, phone], settle } = await world(garden({ [`${P}/project.md`]: project(rules), [`${P}/tasks/GARD-2 Plant.md`]: note("t-two00001", "Plant", 2).replace("type: task", "type: epic"), [`${P}/tasks/GARD-1 Dig.md`]: note("t-one00001", "Dig", 1).replace("parent: null", "parent: t-two00001") }));
  await desk.change(CARD, { title: "Dig the beds", body: "Text of the desk." });
  await phone.change(CARD, { body: "Text of the phone." });
  await desk.change("/p-garden01/tasks/t-two00001", { title: "Sow" });
  await phone.change("/p-garden01/tasks/t-two00001", { priority: "high" });
  await desk.change("/p-garden01", { title: "Beds" });
  await phone.memory.put(`${P}/boards/Plan.canvas`, "{ \"nodes\": [");
  const { tasks } = await settle();
  assert.deepEqual(tasks.map(({ body }) => body.trim()).filter((body) => body.startsWith("Text")).sort(), ["Text of the desk.", "Text of the phone."]);
  assert.equal(tasks.find(({ id }) => id === "t-two00001").priority, "high");
  assert.deepEqual([desk.names("boards"), desk.names("boards").length, await desk.store.tidy()], [["Plan.canvas"], 1, false]);
  assert.ok([...desk.memory.files.keys()].some((path) => path.includes("/.pencils/old/") && path.endsWith("-b-plan0001.canvas") || path.endsWith("-Plan.canvas")));
});

test("a new name of a card or a project on a board makes no second board, whichever version Sync keeps", async () => {
  for (const last of [false, true]) for (const what of ["card", "project"]) {
    const { devices: [desk, phone], settle } = await world();
    await desk.draw("n-start"); await settle(1);
    await phone.draw("n-one"); await phone.sync(); await desk.sync();
    await (what === "card" ? desk.change(CARD, { title: "Dig the beds" }) : desk.change("/p-garden01", { title: "Beds" }));
    await phone.draw("n-two");
    await desk.sync(); await phone.sync({ last });
    const { boards } = await settle();
    assert.deepEqual([boards.length, boards[0].nodes.map(({ id }) => id).sort(), desk.said, phone.said], [1, ["n-card", "n-one", "n-start", "n-two"], [], []], `${what}, ${last}`);
  }
});

test("a folder that a person gives an earlier name of another project stays a project of its own, also before its project.md comes", async () => {
  const { devices: [desk] } = await world();
  await desk.change("/p-garden01", { title: "Beds" });
  const work = (text) => text.replaceAll("p-garden01", "p-work0001").replace("t-one00001", "t-six00001");
  await desk.put({ [`${P}/tasks/Report.md`]: work(note("t-one00001", "Report", 1)), [`${P}/attachments/a-1.txt`]: "A picture" });
  await desk.store.tidy();
  assert.deepEqual(visible(desk.memory).filter((path) => path.startsWith(P)), [`${P}/attachments/a-1.txt`, `${P}/tasks/Report.md`]);
  await desk.put({ [`${P}/project.md`]: work(project()).replace("title: Garden", "title: Work").replace("GARD", "WORK") });
  await desk.store.tidy();
  assert.deepEqual((await desk.ask("GET", "/p-work0001")).tasks.map(({ title }) => title), ["Report"]);
});

test("a device that saved a note and then is the home device corrects that note after Sync merged two versions of it", async () => {
  const { devices: [desk, phone], settle } = await world(), url = "/p-garden01/documents/d-brief0001";
  await phone.change(url, { body: "From the phone.\n\nFirst line.\n\nLast line.\n" });
  [desk.store.home, phone.store.home] = [false, true];
  await desk.change(url, { body: "First line.\n\nLast line.\n\nFrom the desk.\n" });
  const { documents: [brief] } = await settle();
  for (const line of ["From the phone.", "First line.", "Last line.", "From the desk."]) assert.ok(brief.body.includes(line), brief.body);
});

test("a board with a card of another project gets its new path, because one person can read both projects", async () => {
  const { devices: [desk] } = await world(), beds = await desk.ask("POST", "", { title: "Beds" }), path = "Pencils/Projects/Beds/boards/Sketch.canvas", own = "Projects/Work/Spec.md";
  const files = () => JSON.parse(read(desk.memory, path)).nodes.map(({ file }) => file), sketch = await desk.ask("POST", `/${beds.id}/boards`, { title: "Sketch" }), text = JSON.parse(read(desk.memory, path));
  await desk.put({ [path]: JSON.stringify({ ...text, nodes: [`${P}/tasks/GARD-1 Dig.md`, own].map((file, n) => ({ id: `n${n}`, type: "file", file, x: 0, y: n * 90, width: 50, height: 50 })) }, null, "\t") });
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.change("/p-garden01", { title: "Yard" });
  assert.deepEqual(files(), ["Pencils/Projects/Yard/tasks/GARD-1 Dig the beds.md", own]);
  // An open page of this board learns the new path, or its next save would be a conflict.
  const { version } = await desk.ask("GET", `/${beds.id}`);
  await desk.change(CARD, { title: "Dig" });
  assert.deepEqual((await desk.ask("GET", `/${beds.id}/delta?since=${version}`)).records.map(({ value }) => value.revision), [(await desk.ask("GET", `/${beds.id}/boards/${sketch.id}`)).revision]);
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.ask("PATCH", `/${beds.id}/boards/${sketch.id}`, { title: "Plan", revision: (await desk.ask("GET", `/${beds.id}/boards/${sketch.id}`)).revision });
  assert.deepEqual(JSON.parse(read(desk.memory, path.replace("Sketch", "Plan"))).nodes.map(({ file }) => file), ["Pencils/Projects/Yard/tasks/GARD-1 Dig the beds.md", own]);
});

test("a copy of a board that a person made keeps its name, and the first board keeps its ID on each device", async () => {
  const { devices: [desk, phone], settle } = await world(), boards = `${P}/boards`, text = read(desk.memory, `${boards}/Plan.canvas`);
  await desk.draw("n-first");
  const now = read(desk.memory, `${boards}/Plan.canvas`);
  assert.notEqual(now, text);
  await desk.put({ [`${boards}/Plan.canvas`]: undefined, [`${boards}/Roadmap.canvas`]: now });
  await desk.ask("GET", "/p-garden01");
  await desk.put({ [`${boards}/Archive.canvas`]: now });
  await settle();
  await phone.draw("n-phone");
  await settle();
  for (const { memory, names, at } of [desk, phone]) {
    assert.deepEqual(names("boards"), ["Archive.canvas", "Roadmap.canvas"], `device ${at}`);
    assert.deepEqual(["Archive", "Roadmap"].map((name) => read(memory, `${boards}/${name}.canvas`).includes("n-phone")), [false, true], `device ${at}`);
  }
});

test("a stop takes back a new name of a project while its earlier folder is there again: both folders still join", async () => {
  const { devices: [desk, phone], settle } = await world(), log = "Pencils/.pencils/renames.jsonl";
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line.\n" });
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.sync();
  await phone.sync({ last: true });
  for (const path of ["project.md", "tasks/GARD-1 Dig.md"]) desk.memory.put(`${P}/${path}`, read(phone.memory, `${P}/${path}`) ?? project());
  desk.memory.put(log, `${read(desk.memory, log)}\n${JSON.stringify({ soon: { "Projects/p-garden01": ["Beds", "Yard"] }, at: Date.now() })}\n`); // and the journal took the save back
  await desk.open();
  const { tasks, project: { title } } = await settle();
  assert.deepEqual([title, tasks.find(({ id }) => id === "t-one00001").body.includes("From the phone.")], ["Beds", true]);
  assert.deepEqual(visible(desk.memory).filter((path) => path.startsWith(`${P}/`)), []);
});

test("Sync brings the new name of a board before it takes the old file away: the board keeps its ID", async () => {
  const { devices: [desk] } = await world(), boards = `${P}/boards`;
  await desk.draw("n-first");
  const text = read(desk.memory, `${boards}/Plan.canvas`);
  desk.store.patience = 60_000;
  await desk.put({ [`${boards}/Roadmap.canvas`]: text });
  assert.equal(await desk.store.tidy(), true, "it looks again later");
  assert.equal((await desk.ask("GET", "/p-garden01")).boards.length, 2);
  await desk.index.save();
  await desk.open(true, 60_000); // the index file has a summary of each
  assert.equal((await desk.ask("GET", "/p-garden01")).boards.length, 2);
  await desk.put({ [`${boards}/Plan.canvas`]: undefined });
  await desk.store.tidy();
  assert.equal((await desk.ask("GET", "/p-garden01/boards/b-plan0001")).on_disk, "Projects/Garden/boards/Roadmap.canvas");
  assert.deepEqual((await desk.store.children("p-garden01", "boards", { summaries: true })).items.map(({ id, on_disk }) => [id, on_disk]), [["b-plan0001", "Projects/Garden/boards/Roadmap.canvas"]]);
});

test("an earlier file of a board comes back while the board has a name from a person: one board, with both changes", async () => {
  const { devices: [desk, phone], settle } = await world(), boards = `${P}/boards`;
  await desk.draw("n-first");
  await settle();
  await phone.draw("n-phone");
  const text = read(desk.memory, `${boards}/Plan.canvas`);
  await desk.put({ [`${boards}/Plan.canvas`]: undefined, [`${boards}/Roadmap.canvas`]: text });
  await desk.ask("GET", "/p-garden01");
  await desk.draw("n-desk");
  await settle();
  assert.deepEqual([desk.names("boards"), phone.names("boards")], [["Roadmap.canvas"], ["Roadmap.canvas"]]);
  const { nodes } = await desk.ask("GET", "/p-garden01/boards/b-plan0001");
  for (const id of ["n-first", "n-phone", "n-desk"]) assert.ok(nodes.some((one) => one.id === id), id);
});

test("a name from another home device is newer than the log of this one", async () => {
  const { devices: [desk, phone, pad], settle } = await world(garden(), 3), home = (at) => { for (const one of [desk, phone, pad]) one.store.home = one.at === at; };
  await desk.change(CARD, { title: "Dig the beds" });
  await settle(2);
  home(1);
  await phone.change(CARD, { title: "Dig" });
  for (const one of [phone, desk]) { await one.sync(); await one.store.tidy(); }
  home(0);
  await pad.change(CARD, { status: "done", tags: ["bed"] });
  const { tasks: [one] } = await settle();
  assert.deepEqual([one.title, one.tags, desk.names()], ["Dig", ["bed"], ["GARD-1 Dig.md", "GARD-2 Plant.md"]]);
  assert.deepEqual([one.status, desk.said], ["todo", [{ title: "Dig", copy: null }]]); // this device did not see each version, so it does not guess
});

test("the log of the names is whole after a stop while it drops old lines", async () => {
  const { devices: [desk] } = await world(), log = "Pencils/.pencils/renames.jsonl";
  await desk.change(CARD, { title: "Dig the beds" });
  desk.memory.put(log, `\n${JSON.stringify({ at: 0, names: {} })}${read(desk.memory, log)}`);
  for (let stop = 1; stop < 6; stop++) {
    const memory = desk.memory.copy({ stop }), kind = desk.kind, open = (memory) => kind.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true });
    await open(memory).tidy().catch(() => {});
    await new Promise((done) => setTimeout(done, 3));
    const after = memory.copy(), store = open(after);
    assert.equal(await store.taken("Projects/p-garden01/tasks/t-new00001.md", "GARD-1 Dig"), true, `stop ${stop}`);
  }
});

const B = `${P}/boards`, objects = (text) => JSON.parse(text).nodes.map(({ id }) => id).sort();
const without = (text, id) => { const canvas = JSON.parse(text); canvas.nodes = canvas.nodes.filter((node) => node.id !== id); return JSON.stringify(canvas, null, "\t"); }; // as Obsidian's Canvas

test("a file that nobody can correct stays away, and the healthy one joins in the same turn", async (t) => {
  quiet(t);
  const { devices: [desk, phone] } = await world();
  for (const id of ["one", "two"]) await phone.change(`/p-garden01/tasks/t-${id}00001`, { body: `From the phone ${id}.` });
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.change("/p-garden01/tasks/t-two00001", { title: "Sow" });
  await desk.sync(); await phone.sync(); await desk.sync();
  const file = `${P}/tasks/GARD-2 Sow.md`;
  await desk.put({ [file]: read(desk.memory, file).replace("due: null\n", "due: null\nmine: 1\nmine: 2\n") });
  await desk.store.tidy();
  assert.deepEqual(desk.names().filter((name) => /^(Dig|Plant)\.md$/.test(name)), []);
  assert.match(read(desk.memory, `${P}/tasks/GARD-1 Dig the beds.md`), /From the phone one\./);
  assert.equal(await desk.store.tidy(), false, "nothing is left to do");
});

test("a copy of a board or a card with an earlier name of it is a file of the person", async () => {
  const { devices: [desk] } = await world();
  await desk.draw("n-first");
  await desk.change("/p-garden01/boards/b-plan0001", { title: "Route" });
  await desk.change(CARD, { title: "Dig the beds" });
  const text = read(desk.memory, `${B}/Route.canvas`), card = read(desk.memory, `${P}/tasks/GARD-1 Dig the beds.md`);
  await desk.put({ [`${B}/Plan.canvas`]: without(text, "n-first"), [`${P}/tasks/GARD-1 Dig.md`]: card });
  await desk.store.tidy();
  assert.ok(objects(read(desk.memory, `${B}/Route.canvas`)).includes("n-first"));
  assert.deepEqual(desk.names("boards"), ["Plan.canvas", "Route.canvas"]);
  const { boards, warnings } = await desk.ask("GET", "/p-garden01");
  assert.equal(new Set(boards.map(({ id }) => id)).size, 2);
  assert.match(warnings.join("\n"), /"GARD-1 Dig" and "GARD-1 Dig the beds" are the same card/);
});

test("nobody knows if an earlier file of a board is a copy: the version that goes stays in the hidden folder, and a message says so", async () => {
  const { devices: [desk] } = await world();
  await desk.draw("n-first");
  const text = read(desk.memory, `${B}/Plan.canvas`);
  await desk.put({ [`${B}/Plan.canvas`]: undefined, [`${B}/Roadmap.canvas`]: text });
  await desk.ask("GET", "/p-garden01");
  await desk.put({ [`${B}/Plan.canvas`]: without(text, "n-first") });
  await desk.store.tidy();
  assert.deepEqual(desk.names("boards"), ["Roadmap.canvas"]);
  assert.ok([...desk.memory.files.keys()].some((path) => path.includes("/.pencils/old/") && read(desk.memory, path).includes("n-first")));
  assert.deepEqual(desk.said, [{ title: "Plan", copy: null }]);
});

test("a list of the boards before the store knows of a new file does not change the ID of the board", async () => {
  const { devices: [desk] } = await world(), text = read(desk.memory, `${B}/Plan.canvas`);
  desk.memory.put(`${B}/Roadmap.canvas`, text);
  await desk.store.migrateBoards("p-garden01");
  desk.store.changed(`/${B}/Roadmap.canvas`);
  await desk.ask("GET", "");
  await desk.put({ [`${B}/Plan.canvas`]: undefined });
  assert.equal((await desk.ask("GET", "/p-garden01/boards/b-plan0001")).on_disk, "Projects/Garden/boards/Roadmap.canvas");
});

test("a person draws on a board and on its fresh copy: after a start and a turn of the home device, both boards have their own content", async () => {
  const { devices } = await world();
  for (const device of devices) {
    device.store.patience = 60_000;
    await device.put({ [`${B}/Plan.canvas`]: undefined, [`${B}/Roadmap.canvas`]: read(device.memory, `${B}/Plan.canvas`) });
    await device.ask("GET", "/p-garden01");
    await device.put({ [`${B}/Roadmap 1.canvas`]: read(device.memory, `${B}/Roadmap.canvas`) });
    await device.draw("n-first");
    await device.draw("n-copy", (await device.ask("GET", "/p-garden01")).boards.find(({ on_disk: file }) => file.endsWith("Roadmap 1.canvas")).id);
    await device.index.save();
    await device.open(device.at === 0);
    assert.deepEqual(device.names("boards"), ["Roadmap 1.canvas", "Roadmap.canvas"]);
    assert.deepEqual(["Roadmap", "Roadmap 1"].map((name) => objects(read(device.memory, `${B}/${name}.canvas`)).filter((id) => id !== "n-card")), [["n-first"], ["n-copy"]], `device ${device.at}`);
    assert.equal((await device.ask("GET", "/p-garden01/boards/b-plan0001")).on_disk, "Projects/Garden/boards/Roadmap.canvas");
  }
});

test("two devices draw on the new name of a board before Sync takes the earlier name away: both drawings stay", async () => {
  const { devices: [desk, phone], settle } = await world(), file = `${B}/Roadmap.canvas`, text = read(desk.memory, `${B}/Plan.canvas`);
  phone.store.patience = 60_000;
  await desk.put({ [`${B}/Plan.canvas`]: undefined, [file]: text });
  await phone.put({ [file]: text });
  await phone.draw("n-phone", (await phone.ask("GET", "/p-garden01")).boards.find(({ on_disk: one }) => one.endsWith("Roadmap.canvas")).id);
  await desk.draw("n-desk");
  await desk.sync();
  await phone.sync({ last: true });
  const { boards } = await settle();
  assert.deepEqual(boards.map(({ id, on_disk: one }) => [id, one]), [["b-plan0001", "Projects/Garden/boards/Roadmap.canvas"]]);
  assert.deepEqual(objects(read(desk.memory, file)).sort(), ["n-card", "n-desk", "n-phone"]);
});

test("a copy of a board and a copy of its project: the home device goes on with its work", async (t) => {
  const said = quiet(t), { devices: [desk] } = await world(), text = read(desk.memory, `${B}/Plan.canvas`);
  await desk.put({ [`${B}/Archive.canvas`]: text });
  await desk.ask("GET", "/p-garden01");
  await desk.put(Object.fromEntries(visible(desk.memory).filter((path) => path.startsWith(P)).map((path) => [path.replace(P, `${P} copy`), read(desk.memory, path)])));
  await desk.store.tidy();
  assert.deepEqual(said, []);
});

test("a merge damages the note of a project while one of its old files comes back: both texts stay visible", async () => {
  const { devices: [desk, phone] } = await world(), brief = "/p-garden01/documents/d-brief0001";
  await phone.change(brief, { body: "First line.\n\nFrom the phone.\n\nLast line.\n" });
  await phone.change("/p-garden01", { color: "#123456" });
  await desk.change(brief, { body: "First line.\n\nFrom the desk.\n\nLast line.\n" });
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.sync(); await phone.sync(); await desk.sync();
  const file = "Pencils/Projects/Beds/project.md";
  await desk.put({ [file]: read(desk.memory, file).replace(/\n(updated: .*)\n/, "\n$1\nupdated: 2026-12-02T10:00:00.000Z\n") });
  await desk.store.tidy();
  const { documents, warnings } = await desk.ask("GET", "/p-garden01"), all = documents.map(({ body }) => body).join();
  assert.deepEqual([all.includes("From the desk."), all.includes("From the phone."), warnings], [true, true, []]);
});

test("a save that gave a name and did not complete is forgotten at each later start, not only at the first one", async () => {
  const { devices: [desk, phone], settle } = await world(), log = "Pencils/.pencils/renames.jsonl";
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line.\n" });
  await desk.change(CARD, { title: "Dig", body: "First line.\n\nFrom the desk.\n\nLast line.\n" });
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.index.save();
  desk.memory.put(log, `${read(desk.memory, log)}\n${JSON.stringify({ soon: { [`Projects${CARD}.md`]: ["Dig the beds", "Dig"] }, at: Date.now() })}\n`); // the journal took the save back
  await desk.open();
  desk.memory.put(`${P}/tasks/GARD-1 Dig.md`, read(phone.memory, `${P}/tasks/GARD-1 Dig.md`)); // Sync brings the old file while the app is closed
  await desk.open();
  const { tasks } = await settle(), text = tasks.map(({ body }) => body).join();
  assert.deepEqual([text.includes("From the desk."), text.includes("From the phone.")], [true, true]);
  assert.ok(desk.names().includes("GARD-1 Dig the beds.md"));
});

test("Sync merges two times of a card into one that is no date: the texts of both devices still stay", async () => {
  const file = `${P}/tasks/GARD-1 Dig.md`, { devices: [desk, phone], settle } = await world(garden({ [file]: read(garden(), file).replace(/^updated: .*$/m, "updated: 20277-001-01T199:5757:5454.9833Z") }));
  await desk.change(CARD, { title: "Water", body: "First line.\n\nFrom the desk.\n\nLast line.\n" });
  await desk.change("/p-garden01", { title: "Beds" });
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line.\n" });
  const { tasks } = await settle(), all = tasks.map(({ body }) => body).join();
  assert.deepEqual(["From the desk.", "From the phone."].filter((line) => !all.includes(line)), []);
});

test("a time that is no date does not prove that the home device knows each version: both texts stay", async () => {
  const file = `${P}/tasks/GARD-1 Dig.md`, old = read(garden(), file), text = old.replace(/^updated: .*$/m, "updated: 20277-001-01T199:5757:5454.9833Z").replace("First line.\n", "First line.\n\nFrom the desk.\n");
  const { devices: [desk, phone], settle } = await world(garden({ [file]: text }));
  await phone.put({ [file]: old.replace("priority: medium", "priority: high").replace(/^updated: .*$/m, `updated: ${new Date().toISOString()}`) }); // it was away before the log starts
  await desk.change(CARD, { title: "Water" });
  const { tasks } = await settle();
  assert.ok(tasks.some(({ body }) => body.includes("From the desk.")));
});

test("two devices add an entry to a tracker while it gets a new name: both entries stay, each in a tracker with the same fields", async () => {
  const { devices: [desk, phone], settle } = await world(), made = await desk.ask("POST", "/p-garden01/tasks", { title: "Weight", type: "tracker", log: ["Weight: kg"], show: "line", per: "week", body: "- 2026-12-31 07:10 80.9 kg\n" }), url = `/p-garden01/tasks/${made.id}`;
  await desk.sync();
  await phone.sync();
  await phone.change(url, { body: "- 2027-01-01 07:12 80.6 kg\n- 2026-12-31 07:10 80.9 kg\n" });
  await desk.change(url, { title: "Scale", body: "- 2027-01-01 21:30 81.2 kg\n- 2026-12-31 07:10 80.9 kg\n" });
  const trackers = (await settle()).tasks.filter(({ type }) => type === "tracker"), text = trackers.map(({ body }) => body).join();
  assert.deepEqual([text.includes("80.6 kg"), text.includes("81.2 kg")], [true, true]);
  assert.deepEqual(trackers.map(({ log, show, per }) => [log, show, per]), trackers.map(() => [["Weight: kg"], "line", "week"]));
});

test("the phone changes a field of a tracker while it gets a new name: the field is not there two times", async () => {
  const { devices: [desk, phone], settle } = await world(), made = await desk.ask("POST", "/p-garden01/tasks", { title: "Workout", type: "tracker", log: ["Kind: Run | Swim", "Time: min"], show: "total", per: "week" }), url = `/p-garden01/tasks/${made.id}`;
  await desk.sync();
  await phone.sync();
  await phone.change(url, { log: ["Kind: Run | Swim | Walk", "Time: min"] });
  await desk.change(url, { title: "Training" });
  assert.deepEqual((await settle()).tasks.filter(({ type }) => type === "tracker").map(({ title, log }) => [title, log]), [["Training", ["Kind: Run | Swim | Walk", "Time: min"]]]);
});

test("a look at the names while this device writes a file in place, as Obsidian does, does not lose its ID", async () => {
  const ORG = "Pencils/Organisations/Ours.md", BOARD = `${P}/boards/Plan.canvas`, COPY = `${P}/boards/My plan.canvas`, { devices: [desk] } = await world(), { store, memory } = desk, { adapter } = memory, { read: readText, process: step } = adapter;
  store.patience = 60_000; // the copy of the board does not get an ID of its own in this test
  await desk.put({ [COPY]: read(memory, BOARD) });
  await desk.ask("GET", "/p-garden01");
  const [{ id: copy }] = store.copies(), colour = (color) => store.mutate(async () => store.updateOrganisation("o-default", { title: "Ours", color, revision: (await store.read(`/${ORG}`)).revision }));
  const places = () => [store.file("p-garden01", "project"), ...[["tasks", "t-one00001"], ["boards", "b-plan0001"], ["boards", copy]].map(([kind, id]) => store.file("p-garden01", kind, id)), `/Pencils/${store.placeOf("Organisations/o-default.md")}`], right = places();
  assert.deepEqual(right.slice(1), [`/${P}/tasks/GARD-1 Dig.md`, `/${BOARD}`, `/${COPY}`, `/${ORG}`]);
  const changes = [
    [`${P}/tasks/GARD-1 Dig.md`, (n) => desk.change(CARD, { priority: ["high", "low"][n] })], [`${P}/project.md`, (n) => desk.change("/p-garden01", { color: `#11111${n}` })], [ORG, (n) => colour(`#22222${n}`)],
    [COPY, (n) => desk.draw(`n-copy${n}`, copy)], [BOARD, (n) => desk.change("/p-garden01/documents/d-brief0001", { title: "Brief", body: `Text ${n}` }).then(() => store.mutate(() => store.repath(`/${BOARD}`, { saved: `Plan ${n}` })))],
  ];
  for (const [path, change] of changes) for (const late of [0, 1]) {
    let look, seen = false;
    adapter.process = async (to, run) => {
      if (to !== path) return step.call(adapter, to, run);
      const text = run(await readText.call(adapter, to));
      await adapter.write(to, "");
      store.stale = store.doubt = seen = true; // the first look of another view
      const part = new Promise((done) => { // this look reads the part, and ends after the write
        if (late) adapter.read = async (from) => { const text = await readText.call(adapter, from); if (from === path) { adapter.read = readText; done(); await new Promise((next) => setTimeout(next, 30)); } return text; };
      });
      look = store.relocate();
      await (late ? part : look);
      await adapter.write(to, text);
    };
    await change(late);
    adapter.process = step;
    assert.ok(seen, `${path} was not written`);
    assert.ok(places().includes(`/${path}`), `${path}, late: ${late}`); // the others at the latest after the next look
    await look;
    await store.relocate();
    assert.deepEqual([places(), store.copies().map((one) => one.id)], [right, [copy]], `${path}, late: ${late}, after the look`);
  }
  assert.deepEqual((await desk.ask("GET", "/p-garden01")).warnings, []);
});

test("Sync writes the note of a card while its old file joins: no file gets the ID as its name, and the next turn joins them", async () => {
  const { devices: [desk, phone] } = await world(), { store, memory } = desk, { adapter } = memory, { rename } = adapter;
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
  await desk.change(CARD, { title: "Dig the beds" });
  const right = `${P}/tasks/GARD-1 Dig the beds.md`, text = read(memory, right);
  await desk.put({ [`${P}/tasks/GARD-1 Dig.md`]: read(phone.memory, `${P}/tasks/GARD-1 Dig.md`) });
  adapter.rename = async (from, to) => { await rename.call(adapter, from, to); if (from.endsWith("/GARD-1 Dig.md")) memory.put(right, ""); };
  await store.tidy();
  adapter.rename = rename;
  assert.deepEqual(desk.names(), ["GARD-1 Dig the beds.md", "GARD-1 Dig.md", "GARD-2 Plant.md"]);
  await desk.put({ [right]: text });
  await store.tidy();
  assert.deepEqual(desk.names(), ["GARD-1 Dig the beds.md", "GARD-2 Plant.md"]);
  assert.match((await desk.ask("GET", CARD)).body, /From the phone/);
});

test("Sync writes the note of an organisation while its old file joins: the next turn joins them", async () => {
  const { devices: [desk] } = await world(), { store, memory } = desk, { adapter } = memory, { rename } = adapter, folder = "Pencils/Organisations", old = read(memory, `${folder}/Ours.md`);
  await store.mutate(async () => store.updateOrganisation("o-default", { title: "Home", color: "#111111", revision: (await store.read(`/${folder}/Ours.md`)).revision }));
  const text = read(memory, `${folder}/Home.md`), names = () => visible(memory).filter((path) => path.startsWith(folder)).map((path) => path.slice(folder.length + 1));
  await desk.put({ [`${folder}/Ours.md`]: old.replace("#66856f", "#222222") });
  adapter.rename = async (from, to) => { await rename.call(adapter, from, to); if (from.endsWith("/Ours.md")) memory.put(`${folder}/Home.md`, ""); };
  await store.tidy();
  adapter.rename = rename;
  assert.deepEqual(names(), ["Home.md", "Ours.md"]);
  await desk.put({ [`${folder}/Home.md`]: text });
  await store.tidy();
  assert.deepEqual(names(), ["Home.md"]);
});

test("Sync brings the old folder of a project again while it joins: no folder gets the ID as its name, and each card stays", async () => {
  const { devices: [desk, phone] } = await world(), { store, memory } = desk, { adapter } = memory, { process: step } = adapter;
  await phone.change("/p-garden01", { default_view: "list" });
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
  const { id } = await phone.ask("POST", "/p-garden01/tasks", { title: "Water" }), old = Object.fromEntries(visible(phone.memory).filter((path) => path.startsWith(`${P}/`)).map((path) => [path, read(phone.memory, path)]));
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.put(old);
  let again = 0;
  adapter.process = async (to, run) => {
    await step.call(adapter, to, run);
    if (to === "Pencils/Projects/Beds/project.md") { again++; await desk.put({ [`${P}/project.md`]: old[`${P}/project.md`] }); }
  };
  await store.tidy();
  assert.ok(again);
  assert.ok(!visible(memory).some((path) => path.includes("p-garden01")), visible(memory).join("\n"));
  adapter.process = step;
  await store.tidy();
  const { tasks, warnings, project } = await desk.ask("GET", "/p-garden01");
  assert.deepEqual([tasks.map((one) => one.id).sort(), warnings, project.default_view], [["t-one00001", "t-two00001", id].sort(), [], "list"]);
  assert.match(tasks.find((one) => one.id === "t-one00001").body, /From the phone/);
  assert.ok(visible(memory).filter((path) => path.startsWith("Pencils/Projects/")).every((path) => path.startsWith("Pencils/Projects/Beds/")));
});

for (const start of [false, true]) test(`Sync brings the earlier name of a card at the moment when the card gets it again: the save stops, and both changes stay${start ? ", also after a start" : ""}`, async () => {
  const { devices: [desk, phone] } = await world(), { store, memory } = desk, { move } = store.journal;
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
  const text = read(phone.memory, `${P}/tasks/GARD-1 Dig.md`);
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.change(CARD, { tags: ["bed"] });
  store.journal.move = async function (...values) { store.journal.move = move; memory.put(`${P}/tasks/GARD-1 Dig.md`, text); return move.apply(this, values); };
  await assert.rejects(desk.change(CARD, { title: "Dig" }), /is the name of another file now/);
  await desk.put({ [`${P}/tasks/GARD-1 Dig.md`]: text });
  if (start) await desk.open();
  await desk.store.tidy();
  const { tasks, warnings } = await desk.ask("GET", "/p-garden01"), one = tasks.find(({ id }) => id === "t-one00001");
  assert.deepEqual([tasks.length, one.title, one.tags, warnings], [2, "Dig the beds", ["bed"], []]);
  assert.match(one.body, /From the phone/);
});

test("Sync writes the note of a project while its old folder is there again: the newer folder stays the right one", async () => {
  for (const look of ["first", "in the turn"]) {
    const { devices: [desk, phone] } = await world(), { store, memory } = desk, note = "Pencils/Projects/Beds/project.md";
    await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
    const old = Object.fromEntries(visible(phone.memory).filter((path) => path.startsWith(`${P}/`)).map((path) => [path, read(phone.memory, path)]));
    await desk.change("/p-garden01", { title: "Beds" });
    await desk.change(CARD, { tags: ["bed"] });
    const text = read(memory, note);
    await desk.put({ ...old, [note]: "" });
    if (look === "first") await store.relocate();
    await store.tidy();
    await desk.put({ [note]: text });
    await store.tidy();
    const { tasks, warnings } = await desk.ask("GET", "/p-garden01"), one = tasks.find(({ id }) => id === "t-one00001");
    assert.deepEqual([one.tags, one.on_disk, warnings], [["bed"], "Projects/Beds/tasks/GARD-1 Dig.md", []], look);
    assert.match(one.body, /From the phone/);
    assert.ok(visible(memory).filter((path) => path.startsWith("Pencils/Projects/")).every((path) => path.startsWith("Pencils/Projects/Beds/")));
  }
});

test("an earlier file of a card comes back and then stays empty: the later names of the card are in the log, and an old file still joins", async () => {
  const { devices: [desk] } = await world(), { memory } = desk, tasks = `${P}/tasks`;
  const first = read(memory, `${tasks}/GARD-1 Dig.md`);
  await desk.change(CARD, { title: "Dig more" });
  for (const text of [first, ""]) { await desk.put({ [`${tasks}/GARD-1 Dig.md`]: text }); await desk.ask("GET", "/p-garden01"); }
  const old = read(memory, `${tasks}/GARD-1 Dig more.md`);
  await desk.change(CARD, { title: "Pond" });
  assert.deepEqual(visible(memory).filter((path) => path.startsWith(tasks)).map((path) => path.slice(tasks.length + 1)), ["GARD-1 Dig.md", "GARD-1 Pond.md", "GARD-2 Plant.md"]);
  await desk.put({ [`${tasks}/GARD-1 Dig more.md`]: old.replace("Last line.", "Last line.\n\nFrom the phone.") });
  await desk.store.tidy();
  const one = await desk.ask("GET", CARD);
  assert.deepEqual([one.title, one.on_disk], ["Pond", "Projects/Garden/tasks/GARD-1 Pond.md"]);
  assert.match(one.body, /From the phone/);
  assert.deepEqual(visible(memory).filter((path) => path.startsWith(tasks)).map((path) => path.slice(tasks.length + 1)), ["GARD-1 Dig.md", "GARD-1 Pond.md", "GARD-2 Plant.md"]);
  assert.equal(read(memory, `${tasks}/GARD-1 Dig.md`), "");
});

test("Sync writes a card in the new folder of its project while the old folder has an old file of it: no second file", async () => {
  for (const title of ["Dig", "Pond"]) {
    const { devices: [desk, phone] } = await world(), { memory } = desk, file = `Pencils/Projects/Beds/tasks/GARD-1 ${title}.md`;
    await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
    await desk.change("/p-garden01", { title: "Beds" });
    await desk.change(CARD, { title, tags: ["bed"] });
    const text = read(memory, file), names = desk.names(), old = read(phone.memory, `${P}/tasks/GARD-1 Dig.md`);
    desk.store.patience = 60_000;
    for (const look of ["first", "in the turn"]) {
      await desk.put({ [`${P}/tasks/GARD-1 Dig.md`]: old, [file]: "" }); // in a test, each file is some years old
      memory.files.get(file).stat.mtime = Date.now();
      if (look === "first") await desk.ask("GET", "/p-garden01");
      await desk.store.tidy();
      assert.deepEqual(visible(memory).filter((path) => path.startsWith("Pencils/Projects/Beds/tasks/") && !path.endsWith("/GARD-2 Plant.md")), [file], look);
      await desk.put({ [file]: text });
      await desk.store.tidy();
      const one = await desk.ask("GET", CARD);
      assert.deepEqual([one.tags, one.on_disk, desk.names()], [["bed"], file.slice(8), names], look);
      assert.match(one.body, /From the phone/);
    }
    // A file that stays empty does not stop the join for ever.
    await desk.put({ [`${P}/tasks/GARD-1 Dig.md`]: old, [file]: "" });
    await desk.store.tidy();
    assert.match((await desk.ask("GET", CARD)).body, /From the phone/);
  }
});

test("a file that has no ID for a moment changes nothing in the log of the names", async () => {
  const { devices: [desk] } = await world(), { memory } = desk, log = "Pencils/.pencils/renames.jsonl", key = `Projects${CARD}.md`, tasks = `${P}/tasks`, text = read(memory, `${tasks}/GARD-1 Dig.md`);
  const last = () => read(memory, log).split("\n").filter(Boolean).map((line) => JSON.parse(line).names?.[key]).filter(Boolean).at(-1), look = async (files) => { await desk.put(files); await desk.ask("GET", "/p-garden01"); };
  await look({ [`${tasks}/GARD-1 Dig.md`]: "" });
  await look({ [`${tasks}/GARD-1 Dig.md`]: undefined, [`${tasks}/Pond.md`]: text });
  assert.deepEqual(last(), ["GARD-1 Dig", "Pond"]);
  await look({ [`${tasks}/Pool.md`]: text });
  await look({ [`${tasks}/Pond.md`]: undefined, [`${tasks}/Pool.md`]: "" });
  assert.deepEqual(last(), ["GARD-1 Dig", "Pond"]);
  await look({ [`${tasks}/Pond.md`]: text, [`${tasks}/Pool.md`]: text });
  await look({ [`${tasks}/Pool.md`]: "" });
  await look({ [`${tasks}/Pool.md`]: undefined });
  assert.deepEqual(last(), ["Pool", "Pond"]);
  // A start after a stop: the save was complete, and Sync writes the file with the new name now.
  await desk.index.save();
  memory.put(log, `${read(memory, log)}\n${JSON.stringify({ soon: { [key]: ["Pond", "Rose"] }, at: Date.now() })}\n`);
  await desk.put({ [`${tasks}/Rose.md`]: "" });
  await desk.open();
  await desk.ask("GET", "/p-garden01");
  assert.deepEqual(last(), ["Pool", "Pond"]);
  await look({ [`${tasks}/Rose.md`]: text });
  assert.deepEqual(last(), ["Pond", "Rose"]);
});

test("a person copies a project folder under an earlier name, and Sync brings another old folder back: the other projects still join", async () => {
  const { devices: [desk] } = await world(), { store, memory } = desk, under = (folder) => Object.fromEntries(visible(memory).filter((path) => path.startsWith(`${folder}/`)).map((path) => [path, read(memory, path)]));
  const old = under(P), shed = await desk.ask("POST", "", { title: "Shed" }), card = await desk.ask("POST", `/${shed.id}/tasks`, { title: "Paint" }), paint = "Pencils/Projects/Shed/tasks/SHED-1 Paint.md", stray = read(memory, paint);
  await desk.change(`/${shed.id}/tasks/${card.id}`, { title: "Paint it" });
  for (const title of ["Yard", "Beds"]) await desk.change("/p-garden01", { title });
  const copy = Object.fromEntries(Object.entries(under("Pencils/Projects/Beds")).map(([path, text]) => [path.replace("/Beds/", "/Yard/"), text]));
  await desk.put({ ...copy, ...old, [paint]: `${stray}\nFrom the phone.\n` });
  const garden = () => visible(memory).filter((path) => !path.includes("/Shed/")), before = garden();
  assert.equal(await store.tidy(), false); // not for ever
  assert.deepEqual(garden(), before);
  assert.match((await desk.ask("GET", `/${shed.id}/tasks/${card.id}`)).body, /From the phone/);
  assert.ok(!memory.files.has(paint));
});

test("Sync writes the right file of a card after the join looked at it: the join waits", async () => {
  const { devices: [desk, phone] } = await world(), { store, memory } = desk, { adapter } = memory, { list } = adapter, old = `${P}/tasks/GARD-1 Dig.md`, right = `${P}/tasks/GARD-1 Dig the beds.md`;
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
  await desk.change(CARD, { title: "Dig the beds", tags: ["bed"] });
  const text = read(memory, right);
  store.patience = 60_000;
  for (const now of ["", text.slice(0, text.indexOf("id: ") + 6)]) {
    await desk.put({ [old]: read(phone.memory, old), [right]: text });
    let done = false;
    adapter.list = async (path) => { if (path.endsWith(".pencils/versions") && !memory.files.has(old)) { done = true; memory.put(right, now); memory.files.get(right).stat.mtime = Date.now(); } return list.call(adapter, path); };
    assert.equal(await store.tidy(), true);
    adapter.list = list;
    assert.deepEqual([done, read(memory, right)], [true, now]);
  }
  await desk.put({ [right]: text });
  await store.tidy();
  const one = await desk.ask("GET", CARD);
  assert.deepEqual([one.tags, desk.names().filter((name) => name.startsWith("GARD-1"))], [["bed"], ["GARD-1 Dig the beds.md"]]);
  assert.match(one.body, /From the phone/);
});

test("a look at the names while Pencils writes a document from a board, or the note of a project with a new title, changes nothing", async () => {
  const { devices: [desk] } = await world(), { store, memory } = desk, { adapter } = memory, { process: step } = adapter;
  const during = async (path, work) => {
    let seen = false;
    adapter.process = async (to, run) => { if (to !== path) return step.call(adapter, to, run); const text = run(await adapter.read(to)); seen = true; await adapter.write(to, ""); store.stale = store.doubt = true; await store.relocate(); await adapter.write(to, text); };
    try { await work(); } finally { adapter.process = step; }
    assert.ok(seen);
  };
  const file = "Projects/p-garden01/documents/d-brief0001.md", { revision } = await store.canvasNote("p-garden01", file);
  await during(`${P}/documents/Brief.md`, () => store.mutate(() => store.editCanvasNote("p-garden01", { file, revision, body: "From the board.\n" })));
  assert.match((await desk.ask("GET", "/p-garden01/documents/d-brief0001")).body, /From the board/);
  await during(`${P}/project.md`, () => desk.change("/p-garden01", { title: "Beds" }));
  const nodes = JSON.parse(read(memory, "Pencils/Projects/Beds/boards/Plan.canvas")).nodes.filter((node) => node.file);
  assert.ok(nodes.length);
  for (const node of nodes) assert.ok(memory.files.has(node.file), node.file);
});

// The project Garden is now Beds, and the card Dig is now "Dig the beds". Sync brings the old folder back, with a change of the phone.
const comesBack = async () => {
  const { devices: [desk, phone] } = await world(), { memory } = desk, tasks = "Pencils/Projects/Beds/tasks", right = `${tasks}/GARD-1 Dig the beds.md`;
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
  const old = Object.fromEntries(visible(phone.memory).filter((path) => path.startsWith(`${P}/`)).map((path) => [path, read(phone.memory, path)])), dig = read(memory, `${P}/tasks/GARD-1 Dig.md`);
  await desk.change(CARD, { title: "Dig the beds", tags: ["bed"] });
  await desk.change("/p-garden01", { title: "Beds" });
  return { desk, memory, tasks, right, old, dig, list: () => visible(memory).filter((path) => path.startsWith("Pencils/Projects/") && path.includes("/tasks/")).map((path) => path.slice(17)) };
};

test("Sync writes an old file of a card again while it joins: the join waits, and there is no third file", async () => {
  const { desk, memory, tasks, right, old, dig, list } = await comesBack(), { adapter } = memory, { process: step } = adapter, file = `${tasks}/GARD-1 Dig.md`, text = dig.replace("priority: medium", "priority: high");
  const fresh = old[`${P}/tasks/GARD-2 Plant.md`].replace("t-two00001", "t-new00001").replace("title: Plant", "title: A new card"); // the join reads the names again after it
  delete old[`${P}/project.md`]; // Sync brings only the files that the phone changed
  await desk.put({ [`${P}/tasks/A new card.md`]: fresh, ...old, [file]: text });
  let again = 0;
  adapter.process = async (to, run) => { await step.call(adapter, to, run); if (to === right && !again++) { memory.put(file, text); desk.store.unsure(`/${file}`); } };
  await desk.store.tidy();
  adapter.process = step;
  assert.ok(again);
  await desk.store.tidy();
  assert.deepEqual(list().filter((path) => path.includes("Dig") || path.startsWith("Garden")), ["Beds/tasks/GARD-1 Dig the beds.md"]);
  const one = await desk.ask("GET", CARD);
  assert.deepEqual([one.tags, one.priority], [["bed"], "high"]);
  assert.match(one.body, /From the phone/);
});

for (const [what, part] of Object.entries({ "a part of it": (text) => text.slice(0, text.indexOf("\nkind:")), "all of it": (text) => text }))
  test(`Sync writes the right file of a card while the join saves it, and the save finds ${what}: the next turn joins them`, async () => {
    const { desk, memory, right, old, list } = await comesBack(), { adapter } = memory, { write, remove } = adapter;
    await desk.put(old);
    const next = read(memory, right).replace("priority: medium", "priority: high"); // from Sync, with an older time than now
    let turn = 0;
    adapter.write = async (to, data) => { await write.call(adapter, to, data); if (to.includes(".pencils/tmp/") && data.includes("From the phone") && !turn++) memory.put(right, part(next)); };
    adapter.remove = async (path) => { await remove.call(adapter, path); if (path.includes(".pencils/tmp/") && turn === 1) { turn++; memory.put(right, next); } };
    const wait = await desk.store.tidy();
    Object.assign(adapter, { write, remove });
    assert.deepEqual([turn, wait], [2, true]);
    await desk.store.tidy();
    assert.deepEqual(list().filter((path) => path.includes("Dig") || path.startsWith("Garden")), ["Beds/tasks/GARD-1 Dig the beds.md"]);
    const one = await desk.ask("GET", CARD);
    assert.equal(one.priority, "high");
    assert.match(one.body, /From the phone/);
  });

for (const end of ["id", "kind", "created"]) for (const looks of Array.from({ length: 16 }, (_, at) => at + 1))
  test(`Sync writes the right file of a card while the join reads it, first up to "${end}", and the file is complete after ${looks} looks: nothing stays behind`, async () => {
    const { desk, memory, right, old, list } = await comesBack(), { adapter } = memory, { rename, read: open, stat } = adapter;
    await desk.put(old);
    desk.store.patience = 60_000;
    const next = read(memory, right).replace("priority: medium", "priority: high");
    let left = 0;
    adapter.rename = async (from, to) => { await rename.call(adapter, from, to); if (from.endsWith("/GARD-1 Dig.md") && to.includes(".pencils/old/")) { left = looks; memory.put(right, next.slice(0, next.indexOf(`\n${end}:`))); memory.files.get(right).stat.mtime = Date.now(); } }; // a file that Sync writes now has the time of now, and after it the time of the other device
    const look = (path) => { if (path === right && left && !--left) memory.put(right, next); };
    adapter.read = async (path) => { const text = await open.call(adapter, path); look(path); return text; };
    adapter.stat = async (path) => { look(path); return stat.call(adapter, path); };
    await desk.store.tidy();
    Object.assign(adapter, { rename, read: open, stat });
    if (left) memory.put(right, next);
    await desk.store.tidy();
    assert.deepEqual(list().filter((path) => path.includes("Dig") || path.startsWith("Garden")), ["Beds/tasks/GARD-1 Dig the beds.md"]);
    const one = await desk.ask("GET", CARD);
    assert.equal(one.priority, "high");
    assert.match(one.body, /From the phone/);
  });

test("a join that cannot save, for example on a full disk, says so and puts the old file back", async (t) => {
  const { desk, memory, old } = await comesBack(), { adapter } = memory, { write } = adapter, said = quiet(t), file = Object.keys(old).find((path) => path.endsWith("/GARD-1 Dig.md"));
  await desk.put(old);
  adapter.write = async (to, data) => { if (to.includes(".pencils/tmp/") && data.includes("From the phone")) throw new Error("No space left"); await write.call(adapter, to, data); };
  assert.equal(await desk.store.tidy(), true);
  adapter.write = write;
  assert.ok(said.some((one) => /No space left/.test(one?.message)));
  assert.match(read(memory, file), /From the phone/);
});

for (const [what, copies] of Object.entries({ "another name": ["Dig copy"], "an earlier name": ["GARD-1 Dig"], "an earlier name, and Sync brings an old file": ["GARD-1 Dig", "GARD-1 Dig it"] }))
  test(`a person copies a card under ${what}: the join of the old folder ends, and nothing is lost`, async () => {
    const { desk, memory, tasks, right, old, dig, list } = await comesBack();
    if (copies.length > 1) { await desk.change(CARD, { title: "Dig it" }); await desk.change(CARD, { title: "Dig the beds" }); }
    const text = read(memory, right);
    await desk.put({ ...old, [`${tasks}/${copies[0]}.md`]: text, ...(copies[1] && { [`${tasks}/${copies[1]}.md`]: dig }) });
    assert.equal(await desk.store.tidy(), false);
    assert.deepEqual(list(), ["GARD-1 Dig the beds", ...copies, "GARD-2 Plant"].map((name) => `Beds/tasks/${name}.md`).sort());
    assert.equal(read(memory, right), text);
    assert.ok([...memory.files.keys()].some((path) => path.includes(".pencils/old/") && read(memory, path).includes("From the phone")));
    assert.deepEqual(desk.said.filter(({ title }) => title !== "Plan"), [{ title: "GARD-1 Dig", copy: null }]);
  });

for (const [what, time] of Object.entries({ "a time that is no date": "updated: 20277-001-01T22:22:11:39.351Z", "no time": "", "a damaged time": "updated: [2026-12-02T10", "two times": "updated: 2026-12-02T10:00:00.000Z\nupdated: 2026-12-03T10:00:00.000Z" }))
  test(`an old file with ${what} is not the newest version of its card: the later text of the home device stays`, async () => {
    const { devices: [desk, phone], settle } = await world(), { memory } = desk, file = `${P}/tasks/GARD-1 Dig.md`;
    await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
    await desk.change(CARD, { title: "Dig the beds" });
    await desk.change(CARD, { body: "First line.\n\nFrom the desk.\n\nLast line." });
    await desk.change("/p-garden01", { title: "Beds" }); // the log of the versions has the present one now
    const text = read(phone.memory, file).replace(/^updated: .*$/m, time);
    assert.ok(!text.includes(read(phone.memory, file).match(/^updated: (.*)$/m)[1]));
    await phone.put({ [file]: text });
    await desk.put({ [file]: text });
    await desk.store.tidy();
    const copies = desk.names().filter((name) => name.includes("another device"));
    assert.equal(copies.length, 1);
    assert.match(copies[0], /another device, \d+ \w+, \d\d \d\d\)\.md$/);
    const { tasks } = await settle(), all = tasks.map(({ body }) => body).join("\n");
    assert.deepEqual(["From the desk.", "From the phone."].filter((line) => !all.includes(line)), []);
  });

test("the time of an old file says which version the other device changed: a value that the home device had for a while after it is a change of that device", async () => {
  const { devices: [desk, phone], settle } = await world(), file = `${P}/tasks/GARD-1 Dig.md`;
  await phone.change(CARD, { priority: "high" });
  await phone.change(CARD, { body: "First line.\n\nFrom the phone.\n\nLast line." });
  const text = read(phone.memory, file);
  await new Promise((done) => setTimeout(done, 5)); // the next version has a later time
  await desk.change(CARD, { priority: "high" });
  await desk.change(CARD, { priority: "medium" });
  await desk.change(CARD, { title: "Dig the beds" });
  await phone.put({ [file]: text });
  await desk.put({ [file]: text });
  await desk.store.tidy();
  const { tasks } = await settle(), one = tasks.find(({ id }) => id === "t-one00001");
  assert.equal(one.priority, "high");
  assert.match(one.body, /From the phone/);
});

test("a project or a card that a phone puts back from Trash has its title as the name again", async () => {
  const { devices: [desk, phone], settle } = await world(), back = async () => { const [{ key }] = await phone.store.trash(); await phone.store.restoreTrash(key); await settle(); await desk.store.tidy(); await settle(); };
  const folders = (device) => [...new Set(visible(device.memory).filter((file) => file.startsWith("Pencils/Projects/")).map((file) => file.split("/")[2]))];
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.change(CARD, { title: "Dig the beds" });
  await settle();
  await phone.ask("DELETE", "/p-garden01", { revision: (await phone.store.list()).projects.find(({ id }) => id === "p-garden01").revision });
  await back();
  assert.deepEqual([folders(desk), folders(phone)], [["Beds"], ["Beds"]]);
  await phone.remove(CARD);
  await back();
  assert.ok(desk.names().includes("GARD-1 Dig the beds.md") && phone.names().includes("GARD-1 Dig the beds.md"), desk.names().join());
});

// Empties a file (or leaves a part of it) when the join starts to compare, or some looks later, as Sync does. It is complete after so many looks.
const during = (memory, file, looks, part = () => "", before = 0) => {
  const { adapter } = memory, { list, read: open } = adapter, full = read(memory, file);
  let left = 0, used = false, soon = 0;
  const cut = () => { left = looks; memory.put(file, part(full)); memory.files.get(file).stat.mtime = Date.now(); };
  adapter.list = async (path) => { if (path.endsWith(".pencils/versions") && !used) { used = true; soon = before; if (!soon) cut(); } return list.call(adapter, path); };
  adapter.read = async (path) => { const text = await open.call(adapter, path); if (path === file) { if (soon) { if (!--soon) cut(); } else if (left && !--left) memory.put(file, full); } return text; };
  return () => { Object.assign(adapter, { list, read: open }); assert.ok(used); if (left) memory.put(file, full); };
};
const PHONE = "First line.\n\nFrom the phone.\n\nLast line.";

test("two dates of two devices that do not fit together: the other changes of the phone stay, and a message says that one went", async () => {
  const { devices: [desk, phone] } = await world(), file = `${P}/tasks/GARD-1 Dig.md`;
  await phone.change(CARD, { due: "2026-12-10", priority: "high", status: "done" });
  await desk.change(CARD, { title: "Dig the beds", start: "2026-12-20" });
  await desk.put({ [file]: read(phone.memory, file) });
  await desk.store.tidy();
  const { start, due, priority, status } = await desk.ask("GET", CARD);
  assert.deepEqual([start, due ?? null, priority, status], ["2026-12-20", null, "high", "done"]);
  assert.deepEqual(desk.said, [{ title: "Dig the beds", copy: null }]);
});

for (const [what, part] of Object.entries({ "is empty": () => "", "has only its first lines": (text) => text.slice(0, text.indexOf("\nkind:") + 9) })) for (const before of [0, 1, 2, 3]) for (const looks of [1, 2, 3, 4])
  test(`the note of the project ${what} while a card joins, after ${before} looks and for ${looks}: no change of the phone goes away`, async () => {
    const config = { ...SCHEMA, statuses: ["todo", "on-hold", "done"] };
    const { devices: [desk, phone] } = await world(garden({ [`${P}/project.md`]: project(`schema: ${JSON.stringify(config)}\n`) })), file = `${P}/tasks/GARD-1 Dig.md`;
    await phone.change(CARD, { status: "on-hold", priority: "high", body: PHONE });
    await desk.change(CARD, { title: "Dig the beds", tags: ["bed"] });
    await desk.put({ [file]: read(phone.memory, file) });
    desk.store.patience = 60_000;
    const end = during(desk.memory, `${P}/project.md`, looks, part, before);
    await desk.store.tidy();
    end();
    desk.store.changed();
    await desk.store.tidy();
    const one = await desk.ask("GET", CARD);
    assert.deepEqual([one.status, one.priority, one.tags], ["on-hold", "high", ["bed"]]);
    assert.match(one.body, /From the phone/);
    assert.deepEqual(desk.names(), ["GARD-1 Dig the beds.md", "GARD-2 Plant.md"]);
  });

for (const looks of [1, 2, 3, 4, 5])
  test(`the note of a project, or of a card whose name is its ID, is empty for ${looks} looks while it joins: no change of the phone goes away`, async () => {
    const id = "t-5e6f7a8b", url = `/p-garden01/tasks/${id}`, file = `${P}/tasks/${id}.md`;
    for (const right of ["project.md", `tasks/${id}.md`]) {
      const { devices: [desk, phone] } = await world(garden({ [file]: note(id, "Water", 3).replace(/^saved_as.*\n/m, "") }));
      await phone.change("/p-garden01", { color: "#123456" });
      await phone.change(url, { priority: "high", body: PHONE });
      const old = Object.fromEntries([file, `${P}/project.md`].map((path) => [path, read(phone.memory, path)]));
      await desk.change("/p-garden01", { title: "Beds" });
      await desk.change(url, { tags: ["bed"] });
      await desk.put(old);
      desk.store.patience = 60_000;
      const end = during(desk.memory, `Pencils/Projects/Beds/${right}`, looks);
      await desk.store.tidy();
      end();
      desk.store.changed();
      await desk.store.tidy();
      const one = await desk.ask("GET", url), { projects } = await desk.store.list();
      assert.deepEqual([projects[0].title, projects[0].color, one.priority, one.tags, /From the phone/.test(one.body)], ["Beds", "#123456", "high", ["bed"], true]);
      assert.deepEqual(desk.said, []);
    }
  });

test("a file that stays empty ends the wait after some minutes, with a message with the name of the file", async () => {
  const id = "t-5e6f7a8b", file = `${P}/tasks/${id}.md`, right = `Pencils/Projects/Beds/tasks/${id}.md`;
  const { devices: [desk, phone] } = await world(garden({ [file]: note(id, "Water", 3).replace(/^saved_as.*\n/m, "") }));
  await phone.change(`/p-garden01/tasks/${id}`, { body: PHONE });
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.put({ [file]: read(phone.memory, file), [right]: "" });
  desk.store.patience = 60_000;
  desk.memory.files.get(right).stat.mtime = Date.now();
  assert.equal(await desk.store.tidy(), true);
  assert.deepEqual(desk.said, []);
  desk.memory.files.get(right).stat.mtime = Date.now() - 10 * 60_000;
  await desk.store.tidy();
  assert.deepEqual(desk.said, [{ title: id, copy: null }]);
  assert.ok([...desk.memory.files.keys()].some((path) => path.includes(".pencils/old/") && read(desk.memory, path).includes("From the phone")));
});

test("an old file with a damaged time, and a text of the home device from ten days ago: both texts stay", async () => {
  const { devices: [desk, phone] } = await world(), { memory } = desk, file = `${P}/tasks/GARD-1 Dig.md`;
  await phone.change(CARD, { priority: "high", body: PHONE });
  await desk.change(CARD, { priority: "high", body: "First line.\n\nFrom the desk.\n\nLast line." });
  await desk.change(CARD, { title: "Dig the beds" });
  for (const path of [...memory.files.keys()].filter((path) => path.includes(".pencils/versions/"))) memory.put(path, read(memory, path).split("\n").map((line) => { if (!line) return line; const one = JSON.parse(line); return JSON.stringify({ ...one, at: one.at - 10 * 86_400_000 }); }).join("\n"));
  await desk.put({ [file]: read(phone.memory, file).replace(/^updated: .*$/m, "updated: 20277-001-01T22:22:11:39.351Z") });
  await desk.store.tidy();
  const all = desk.names().map((name) => read(memory, `${P}/tasks/${name}`)).join("\n");
  assert.deepEqual(["From the desk", "From the phone"].filter((line) => !all.includes(line)), []);
});

for (const mark of ['"', "'"])
  test(`a time in ${mark === '"' ? "double" : "single"} quotes is a correct time of an old file`, async () => {
    const { devices: [desk, phone] } = await world(), file = `${P}/tasks/GARD-1 Dig.md`;
    await phone.change(CARD, { priority: "high" });
    await phone.change(CARD, { body: PHONE });
    await new Promise((done) => setTimeout(done, 5));
    await desk.change(CARD, { priority: "high" });
    await desk.change(CARD, { priority: "medium" });
    await desk.change(CARD, { title: "Dig the beds" });
    await desk.put({ [file]: read(phone.memory, file).replace(/^updated: (.*)$/m, `updated: ${mark}$1${mark}`).replaceAll("\n", mark === '"' ? "\n" : "\r\n") });
    await desk.store.tidy();
    assert.equal((await desk.ask("GET", CARD)).priority, "high");
  });

test("a write that stops in the middle of the file each time is in the log, and the old file stays", async (t) => {
  const { desk, memory, right, old } = await comesBack(), { adapter } = memory, { process: step } = adapter, said = quiet(t), file = Object.keys(old).find((path) => path.endsWith("/GARD-1 Dig.md"));
  await desk.put(old);
  desk.store.patience = 60_000;
  adapter.process = async (to, run) => { const text = run(await adapter.read(to)), full = to === right && text.includes("From the phone"); await adapter.write(to, full ? text.slice(0, 40) : text); if (full) { memory.files.get(to).stat.mtime = Date.now(); throw new Error("Input/output error"); } };
  assert.equal(await desk.store.tidy(), true);
  adapter.process = step;
  assert.ok(said.some((one) => /Input\/output error/.test(one?.message)));
  assert.match(read(memory, file), /From the phone/);
});

test("two attachments with one name: the file of the home device stays, and a message says that there is another one", async () => {
  const { devices: [desk] } = await world(), { memory } = desk, place = "Pencils/Projects/Beds/attachments";
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.put({ [`${place}/photo.png`]: "desk", [`${P}/attachments/photo.png`]: "phone", [`${place}/same.png`]: "same", [`${P}/attachments/same.png`]: "same" });
  await desk.store.tidy();
  assert.equal(read(memory, `${place}/photo.png`), "desk");
  assert.deepEqual(desk.said, [{ title: "photo", copy: null }]);
  assert.ok([...memory.files.keys()].some((path) => path.includes(".pencils/old/") && path.endsWith("photo.png")));
});

test("a new card whose two times differ by one millisecond is known from its start: the change of the phone stays, with no message", async () => {
  const file = `${P}/tasks/GARD-1 Dig.md`, at = Date.now() - 60_000, time = (more) => new Date(at + more).toISOString();
  const { devices: [desk, phone] } = await world(garden({ [file]: note("t-one00001", "Dig", 1).replace(/^created: .*$/m, `created: ${time(0)}`).replace(/^updated: .*$/m, `updated: ${time(1)}`) }));
  await phone.change(CARD, { priority: "high" });
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.put({ [file]: read(phone.memory, file) });
  await desk.store.tidy();
  assert.equal((await desk.ask("GET", CARD)).priority, "high");
  assert.deepEqual(desk.said, []);
});

test("the note of a project that stays cut does not hold the join for ever: a message, and the other project joins", async () => {
  const other = "Pencils/Projects/Yard", file = `${P}/tasks/GARD-1 Dig.md`, move = (text) => text.replaceAll("p-garden01", "p-yard0001");
  const { devices: [desk, phone] } = await world(garden({ [`${other}/project.md`]: move(project()).replace("title: Garden", "title: Yard").replace("key: GARD", "key: YARD").replace("saved_as: Garden", "saved_as: Yard"), [`${other}/tasks/YARD-1 Mow.md`]: move(note("t-mow00001", "Mow", 1)).replaceAll("GARD-", "YARD-") }));
  await phone.change(CARD, { body: PHONE });
  await phone.change("/p-yard0001/tasks/t-mow00001", { priority: "high" });
  const old = Object.fromEntries([file, `${other}/tasks/YARD-1 Mow.md`].map((path) => [path, read(phone.memory, path)]));
  await desk.change(CARD, { title: "Dig the beds" });
  await desk.change("/p-yard0001/tasks/t-mow00001", { title: "Mow the grass" });
  const text = read(desk.memory, `${P}/project.md`);
  await desk.put({ ...old, [`${P}/project.md`]: text.slice(0, text.indexOf("\nkind:") + 9) });
  await desk.store.tidy();
  assert.equal((await desk.ask("GET", "/p-yard0001/tasks/t-mow00001")).priority, "high");
  assert.deepEqual(desk.said, [{ title: "GARD-1 Dig the beds", copy: null }]);
});

test("the note of a project that both devices changed by hand has no time: the colour of the home device and the view of the phone stay", async () => {
  const { devices: [desk] } = await world(), file = `${P}/project.md`, first = read(desk.memory, file);
  await desk.put({ [file]: first.replace(/^color: .*$/m, 'color: "#123456"') });
  await desk.store.tidy();
  await desk.change("/p-garden01", { title: "Beds" });
  await desk.put({ [file]: first.replace(/^color: /m, "default_view: list\ncolor: ") });
  await desk.store.tidy();
  const [{ title, color, default_view: view }] = (await desk.store.list()).projects;
  assert.deepEqual([title, color, view], ["Beds", "#123456", "list"]);
});
