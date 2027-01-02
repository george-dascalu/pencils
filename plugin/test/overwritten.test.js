// A merge of Obsidian Sync reads a note, loads two versions from the network, and then writes the joined text with no
// second look. A save of this device in that time is not in the text, so the device does it again.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as desktop from "../dist/test-host.mjs";
import { merged as join, world } from "./world.js";

const P = "Pencils/Projects/p-garden01", CARD = `${P}/tasks/t-one00001.md`, PROJECT = `${P}/project.md`, old = "2026-12-01T10:00:00.000Z", phone = "2026-12-01T10:05:00.000Z";
const card = (more = "") => `---\nid: t-one00001\nkind: task\nproject: p-garden01\ntitle: Dig\ntype: task\nstatus: todo\npriority: medium\nparent: null\nassignee_id: null\ndue: null\ntags:\n  - bed\nassignee: ""\ncreated: ${old}\nupdated: ${old}\naliases:\n  - GARD-1\n  - Dig\nnumber: 1\nkey: GARD-1\n${more}---\nFirst line.\n\nLast line.\n`;
const garden = () => desktop.memoryVault({
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\n---\n",
  [PROJECT]: `---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: "#587563"\ncreated: ${old}\nupdated: ${old}\n---\n`,
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 2\ntasks:\n  t-one00001: 1\n---\nTask number registry.\n",
  [CARD]: card(),
});
const MIXED = "2026-12-031T10:050:00.000Z"; // the letters of two times
// As Sync joins two texts. The two times can also make a correct one by chance, and then the repair can be wrong. So it is never correct here.
const merged = (...texts) => join(...texts).replace(/^updated: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/m, `updated: ${MIXED}`);
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
async function open({ home = true } = {}) {
  const memory = garden(), store = desktop.makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home, device: home ? "desk" : "phone", person: "Ada" });
  const ask = async (method, url, body) => { const answer = await desktop.dispatch(store, { method, url: `/api/projects/p-garden01${url}`, body: body && JSON.stringify(body) }), data = JSON.parse(answer.body); assert.ok(answer.status < 300, answer.body); return data; };
  const now = () => ask("GET", "/tasks/t-one00001"), save = async (fields) => ask("PATCH", "/tasks/t-one00001", { ...fields, revision: (await now()).revision });
  if (home) await store.tidy(true);
  await ask("GET", "");
  const base = read(memory, CARD);
  // Sync writes this text in the note, as a change from outside. Then the timer of the home device does its work.
  const sync = async (text, path = CARD) => { memory.put(path, text); if (!(await store.ownWrite(`/${path}`))) { store.changed(`/${path}`); await store.outside(`/${path}`); } await store.tidy(); };
  return { memory, store, ask, now, save, sync, base };
}
// What the merge of Sync makes of the note before the save and of the note from the phone.
const fromPhone = (base) => base.replace(`updated: ${base.match(/^updated: (.*)$/m)[1]}`, `updated: ${phone}`).replace("priority: medium", "priority: high").replace("Last line.", "Last line.\n\nFrom the phone.");
const say = ({ status, priority, tags, body }) => ({ status, priority, tags, body: body.trim() });

for (const home of [true, false]) test(`a save while Sync merges the same card stays, with the change from the other device (${home ? "on the computer" : "on a phone"})`, async () => {
  const { save, sync, now, base } = await open({ home });
  await save({ status: "done", tags: ["bed", "spring"], body: "First line.\n\nFrom this device.\n\nLast line.\n" });
  await sync(fromPhone(base));
  assert.deepEqual(say(await now()), { status: "done", priority: "high", tags: ["bed", "spring"], body: "First line.\n\nFrom this device.\n\nLast line.\n\nFrom the phone." });
});

test("all saves while Sync merges the card stay, in their order", async () => {
  const { save, sync, now, base } = await open();
  await save({ status: "done", tags: ["bed", "spring"] });
  await save({ status: "todo", tags: ["spring"] });
  await save({ body: "First line, longer.\n\nLast line.\n" });
  await save({ body: "First line, longer.\n\nAnd a new one.\n\nLast line.\n" });
  await sync(fromPhone(base));
  assert.deepEqual(say(await now()), { status: "todo", priority: "high", tags: ["spring"], body: "First line, longer.\n\nAnd a new one.\n\nLast line.\n\nFrom the phone." });
});

