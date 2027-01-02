// A tracker on the server: the first one adds its card type, and a log changes one line of the file and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { createServer } from "../server/index.js";
import { schema } from "../server/model.js";

async function garden(run, config) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-tracker-"));
  try {
    const store = new Store(root);
    await store.init();
    const { id } = await store.createProject({ title: "Garden", ...(config && { schema: config }) });
    const rain = (more) => store.mutate(() => store.createTask(id, { title: "Rain", type: "tracker", log: ["Rain: mm"], show: "total", goal: 20, per: "week", ...more }));
    await run({ store, id, rain, file: (card) => store.file(id, "tasks", card.id), config: async () => (await store.snapshot(id)).project.schema });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

test("the first tracker adds its card type, without a status", () => garden(async ({ store, id, rain, file, config }) => {
  const before = await config();
  assert.ok(!before.types.includes("tracker"));
  const card = await rain();
  assert.deepEqual([card.type, card.status, card.log, card.show, card.goal, card.per], ["tracker", "", ["Rain: mm"], "total", 20, "week"]);
  const text = await fs.readFile(file(card), "utf8"), now = await config();
  assert.match(text, /^log:\n {2}- "?Rain: mm"?$/m);
  assert.doesNotMatch(text, /^status:/m);
  assert.deepEqual([now.types, now.types_no_status, now.type_icons.tracker], [[...before.types, "tracker"], ["tracker"], "activity"]);
  await rain({ title: "Sun" });
  assert.deepEqual((await config()).types, now.types);
  await assert.rejects(store.createTask(id, { title: "x", type: "tracker2", log: [] }), /type/);
}));

test("a type of that name stays as the project has it, and card rules take the new type", async () => {
  await garden(async ({ rain, config }) => { await rain(); assert.equal((await config()).types_no_status, undefined); }, { types: ["task", "tracker"] });
  const hierarchy = { mode: "enforced", roots: ["task"], children: { task: [] } };
  await garden(async ({ rain, config }) => { await rain(); assert.deepEqual(schema(await config()).hierarchy, { mode: "enforced", roots: ["task", "tracker"], children: { task: [], tracker: [] } }); }, { types: ["task"], hierarchy });
});

test("the settings of a tracker change and go, and wrong ones are refused", () => garden(async ({ store, id, rain, file }) => {
  const card = await rain(), next = await store.updateTask(id, card.id, { revision: card.revision, log: ["Rain: mm", "Kind: Rain | Snow"], goal: null, per: null });
  assert.deepEqual([next.log, next.goal, next.per], [["Rain: mm", "Kind: Rain | Snow"], undefined, undefined]);
  assert.doesNotMatch(await fs.readFile(file(card), "utf8"), /^(goal|per):/m);
  await assert.rejects(store.updateTask(id, card.id, { revision: next.revision, log: ["Rain: mm", "rain: cm"] }), /two fields/);
  await assert.rejects(rain({ show: "line", log: [] }), /number/);
}));

test("a property that a person typed by hand blocks no card", () => garden(async ({ store, id, rain, file }) => {
  const task = await store.createTask(id, { title: "Dig", type: "task" }), card = await rain();
  for (const [one, text] of [[task, "goal: A good garden\nlog: yes\nshow: all\n"], [card, "goal: much\n"]]) {
    const name = file(one), old = await fs.readFile(name, "utf8");
    await fs.writeFile(name, old.replace(/^goal:.*\n/m, "").replace(/^title:/m, `${text}title:`));
  }
  store.cache.clear();
  const now = async ({ id: one }) => (await store.children(id, "tasks")).items.find((item) => item.id === one);
  assert.equal((await now(task)).goal, "A good garden");
  assert.equal((await store.updateTask(id, task.id, { revision: (await now(task)).revision, title: "Dig it" })).title, "Dig it");
  // A tracker with a wrong setting takes a new title and an entry. Only a change of its settings is checked.
  const next = await store.updateTask(id, card.id, { revision: (await now(card)).revision, title: "Rain now" });
  assert.match((await store.logTask(id, card.id, { add: "- 2027-01-01 4 mm" })).body, /4 mm/);
  await assert.rejects(store.updateTask(id, card.id, { revision: (await now(next)).revision, per: "year" }), /goal/);
  // The page sends the whole card with a new title.
  const whole = await now(card);
  assert.equal((await store.updateTask(id, card.id, { ...whole, title: "Rain today" })).title, "Rain today");
}));

test("a card of the type without a log is a habit, and a type of the project with a status is no tracker", async () => {
  await garden(async ({ store, id, rain }) => {
    await rain();
    const task = await store.createTask(id, { title: "Walk", type: "task" }), walk = await store.updateTask(id, task.id, { revision: task.revision, type: "tracker" });
    assert.deepEqual(walk.log, []);
    assert.equal((await store.logTask(id, walk.id, { add: "- 2027-01-01 done" })).body, "- 2027-01-01 done\n");
  });
  // A type of the project itself, with its status off for some time: no edit writes a log into the file.
  await garden(async ({ store, id, file }) => {
    const bug = await store.createTask(id, { title: "Broken gate", type: "tracker" }), now = async () => (await store.children(id, "tasks")).items[0];
    await fs.writeFile(file(bug), (await fs.readFile(file(bug), "utf8")).replace(/^title:/m, "goal: much\ntitle:"));
    store.cache.clear();
    store.changed();
    const next = await store.updateTask(id, bug.id, { ...(await now()), title: "Broken fence" });
    assert.deepEqual([next.title, next.log], ["Broken fence", []]);
    assert.doesNotMatch(await fs.readFile(file(bug), "utf8"), /^log:/m);
  }, { types: ["task", "tracker"], types_no_status: ["tracker"] });
  await garden(async ({ store, id }) => {
    const bug = await store.createTask(id, { title: "Broken gate", type: "tracker" });
    assert.deepEqual([bug.log, bug.status], [undefined, "todo"]);
    await assert.rejects(store.logTask(id, bug.id, { add: "- 2027-01-01 done" }), /not a tracker/);
  }, { types: ["task", "tracker"] });
});

test("a log adds one line, a second send adds none, and it can be changed and taken back", () => garden(async ({ store, id, rain }) => {
  const card = await rain({ body: "The gauge is on the fence.\n" }), log = (change) => store.mutate(() => store.logTask(id, card.id, change)), line = "- 2027-01-01 07:12 4.5 mm";
  const one = await log({ add: line });
  assert.equal(one.body, `The gauge is on the fence.\n\n${line}\n`);
  assert.equal(one.status, "");
  assert.equal((await log({ add: line })).revision, one.revision, "the same entry writes no new version");
  const two = await log({ remove: line, add: "- 2027-01-01 07:12 5 mm, more came" });
  assert.match(two.body, /^- 2027-01-01 07:12 5 mm, more came$/m);
  await assert.rejects(log({ remove: line }), (error) => error.status === 409);
  await assert.rejects(log({ add: "- 2027-01-01 much" }), (error) => error.status === 400);
  assert.equal((await log({ remove: "- 2027-01-01 07:12 5 mm, more came" })).body.trim(), "The gauge is on the fence.");
  const task = await store.createTask(id, { title: "Dig", type: "task" });
  await assert.rejects(store.logTask(id, task.id, { add: line }), /not a tracker/);
}));

test("two logs at one time both stay, and a change from another program during a log stays too", () => garden(async ({ store, id, rain, file }) => {
  const card = await rain(), log = (add) => store.mutate(() => store.logTask(id, card.id, { add }));
  await Promise.all([1, 2, 3].map((n) => log(`- 2027-01-0${n} ${n} mm`)));
  const update = store.updateTask;
  let once = true;
  store.updateTask = async function (...given) {
    if (once) { once = false; await fs.appendFile(file(card), "- 2027-01-04 9 mm\n"); this.cache.clear(); }
    return update.apply(this, given);
  };
  const last = await log("- 2027-01-05 5 mm");
  assert.deepEqual(last.body.trim().split("\n"), ["- 2027-01-01 1 mm", "- 2027-01-02 2 mm", "- 2027-01-03 3 mm", "- 2027-01-04 9 mm", "- 2027-01-05 5 mm"]);
}));

test("the page sends a log to an address of the card", () => garden(async ({ store, id, rain }) => {
  const card = await rain(), server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const send = (body, one = card.id) => fetch(`http://127.0.0.1:${server.address().port}/api/projects/${id}/tasks/${one}/log`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const answer = await send({ add: "- 2027-01-01 07:12 4.5 mm" });
    assert.equal(answer.status, 200);
    assert.equal((await answer.json()).body, "- 2027-01-01 07:12 4.5 mm\n");
    assert.deepEqual([(await send({ add: "x" })).status, (await send({ add: "- 2027-01-01 1 mm" }, "t-gone")).status], [400, 404]);
  } finally { await new Promise((resolve) => server.close(resolve)); }
}));

test("two devices fill two meals of one day, and both stay", () => garden(async ({ store, id, file }) => {
  const plan = await store.mutate(() => store.createTask(id, { title: "Meal plan", type: "tracker", log: ["Breakfast: text", "Lunch: text", "Dinner: text"], show: "week", body: "Our plan.\n" }));
  const set = (...cells) => store.mutate(() => store.logTask(id, plan.id, { set: cells })), day = "2027-01-04";
  await Promise.all([set({ day, field: "Lunch", to: "Rice, beans" }), set({ day, field: "Dinner", to: "[[Bean chilli]]" })]);
  assert.match(await fs.readFile(file(plan), "utf8"), /\nOur plan\.\n\n- 2027-01-04 Lunch: Rice, beans, Dinner: \[\[Bean chilli\]\]\n$/);
  await assert.rejects(set({ day, field: "Lunch", from: "Soup", to: "Fish" }), (error) => error.status === 409);
  await assert.rejects(set({ day, field: "Snack", to: "Fish" }), (error) => error.status === 400);
  const log = (add) => store.mutate(() => store.logTask(id, plan.id, { add }));
  assert.match((await log("- 2027-01-05 Lunch: Soup, bread")).body, /\n- 2027-01-05 Lunch: Soup, bread\n$/);
}));
