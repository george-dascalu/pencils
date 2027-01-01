// Two devices edit with no connection, and then Sync joins the notes as text. No card, comment or text goes away, no
// note stays wrong and no project is locked.
import { test } from "node:test";
import assert from "node:assert/strict";
import diff from "fast-diff";
import * as desktop from "../dist/test-host.mjs";
import * as mobile from "../dist/test-host.mjs?phone"; // its own copy of the code, because one copy knows one vault

const { makeStore, memoryVault } = desktop;

const P = "Pencils/Projects/p-garden01", at = (id) => `${P}/tasks/${id}.md`;
const card = (id, title, number, more = "") => `---\nid: ${id}\nkind: task\nproject: p-garden01\ntitle: ${title}\ntype: task\nstatus: todo\npriority: medium\nparent: null\nassignee: Ada\ndue: null\ntags: []\ncreated: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\naliases:\n  - GARD-${number}\n  - ${title}\nassignee_id: m-ada00001\nnumber: ${number}\nkey: GARD-${number}\n${more}---\nFirst line.\n\nMiddle line.\n\nLast line.\n`;
const garden = () => memoryVault({
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\npeople:\n  - id: m-ada00001\n    name: Ada\n  - id: m-bob00001\n    name: Bob\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\npeople:\n  - m-ada00001\n  - m-bob00001\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 3\ntasks:\n  t-one00001: 1\n  t-two00001: 2\n---\nTask number registry.\n",
  [at("t-one00001")]: card("t-one00001", "Dig", 1), [at("t-two00001")]: card("t-two00001", "Plant", 2),
});
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const ask = async (store, method, url, body) => { const answer = await (store instanceof mobile.Store ? mobile : desktop).dispatch(store, { method, url: `/api/projects/p-garden01${url}`, body: body && JSON.stringify(body) }); return { ...answer, data: JSON.parse(answer.body) }; };
const cards = async (store) => { const { tasks, warnings } = (await ask(store, "GET", "")).data; assert.deepEqual(warnings, []); return Object.fromEntries(tasks.map((one) => [one.id, one])); };
const change = async (store, id, fields) => { const { data } = await ask(store, "GET", `/tasks/${id}`), answer = await ask(store, "PATCH", `/tasks/${id}`, { ...fields, revision: data.revision }); assert.equal(answer.status, 200, answer.body); return answer.data; };

// As the text merge of Sync: each edit has its place in the old text, and both are done. Two edits of one place give both texts.
function merged(old, mine, theirs) {
  const edits = [mine, theirs].flatMap((text) => {
    let place = 0;
    const found = [];
    for (const [kind, part] of diff(old, text)) {
      if (kind === diff.INSERT) found.push({ place, add: part, drop: 0 });
      else { if (kind === diff.DELETE) found.push({ place, add: "", drop: part.length }); place += part.length; }
    }
    return found;
  }).sort((a, b) => a.place - b.place);
  let text = "", done = 0;
  for (const { place, add, drop } of edits) {
    if (place > done) { text += old.slice(done, place); done = place; }
    text += add;
    done = Math.max(done, place + drop);
  }
  return text + old.slice(done);
}
// Two devices with the same notes. sync() gives both the same notes again, and then the home device does its work.
async function devices(base = garden()) {
  let old = base;
  const side = (home) => { const memory = base.copy(); return { memory, store: (home ? desktop : mobile).makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home }) }; };
  const desk = side(true), phone = side(false), both = [desk, phone], shown = (memory) => [...memory.files.keys()].filter((path) => /^Pencils\/[^.]/.test(path));
  const carry = () => {
    for (const path of new Set(both.flatMap(({ memory }) => shown(memory)))) {
      const [before, mine, theirs] = [old, desk.memory, phone.memory].map((memory) => read(memory, path));
      if (mine === theirs) continue;
      const now = mine === before ? theirs : theirs === before ? mine : before === undefined ? mine : merged(before, mine, theirs);
      for (const { memory, store } of both) if (read(memory, path) !== now) { if (now === undefined) memory.files.delete(path); else memory.put(path, now); store.changed(`/${path}`); }
    }
    old = desk.memory.copy();
  };
  for (const { store } of both) await cards(store);
  return { desk, phone, carry, async sync() { carry(); await desk.store.tidy(); carry(); for (const { store } of both) await cards(store); assert.deepEqual(await cards(desk.store), await cards(phone.store)); } };
}