test("the title, a deleted line and a changed line that Sync wrote over come back, and a line that both changed stays two times", async () => {
  const { save, sync, now, base } = await open({ home: false });
  await save({ title: "Dig the beds", body: "First line.\n" });
  await sync(base.replace(`updated: ${old}`, `updated: ${phone}`).replace("priority: medium", "priority: high"));
  assert.deepEqual([(await now()).title, say(await now())], ["Dig the beds", { status: "todo", priority: "high", tags: ["bed"], body: "First line." }]);
  const next = await open();
  await next.save({ body: "First line, from here.\n\nLast line.\n" });
  await next.sync(next.base.replace(/updated: .*/, `updated: ${phone}`).replace("First line.", "First line, from the phone."));
  const { body } = await next.now();
  assert.ok(body.includes("First line, from here.") && body.includes("First line, from the phone.") && body.includes("Last line."), body);
});

test("a save of the settings of the project stays too", async () => {
  const { memory, ask, sync } = await open(), base = read(memory, PROJECT), { project } = await ask("GET", "");
  await ask("PATCH", "", { color: "#aa5533", revision: project.revision });
  await sync(base.replace(/updated: .*/, `updated: ${phone}`).replace("---\n", "---\ndescription: From the phone\n"), PROJECT);
  const { project: now } = await ask("GET", "");
  assert.equal(now.color, "#aa5533");
  assert.match(read(memory, PROJECT), /description: From the phone/);
});

test("a change that another device or a person made after the save is no lost save", async () => {
  const { memory, save, sync, now, base } = await open();
  await save({ status: "done", body: "First line.\n\nFrom this device.\n\nLast line.\n" });
  const mine = read(memory, CARD), undone = mine.replace("status: done", "status: todo").replace("From this device.\n\n", ""), later = new Date(Date.now() + 1000).toISOString();
  for (const text of [undone.replace(/updated: .*/, `updated: ${later}`), undone, base]) { // the other device, a person in the editor, and the same person with an undo
    await sync(text);
    assert.deepEqual(say(await now()), { status: "todo", priority: "medium", tags: ["bed"], body: "First line.\n\nLast line." });
  }
});

test("a save comes back when the merge of Sync also damaged the properties", async () => {
  const { save, sync, now, base } = await open();
  await save({ status: "done", tags: ["bed", "spring"], body: "First line.\n\nFrom this device.\n\nLast line.\n" });
  await sync(fromPhone(base).replace("status: todo", "status: todo\nstatus: [do").replace(/updated: .*/, "updated: 2026-12-01T10:05:000.123450Z"));
  assert.deepEqual(say(await now()), { status: "done", priority: "high", tags: ["bed", "spring"], body: "First line.\n\nFrom this device.\n\nLast line.\n\nFrom the phone." });
});

for (const how of ["a new save", "its own correction of the note"]) test(`a save comes back also if ${how} came before the look at the change`, async () => {
  const { memory, store, save, now, base } = await open(), text = fromPhone(base);
  await save({ status: "done", tags: ["bed", "spring"] });
  memory.put(CARD, how === "a new save" ? text : text.replace(/updated: .*/, "updated: 2026-12-01T10:05:000.123450Z")); // and Obsidian did not tell of it yet
  if (how === "a new save") await save({ due: "2026-12-24" }); else { store.changed(`/${CARD}`); await now(); await store.tidy(); }
  await store.outside(`/${CARD}`);
  await store.correct(() => {}); // after the work that waits
  const one = await now();
  assert.deepEqual([one.status, one.priority, one.tags, one.due], ["done", "high", ["bed", "spring"], how === "a new save" ? "2026-12-24" : null]);
});

test("a merge that writes over the repair gets it again, but two devices do not repeat this without an end", async () => {
  const { memory, save, sync, now, base } = await open();
  await save({ status: "done" });
  let turns = 0;
  for (let turn = 0; turn < 8; turn++) { await sync(fromPhone(base).replace("From the phone.", `From the phone, ${turn}.`).replace(phone, `2026-12-01T10:05:0${turn}.000Z`)); if ((await now()).status === "done") turns++; }
  assert.ok(turns >= 2 && turns < 6, `${turns} times`);
  assert.match(read(memory, CARD), /From the phone, 7\./);
});

