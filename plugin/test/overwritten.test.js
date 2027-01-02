// A merge of Obsidian Sync reads a note, loads two versions from the network, and then writes the joined text with no
// second look. A save of this device in that time is not in the text, so the device does it again.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as desktop from "../dist/test-host.mjs";

const P = "Pencils/Projects/p-garden01", CARD = `${P}/tasks/t-one00001.md`, PROJECT = `${P}/project.md`, old = "2026-12-01T10:00:00.000Z", phone = "2026-12-01T10:05:00.000Z";
const card = (more = "") => `---\nid: t-one00001\nkind: task\nproject: p-garden01\ntitle: Dig\ntype: task\nstatus: todo\npriority: medium\nparent: null\nassignee_id: null\ndue: null\ntags:\n  - bed\nassignee: ""\ncreated: ${old}\nupdated: ${old}\naliases:\n  - GARD-1\n  - Dig\nnumber: 1\nkey: GARD-1\n${more}---\nFirst line.\n\nLast line.\n`;
const garden = () => desktop.memoryVault({
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\n---\n",
  [PROJECT]: `---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: "#587563"\ncreated: ${old}\nupdated: ${old}\n---\n`,
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 2\ntasks:\n  t-one00001: 1\n---\nTask number registry.\n",
  [CARD]: card(),
});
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
  for (let turn = 0; turn < 8; turn++) { await sync(fromPhone(base).replace("From the phone.", `From the phone, ${turn}.`)); if ((await now()).status === "done") turns++; }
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