for (const earlier of [[], [{ id: "c-old", author: "Ada", text: "From before", created: "2026-12-29T10:00:00.000Z" }]]) test(`two fields, two paragraphs and two new comments of one card${earlier.length ? " with a comment" : ""}: both edits stay`, async () => {
  const base = garden();
  if (earlier.length) await change(makeStore({ adapter: base.adapter, vault: base.vault }, "Pencils", { home: true }), "t-one00001", { comments: earlier });
  const { desk, phone, sync } = await devices(base), comment = (id, text) => [...earlier, { id, author: "Ada", text, created: "2026-12-30T10:00:00.000Z" }];
  await change(desk.store, "t-one00001", { priority: "high", comments: comment("c-desk", "From the desk") });
  await change(phone.store, "t-one00001", { due: "2027-01-05", tags: ["bed"], comments: comment("c-phone", "From the phone") });
  await change(desk.store, "t-two00001", { body: "First line, longer.\n\nMiddle line.\n\nLast line.\n" });
  await change(phone.store, "t-two00001", { body: "First line.\n\nMiddle line.\n\nLast line, longer.\n" });
  await sync();
  const { "t-one00001": one, "t-two00001": two } = await cards(phone.store);
  assert.deepEqual([one.priority, one.due, one.tags], ["high", "2027-01-05", ["bed"]]);
  assert.deepEqual(one.comments.map(({ id, text }) => [id, text]).sort(), [["c-desk", "From the desk"], ...earlier.map(({ id, text }) => [id, text]), ["c-phone", "From the phone"]].sort());
  assert.equal(two.body, "First line, longer.\n\nMiddle line.\n\nLast line, longer.\n");
  assert.match(one.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  await change(phone.store, "t-one00001", { status: "done" }); // the card is not locked
});

test("a different value for the same field gives a correct card, and its other edits stay", async () => {
  for (const [field, mine, theirs] of [["priority", "high", "low"], ["status", "in-progress", "review"], ["due", "2027-01-05", "2027-02-11"], ["type", "bug", "epic"], ["tags", ["north"], ["south"]]]) {
    const { desk, phone, sync } = await devices();
    await change(desk.store, "t-one00001", { [field]: mine, estimate: 5 });
    await change(phone.store, "t-one00001", { [field]: theirs, body: "First line.\n\nMiddle line.\n\nLast line.\n\nFrom the phone.\n" });
    await sync();
    const one = (await cards(phone.store))["t-one00001"];
    assert.deepEqual([one.estimate, one.body.includes("From the phone.")], [5, true], field);
    await change(desk.store, "t-one00001", { [field]: mine });
  }
});

test("new cards of both devices get two numbers, and a deleted card stays deleted", async () => {
  const { desk, phone, sync } = await devices();
  const [a, b] = await Promise.all([desk, phone].map(({ store }) => ask(store, "POST", "/tasks", { title: "Water" })));
  assert.equal(a.data.number, b.data.number);
  const { revision } = (await cards(phone.store))["t-two00001"];
  assert.equal((await ask(phone.store, "DELETE", "/tasks/t-two00001", { revision })).status, 200);
  await sync();
  const now = await cards(desk.store);
  assert.deepEqual(Object.values(now).map(({ number }) => number).sort(), [1, 3, 4]);
});

test("settings that both devices change do not lock the project", async () => {
  const { desk, phone, sync } = await devices(), edit = async (store, change) => { const { data } = await ask(store, "GET", ""); assert.equal((await ask(store, "PATCH", "", { ...change(data.project), revision: data.project.revision })).status, 200); };
  await edit(desk.store, () => ({ title: "Garden north", schema: { statuses: ["todo", "doing", "done"], done: ["done"], types: ["task", "bug", "epic"] } }));
  await edit(phone.store, () => ({ people: ["m-ada00001"], schema: { statuses: ["todo", "blocked", "done"], done: ["done"], types: ["task", "bug", "epic"] } }));
  await sync();
  assert.equal((await ask(phone.store, "GET", "")).data.project.people.join(), "m-ada00001");
  assert.equal([...desk.memory.files.keys()].filter((path) => /\.pencils\/old\/\d+-p-garden01-project\.md$/.test(path)).length, 1, "the text before the correction");
  assert.equal((await ask(phone.store, "POST", "/tasks", { title: "After" })).status, 201);
});

test("an edit in Obsidian: the names for links, the person and the next card of a repeat follow it", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), path = at("t-one00001");
  await change(store, "t-one00001", { due: "2026-12-30", recurrence: { unit: "week", interval: 1 } });
  const outside = async (edit) => { memory.put(path, edit(read(memory, path))); store.changed(`/${path}`); await store.tidy(); return read(memory, path); };
  await cards(store);
  assert.match(await outside((text) => text.replace("title: Dig", "title: Dig the bed").replace(/^assignee: .*$/m, "assignee: Bob")), /assignee_id: m-bob00001/);
  assert.match(read(memory, path), /aliases:\n(  - .*\n)*  - Dig the bed\n/);
  assert.equal(Object.keys(await cards(store)).length, 2);
  assert.match(await outside((text) => text.replace("status: todo", "status: done")), /recurrence_next: t-/);
  const all = Object.values(await cards(store)), next = all.find(({ title, status }) => title === "Dig the bed" && status !== "done");
  assert.deepEqual([all.length, next.due], [3, "2027-01-06"]);
  const before = read(memory, path);
  assert.equal(await outside((text) => `${text}One more line.\n`), `${before}One more line.\n`, "a new text changes nothing else");
});