test("a tag that a merge put below another property goes back to its list", async () => {
  const { save, sync, now, memory } = await open();
  await save({ tags: ["bed", "spring"] });
  const mine = read(memory, CARD);
  await sync(mine.replace('assignee: ""\n', 'assignee: ""\n  - autumn\n').replace(/updated: .*/, `updated: ${new Date(Date.now() + 1000).toISOString()}`));
  assert.deepEqual((await now()).tags, ["bed", "spring", "autumn"]);
});

// The times are of today here, as in an app: the change of the phone is a moment older than each save of this device.
const soon = (ms = 3) => new Promise((done) => setTimeout(done, ms));
async function beside(change, home = false) {
  const one = await open({ home });
  await one.save({ priority: "low" });
  const base = read(one.memory, CARD);
  await soon();
  const theirs = change(base).replace(/updated: .*/, `updated: ${new Date().toISOString()}`);
  await soon();
  one.store.recent.clear();
  return { ...one, base, theirs, merge: () => one.sync(merged(base, theirs, read(one.memory, CARD))) };
}
const added = (text) => text.replace("Last line.", "Last line.\n\nFrom the phone.");

test("a merge that has all saves of a person who types changes nothing, and no line comes two times", async () => {
  for (let turn = 0; turn < 12; turn++) {
    const { save, now, merge } = await beside(added);
    for (const text of ["I", "I write", "I write a long", "I write a long line."]) { await save({ body: `First line.\n\n${text}\n\nLast line.\n` }); await soon(1 + turn % 3); }
    await merge();
    assert.equal((await now()).body.trim(), "First line.\n\nI write a long line.\n\nLast line.\n\nFrom the phone.");
  }
});

test("only the saves after the one that Sync read come back", async () => {
  const { memory, save, now, sync, base, theirs } = await beside(added);
  await save({ body: "First line.\n\nI wri\n\nLast line.\n" });
  const seen = read(memory, CARD);
  await save({ body: "First line.\n\nI write a li\n\nLast line.\n" });
  await save({ body: "First line.\n\nI write a line.\n\nLast line.\n", status: "done" });
  await sync(merged(base, theirs, seen));
  assert.deepEqual([(await now()).status, (await now()).body.trim()], ["done", "First line.\n\nI write a line.\n\nLast line.\n\nFrom the phone."]);
});

test("a line that this device and the phone change, and a box that gets its mark again, stay as Sync merged them", async () => {
  const one = await beside((text) => text.replace("Last line.", "Last line today."));
  await one.save({ body: "First line.\n\nA last line.\n" });
  await one.save({ body: "First line.\n\nA very last line.\n" });
  await one.merge();
  const { body } = await one.now();
  assert.equal(body.split("\n").filter((line) => /last line/i.test(line)).length, 1, body);
  const two = await beside(added);
  for (const mark of ["x", " ", "x"]) await two.save({ body: `First line.\n\n- [${mark}] Water\n\nLast line.\n` });
  await two.merge();
  assert.equal((await two.now()).body.trim(), "First line.\n\n- [x] Water\n\nLast line.\n\nFrom the phone.");
});

test("the undo of a person in the editor stays, also with two steps and with the next letters", async () => {
  const { save, sync, now, base } = await open();
  await save({ status: "done" });
  await sync(base);
  await sync(base.replace("Last line.", "Last line!"));
  assert.deepEqual([(await now()).status, (await now()).body.trim()], ["todo", "First line.\n\nLast line!"]);
  const two = await open();
  await two.save({ body: "First line.\n\nOne.\n\nLast line.\n" });
  await two.save({ body: "First line.\n\nOne.\n\nTwo.\n\nLast line.\n" });
  await two.sync(two.base);
  await two.sync(two.base.replace("First line.", "First line!"));
  assert.equal((await two.now()).body.trim(), "First line!\n\nLast line.");
});

test("a value that another device changed after it saw a save stays, also if Sync writes over the next save", async () => {
  const { memory, save, sync, now } = await open();
  await save({ status: "done" });
  const seen = read(memory, CARD);
  await soon();
  const theirs = seen.replace("status: done", "status: todo").replace(/updated: .*/, `updated: ${new Date().toISOString()}`);
  await soon();
  await save({ body: "First line.\n\nFrom this device.\n\nLast line.\n" });
  await sync(theirs);
  assert.deepEqual([(await now()).status, (await now()).body.trim()], ["todo", "First line.\n\nFrom this device.\n\nLast line."]);
});