test("a change that came while Obsidian was closed, or just before it closed, gets its correction at the next start", async () => {
  const memory = garden(), path = at("t-one00001"), start = async () => {
    const store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), index = desktop.indexFile(store, memory.adapter, ".obsidian/plugins/pencils/index.json");
    await index.load();
    return { store, index };
  };
  const one = await start();
  await cards(one.store);
  await one.index.save();
  memory.put(path, read(memory, path).replace("priority: medium", "priority: mediumhigh"));
  const two = await start(); // it reads the note, and it stops before it corrects the note
  assert.equal((await ask(two.store, "GET", "")).data.warnings.length, 1);
  await two.index.save();
  const three = await start();
  await three.store.tidy(true);
  assert.equal((await cards(three.store))["t-one00001"].priority, "medium");
});

test("two wrong properties do not take a correct edit away", async () => {
  const { desk, phone, sync } = await devices();
  await change(desk.store, "t-one00001", { status: "in-progress", priority: "high" });
  await change(phone.store, "t-one00001", { status: "review", priority: "low", title: "Dig the bed", due: "2027-01-05", start: "2027-01-05", start_time: "10:00", due_time: "11:00" });
  await sync();
  const one = (await cards(phone.store))["t-one00001"];
  assert.deepEqual([one.title, one.due, one.start_time, one.due_time], ["Dig the bed", "2027-01-05", "10:00", "11:00"]);
});

test("an unknown person in a merged note does not stop its correction", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), path = at("t-one00001");
  await cards(store);
  memory.put(path, read(memory, path).replace("priority: medium", "priority: highlow").replace("assignee: Ada", "assignee: Eve")); store.changed(`/${path}`);
  await store.tidy();
  assert.equal((await cards(store))["t-one00001"].priority, "medium");
  assert.match(read(memory, path), /^assignee: Eve$/m, "the store refuses this name, so the note keeps it");
});

test("a wrong colour of the organisation and a wrong project key get their last correct value", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true });
  await cards(store);
  for (const [path, from, to] of [["Pencils/Organisations/o-default.md", '"#66856f"', '"#aa1122bb3344"'], [`${P}/project.md`, "key: GARD", "key: garden beds"], [`${P}/project.md`, "organisation: o-default", "organisation: o-defaulto-other"]]) {
    memory.put(path, read(memory, path).replace(from, to)); store.changed(`/${path}`);
    await store.tidy();
    assert.ok(read(memory, path).includes(from), from);
  }
  assert.equal(Object.keys(await cards(store)).length, 2);
});

test("a property with a space or an accent in its name stays when the one above it is wrong", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), path = at("t-one00001");
  await cards(store);
  memory.put(path, read(memory, path).replace("assignee: Ada", 'assignee: "Ada""Bob"\nReading list: Soil\nÉtat: neuf\n"Two: parts": yes')); store.changed(`/${path}`);
  await store.tidy();
  assert.match(read(memory, path), /Reading list: Soil\nÉtat: neuf\n"Two: parts": yes\n/);
  assert.equal((await cards(store))["t-one00001"].assignee, "Ada");
});

test("a note that nobody can correct stays as it is", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), path = at("t-one00001");
  await cards(store);
  const wrong = read(memory, path).replace("---\nFirst", "First"); // the properties have no end
  memory.put(path, wrong); store.changed(`/${path}`);
  await store.tidy();
  assert.equal(read(memory, path), wrong);
});

test("Sync brings a card before the status that it needs: the home device waits for the settings of the project", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), path = at("t-one00001"), project = `${P}/project.md`;
  store.patience = 60_000;
  await store.tidy(true);
  const outside = async (path, edit) => { memory.put(path, edit(read(memory, path))); store.changed(`/${path}`); await store.tidy(); };
  await outside(path, (text) => text.replace("status: todo", "status: blocked"));
  assert.match(read(memory, path), /status: blocked/);
  await outside(path, (text) => text.replace("title: Dig", "title: Dig deep"));
  await outside(project, (text) => text.replace("color:", `schema:\n  statuses: [todo, blocked, done]\n  done: [done]\n  types: [task, bug, epic]\ncolor:`));
  const one = (await cards(store))["t-one00001"];
  assert.deepEqual([one.status, one.title, store.before.size], ["blocked", "Dig deep", 0]);
  await outside(project, (text) => text.replace("organisation: o-default", "organisation: o-later"));
  assert.match(read(memory, project), /organisation: o-later/);
  assert.equal(store.before.size, 1, "a later look finds it");
  store.patience = 0; // the time is over, and it did not come
  await store.tidy();
  assert.deepEqual([/organisation: o-default/.test(read(memory, project)), store.before.size], [true, 0]);
});

test("a wrong value that needs no other note gets its correction at once", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true }), path = at("t-one00001");
  store.patience = 60_000;
  await store.tidy(true);
  memory.put(path, read(memory, path).replace("priority: medium", "priority: highlow")); store.changed(`/${path}`);
  await store.tidy();
  assert.match(read(memory, path), /priority: medium/);
});

test("a note with the same line two times gets its repair, also if no value is wrong", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk", person: "Ada" }), file = at("t-one00001"), text = read(memory, file);
  await cards(store);
  memory.put(file, text.replace("due: null\n", "due: null\ndue: null\n"));
  store.changed(`/${file}`);
  await ask(store, "GET", "");
  await store.tidy();
  await cards(store);
  assert.equal(read(memory, file).match(/^due:/gm).length, 1);
});

test("the home device corrects a note when a merge damages the line after its properties", async () => {
  const memory = garden(), store = makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true, device: "desk", person: "Ada" }), file = `${P}/project.md`, text = read(memory, file);
  await cards(store);
  for (const end of ["841---", "17Z---", ".5---"]) {
    memory.put(file, text.replace(/\n---\n$/, `\nupdated: 2027-01-01T19:17:02.80Z\n${end}\n`));
    store.changed(`/${file}`);
    assert.equal((await ask(store, "GET", "")).status, 422);
    await store.tidy();
    await cards(store);
  }
  const ruled = at("t-one00001"), lines = "First line.\n\n---\n\nLast line.\n";
  memory.put(ruled, read(memory, ruled).replace(/\n---\n[\s\S]*$/, `\n841---\n${lines}`));
  store.changed(`/${ruled}`);
  await ask(store, "GET", "");
  await store.tidy();
  assert.ok(read(memory, ruled).endsWith(`\n---\n${lines}`), "a line in the text is not the end of the properties");
  const body = read(memory, file).replace(/\n---\n$/, "\n---\nLines: 5---\n17---\n");
  memory.put(file, body);
  store.changed(`/${file}`);
  await store.tidy();
  assert.equal(read(memory, file), body, "a line of the text is no end of the properties");
});