test("a save does not come back a long time after Sync damaged the note", async (t) => {
  const { save, sync, now, base } = await open({ home: false });
  await save({ status: "done" });
  await sync(fromPhone(base).replace("status: todo", "status: todo\nstatus: [do"));
  const real = Date.now;
  t.after(() => { Date.now = real; });
  Date.now = () => real() + 3_600_000;
  await sync(fromPhone(base).replace(/updated: .*/, `updated: ${new Date(Date.now()).toISOString()}`));
  assert.equal((await now()).status, "todo");
});

test("the edits of a text come back at their own place: equal lines, two places, a moved line and a second list", async () => {
  const week = "## Monday\n- [ ] Water\n- [ ] Weed\n\n## Tuesday\n- [ ] Water\n- [ ] Weed\n\n## Friday\n- [ ] Water\n- [ ] Weed\n";
  for (const [mine, phone] of [
    [(text) => text.replace("## Tuesday\n- [ ] Water", "## Tuesday\n- [x] Water"), (text) => `${text}- [ ] Rest\n`],
    [(text) => text.replace("## Monday", "## Monday, early").replace("## Friday", "## Friday, late"), (text) => text.replace("## Tuesday", "## Tuesday, noon")],
    [(text) => text.replace("## Monday\n- [ ] Water\n- [ ] Weed\n", "## Monday\n- [ ] Weed\n- [ ] Water\n"), (text) => text.replace("## Friday", "## Saturday")],
    [(text) => text.replace("## Tuesday\n- [ ] Water\n- [ ] Weed\n", "## Tuesday\n- [ ] Water\n- [ ] Weed\n- [ ] Dig\n"), (text) => `${text}- [ ] Rest\n`],
  ]) {
    const { memory, save, sync, now } = await open();
    await save({ body: week });
    const base = read(memory, CARD);
    await save({ body: mine(week) });
    await sync(base.replace(/---\n## Monday[\s\S]*$/, `---\n${phone(week)}`).replace(/updated: .*/, "updated: 2026-12-01T10:05:00.000Z"));
    assert.equal((await now()).body.trim(), phone(mine(week)).trim());
  }
});

test("a property that a person removed does not come back, and a new order of a list stays", async () => {
  const { memory, ask, save, sync } = await open(), made = await ask("POST", "/documents", { title: "Brief", body: "Text.\n" }), url = `/documents/${made.id}`;
  await ask("PATCH", url, { document_properties: { set: { area: "North" } }, revision: made.revision });
  await save({ tags: ["bed", "spring", "soil"] });
  const first = read(memory, CARD);
  await save({ tags: ["soil", "bed"] });
  await sync(first.replace("  - bed\n  - spring\n  - soil\n", "  - bed\n  - spring\n  - soil\n  - phone\n").replace(/updated: .*/, `updated: ${phone}`));
  assert.deepEqual((await ask("GET", "/tasks/t-one00001")).tags, ["soil", "bed", "phone"]);
  const path = [...memory.files.keys()].find((name) => name.includes("/documents/")), before = read(memory, path);
  assert.match(before, /area: North/);
  await ask("PATCH", url, { document_properties: { remove: ["area"] }, revision: (await ask("GET", url)).revision });
  assert.doesNotMatch(read(memory, path), /area: North/);
  await sync(before.replace("Text.", "Text.\n\nFrom the phone.").replace(/updated: .*/, `updated: ${phone}`), path);
  assert.doesNotMatch(read(memory, path), /area: North/);
  assert.match(read(memory, path), /From the phone/);
});

test("a save that Sync wrote over while the same change saved other cards comes back", async () => {
  const { memory, store, now, sync, base } = await open({ home: false }), at = () => store.file("p-garden01", "tasks", "t-one00001");
  let go;
  const wait = new Promise((done) => { go = done; }), change = store.mutate(async () => { await store.updateTask("p-garden01", "t-one00001", { status: "done", revision: (await store.read(at())).revision }); await wait; });
  while (!read(memory, CARD).includes("status: done")) await soon(1);
  const told = sync(fromPhone(base));
  await soon();
  go();
  await change.catch(() => {});
  await told;
  assert.deepEqual([(await now()).status, (await now()).priority], ["done", "high"]);
});

test("a change that the phone makes under the first name of a card stays when this device saves the card", async () => {
  const { devices, settle } = await world(), [desk, phone] = devices;
  const { id } = await phone.ask("POST", "/p-garden01/tasks", { title: "Sow", body: "First line.\n\nLast line.\n" }), url = `/p-garden01/tasks/${id}`;
  await phone.sync(); await desk.sync(); await desk.store.tidy(); // the home device gives the file its name
  await soon();
  await phone.change(url, { comments: [{ id: "c-phone", author: "Ada", text: "From the phone", created: "2026-12-30T10:00:00.000Z" }], body: "First line.\n\nPHONE\n\nLast line.\n" });
  await soon();
  await desk.change(url, { priority: "high" });
  await phone.sync(); await desk.sync(); await desk.store.tidy();
  const card = (await settle()).tasks.find((one) => one.id === id);
  assert.deepEqual([card.priority, card.comments?.length, card.body.includes("PHONE")], ["high", 1, true]);
});

test("a card that comes in the folder with the new name of the project is no lost save: the old file still has it", async () => {
  const { memory, store, save, base } = await open({ home: false }), moved = (path) => path.replace(P, "Pencils/Projects/Yard");
  await save({ status: "done" });
  const files = [...memory.files.keys()].filter((path) => path.startsWith(`${P}/`));
  for (const path of files) { memory.put(moved(path), path === CARD ? fromPhone(base) : read(memory, path)); if (path !== CARD) memory.files.delete(path); }
  for (const path of files) for (const one of [path, moved(path)]) store.changed(`/${one}`);
  for (const path of files) for (const one of [path, moved(path)]) await store.outside(`/${one}`);
  assert.equal(store.placeOf("Projects/p-garden01/tasks/t-one00001.md"), moved(CARD).replace("Pencils/", ""));
  assert.equal(read(memory, moved(CARD)), fromPhone(base));
  assert.match(read(memory, CARD), /status: done/);
});

test("both devices add their first tag, their first comment, or the same value: each other save of this device comes back", async () => {
  const words = (who) => ({ id: `c-${who}`, author: "Ada", text: `From the ${who}`, created: old }), yaml = (who) => `comments:\n  - id: c-${who}\n    author: Ada\n    text: From the ${who}\n    created: ${old}\n`;
  for (const [saves, theirs, right] of [
    [[{ tags: [] }, null, { tags: ["desk"] }], (text) => text.replace("tags: []\n", "tags:\n  - phone\n"), ({ tags }) => assert.deepEqual([...tags].sort(), ["desk", "phone"])],
    [[null, { comments: [words("desk")] }], (text) => text.replace("updated: ", `${yaml("phone")}updated: `), ({ comments }) => assert.deepEqual(comments.map(({ id }) => id).sort(), ["c-desk", "c-phone"])],
    [[null, { body: "First line.\n\nMine.\n\nLast line.\n" }, { status: "done" }], (text) => text.replace("status: todo", "status: done"), ({ status, body }) => assert.deepEqual([status, body.includes("Mine.")], ["done", true])],
    [[null, { body: "First line.\n\nMine.\n\nLast line.\n" }, { due: "2026-12-24" }], (text) => text.replace("due: null", "due: 2026-12-24"), ({ due, body }) => assert.deepEqual([due, body.includes("Mine.")], ["2026-12-24", true])],
  ]) {
    const { memory, save, sync, now } = await open();
    let base;
    for (const fields of saves) if (fields) await save(fields); else base = read(memory, CARD);
    await sync(theirs(base).replace(/updated: .*/, `updated: ${phone}`));
    right(await now());
  }
});

test("a comment that both devices changed keeps the words of the other device", async () => {
  const one = { id: "c-one", author: "Ada", text: "Old", created: old }, { memory, save, sync, now } = await open();
  await save({ comments: [one] });
  const base = read(memory, CARD);
  await save({ comments: [{ ...one, text: "From here" }], status: "done" });
  await sync(base.replace("text: Old", "text: From the phone").replace(/updated: .*/, `updated: ${phone}`));
  const { comments, status } = await now();
  assert.deepEqual([comments.map(({ text }) => text), status], [["From the phone"], "done"]);
});

test("changes of two devices in lines side by side give each line one time, and a deleted line stays away", async () => {
  const list = (...lines) => `First line.\n\n${lines.join("\n")}\n\nLast line.\n`;
  for (const [mine, theirs, want] of [
    [list("- [x] Buy", "- [ ] Water"), list("- [ ] Buy", "- [x] Water"), list("- [x] Buy", "- [x] Water")],
    [list("- [ ] Water"), list("- [ ] Buy", "- [x] Water"), list("- [x] Water")],
    [list("- [ ] Buy", "- [ ] Water", "- [ ] Dig"), list("- [x] Buy", "- [ ] Water"), list("- [x] Buy", "- [ ] Water", "- [ ] Dig")],
  ]) {
    const { memory, save, sync, now } = await open();
    await save({ body: list("- [ ] Buy", "- [ ] Water") });
    const base = read(memory, CARD);
    await save({ body: mine });
    await sync(base.replace(list("- [ ] Buy", "- [ ] Water").trimEnd(), theirs.trimEnd()).replace(/updated: .*/, `updated: ${phone}`));
    assert.equal((await now()).body.trim(), want.trim());
  }
});

test("a line in the middle of a long text comes back at its place", async () => {
  const text = (at, line, ends = "") => Array.from({ length: 6000 }, (_, n) => (n === at ? line : `Line ${n}${[0, 5999].includes(n) ? ends : ""}`)).join("\n");
  const { memory, save, sync, now } = await open();
  await save({ body: text(-1) });
  const base = read(memory, CARD);
  await save({ body: text(3000, "From here") });
  const start = Date.now();
  await sync(base.replace("Line 0\n", "Line 0, phone\n").replace("Line 5999", "Line 5999, phone").replace(/updated: .*/, `updated: ${phone}`));
  assert.equal((await now()).body.trim(), text(3000, "From here", ", phone"));
  assert.ok(Date.now() - start < 2000);
});

test("a person goes back two steps in the editor, and the first step was some time ago", async (t) => {
  const { save, sync, now, base } = await open(), real = Date.now;
  t.after(() => { Date.now = real; });
  await save({ priority: "high" });
  Date.now = () => real() + 15_000;
  await save({ status: "done" });
  await sync(base);
  assert.deepEqual([(await now()).status, (await now()).priority], ["todo", "medium"]);
});

test("a save that waits for the correction of a damaged note starts no work again and again", async () => {
  const { store, save, sync, base } = await open({ home: false });
  await save({ status: "done" });
  let count = 0;
  const { correct } = store;
  store.correct = function (...values) { count++; return correct.apply(this, values); };
  await sync(fromPhone(base).replace("status: todo", "status: todo\nstatus: [do"));
  await soon(200);
  assert.ok(store.undone.size);
  assert.ok(count < 5, `${count} times`);
});

test("Sync writes the note once more while this device puts a save back: the save comes back after that", async () => {
  const { memory, store, save, now, base } = await open({ home: false }), { adapter } = memory, { process: step } = adapter;
  await save({ status: "done" });
  memory.put(CARD, fromPhone(base));
  store.changed(`/${CARD}`);
  let once = false;
  adapter.process = async (to, run) => {
    if (to === CARD && !once) { once = true; memory.put(CARD, fromPhone(base).replace("From the phone.", "From the phone, later.")); }
    return step.call(adapter, to, run);
  };
  await store.outside(`/${CARD}`);
  adapter.process = step;
  assert.ok(once);
  store.changed(`/${CARD}`);
  await store.outside(`/${CARD}`);
  assert.deepEqual([(await now()).status, (await now()).body.includes("later")], ["done", true]);
});


test("a later change of the other device stays when Sync joins it with the next save of this device", async () => {
  const comment = { id: "c-one", author: "Ada", text: "Here", created: old };
  for (const [first, back, right] of [
    [{ status: "done" }, (text) => text.replace("status: done", "status: todo"), ({ status }) => assert.equal(status, "todo")],
    [{ tags: ["bed", "here"] }, (text) => text.replace("  - here\n", ""), ({ tags }) => assert.deepEqual(tags, ["bed"])],
    [{ comments: [comment] }, (text) => text.replace(/^comments:\n(?: .*\n)*/m, ""), ({ comments = [] }) => assert.deepEqual(comments, [])],
  ]) {
    const { memory, save, sync, now } = await open({ home: false });
    await save(first);
    await save({ body: "First line.\n\nWords of this device.\n\nLast line.\n" });
    await sync(back(read(memory, CARD)).replace(/updated: .*/, `updated: ${MIXED}`));
    right(await now());
    assert.match((await now()).body, /Words of this device/);
  }
});

test("a save that was there before the last one stays lost only if the text shows it: the same line from both devices is enough, a tick is not", async () => {
  const list = (...lines) => `First line.\n\n${lines.join("\n")}\n\nLast line.\n`, { memory, save, sync, now } = await open({ home: false });
  await save({ body: list("- [ ] Buy", "- [ ] Water") });
  const base = read(memory, CARD);
  await save({ status: "done" });
  await save({ body: list("- [x] Buy", "- [ ] Water") });
  await sync(base.replace("- [ ] Buy", "- [x] Buy").replace(/updated: .*/, `updated: ${MIXED}`));
  assert.equal((await now()).status, "done");
});

test("a save comes back when a person wrote in the editor of the other device, because the text then keeps its old time", async () => {
  const { memory, save, sync, now } = await open({ home: false });
  await save({ priority: "high" });
  const base = read(memory, CARD);
  await save({ status: "done", body: "First line.\n\nFrom here.\n\nLast line.\n" });
  await sync(base.replace("Last line.", "Last line, by hand."));
  assert.deepEqual(say(await now()), { status: "done", priority: "high", tags: ["bed"], body: "First line.\n\nFrom here.\n\nLast line, by hand." });
});

test("two devices that each take one tag away leave no tag", async () => {
  const { memory, save, sync, now } = await open();
  await save({ tags: ["a", "b"] });
  const base = read(memory, CARD);
  await new Promise((done) => setTimeout(done, 3));
  const time = new Date().toISOString(); // of the change on the phone
  await new Promise((done) => setTimeout(done, 3));
  await save({ tags: ["b"] });
  await sync(base.replace("  - b\n", "").replace(/updated: .*/, `updated: ${time}`));
  assert.deepEqual((await now()).tags, []);
});

test("a line that this device changed comes back one time when the other device moved it", async () => {
  const list = (...lines) => `${lines.join("\n")}\n`, { memory, save, sync, now } = await open();
  await save({ body: list("One", "Two") });
  const base = read(memory, CARD);
  await save({ body: list("One, from here", "Two") });
  await sync(base.replace("One\nTwo", "New\nOne").replace(/updated: .*/, `updated: ${phone}`));
  assert.equal((await now()).body.trim(), "New\nOne, from here");
});

test("the correction of a mixed time is not the time of today, because the other program on the computer still looks for its save, but a change of a person is", async () => {
  for (const [home, change, today] of [[true, false, false], [true, true, true], [false, true, true]]) {
    const { memory, store, save, base, now } = await open({ home }), before = Date.now();
    memory.put(CARD, fromPhone(base).replace(/updated: .*/, `updated: ${MIXED}`));
    store.changed(`/${CARD}`);
    if (change) await save({ status: "done" });
    await store.tidy();
    const { updated } = await now(), time = Date.parse(updated);
    assert.ok(today ? time >= before : time < before - 10_000 && time > before - 60_000, updated);
  }
});

test("a repair waits while Obsidian has the old time of the file in its list", async () => {
  const { memory, store, save, now, base } = await open({ home: false }), { vault } = memory, find = vault.getAbstractFileByPath;
  await save({ status: "done" });
  const { stat } = find.call(vault, CARD), then = { ...stat };
  memory.put(CARD, fromPhone(base));
  vault.getAbstractFileByPath = (path) => { const one = find.call(vault, path); return path === CARD ? { ...one, path, stat: then } : one; };
  await store.outside(`/${CARD}`);
  vault.getAbstractFileByPath = find;
  store.changed(`/${CARD}`);
  await store.outside(`/${CARD}`);
  assert.deepEqual([(await now()).status, (await now()).priority], ["done", "high"]);
});

test("a tag below a name, a number or an empty value goes back to its list too", async () => {
  for (const line of ["assignee_id: null", "status: todo", "priority: medium"]) {
    const { memory, save, sync, now } = await open();
    await save({ tags: ["bed", "spring"] });
    const [name] = line.split(":"), mine = read(memory, CARD).replace(new RegExp(`^${name}: .*\n`, "m"), "").replace("  - spring\n", `  - spring\n${line}\n  - autumn\n`);
    await sync(mine.replace(/updated: .*/, `updated: ${new Date(Date.now() + 1000).toISOString()}`));
    const one = await now();
    assert.deepEqual([one.tags, one.status, one.priority], [["bed", "spring", "autumn"], "todo", "medium"], line);
  }
});
