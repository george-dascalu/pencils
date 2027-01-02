// The inbox note: which lines become cards, and that no line goes away without its card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore, dispatch, memoryVault, inboxLines, takeInbox } from "../dist/test-host.mjs";

const P = "Pencils/Projects/p-garden01", NOTE = "Pencils/Inbox.md";
const garden = (text) => memoryVault({
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 1\ntasks: {}\n---\nTask number registry.\n",
  [NOTE]: text,
});
const open = (memory) => makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", { home: true });
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const cards = async (store) => JSON.parse((await dispatch(store, { url: "/api/projects/p-garden01" })).body).tasks;

test("the lines of the note", () => {
  const { cards, rest } = inboxLines(["# To sort", "", "Buy soil", "- Call Ada", "* [ ] Water the bed", "3. Weed", "- [x] Done already", "---", "2026-12-30 14:05 From the phone", "- 2026-12-30T14:05:09Z, from a shortcut", "- With a text", "\tFirst line", "  - second", "", "  after an empty line", "", "- [x] Done too", "  with a text", "14 seeds"].join("\r\n"));
  assert.deepEqual(cards.map(({ title, body }) => [title, body]), [["Buy soil", ""], ["Call Ada", ""], ["Water the bed", ""], ["Weed", ""], ["From the phone", "2026-12-30 14:05"], ["from a shortcut", "2026-12-30T14:05:09Z"], ["With a text", "First line\n- second\n\nafter an empty line"], ["14 seeds", ""]]);
  assert.deepEqual(cards.map(({ creation_request }) => !!creation_request), [false, false, false, false, true, true, false, false]);
  assert.equal(rest, "# To sort\n\n- [x] Done already\n---\n\n- [x] Done too\n  with a text");
  const times = "2026-12-30 10:00:00\n- 2026-12-30 10:00\n2026-12-30T10:00:00.000Z";
  assert.deepEqual(inboxLines(times), { cards: [], rest: times }, "a shortcut with an empty text");
  assert.deepEqual(inboxLines("2026-12-30 10:00: 2 bags of soil").cards.map(({ title }) => title), ["2 bags of soil"]);
  const [long] = inboxLines("a".repeat(400)).cards;
  assert.deepEqual([long.title.length, long.body.length], [300, 400]);
});

test("the lines become cards and leave the note, and a line that Sync brings back makes no second card", async () => {
  const text = "---\ncolour: red\n---\n# Inbox\n- 2026-12-30 14:05 Buy soil\n- Call Ada\n", memory = garden(text), store = open(memory);
  assert.deepEqual(await takeInbox(store, "p-garden01"), { cards: 2, entries: 0 });
  assert.equal(read(memory, NOTE), "---\ncolour: red\n---\n# Inbox\n");
  assert.deepEqual((await cards(store)).map(({ title, key }) => [title, key]).sort(), [["Buy soil", "GARD-1"], ["Call Ada", "GARD-2"]]);
  memory.put(NOTE, "# Inbox\n- 2026-12-30 14:05 Buy soil\n");
  await takeInbox(store, "p-garden01");
  assert.deepEqual([(await cards(store)).length, read(memory, NOTE)], [2, "# Inbox\n"]);
  assert.deepEqual(await takeInbox(store, "p-garden01"), { cards: 0, entries: 0 });
});

test("a line names its project, its type, a date and a time, and the day counts from the time of the line", async () => {
  const memory = garden("- 2026-12-30 14:05 HOUS bug: Fix the door tomorrow 14:00-15:30 #tools\n- House: Paint the wall on 3 January\n\tin white\n- GARD: Weed\n- Secret: Sleep\n- Old: Dust\n- Docs: Read\n- Water the bed today\n");
  const note = (id, key, title, more = "") => `---\nid: ${id}\nkind: project\nkey: ${key}\norganisation: o-default\ntitle: ${title}\ncolor: "#587563"\n${more}---\n`, registry = (id) => `---\nkind: task-identities\nproject: ${id}\nnext: 1\ntasks: {}\n---\nTask number registry.\n`;
  for (const [id, ...more] of [["p-house001", "HOUS", "House"], ["p-secret01", "SEC", "Secret", "personal: ada\n"], ["p-old00001", "OLD", "Old", "archived: true\n"], ["p-docs0001", "DOCS", "Docs", "schema:\n  views_off: [list, tree, table, kanban, calendar, timeline, capacity]\n"]]) {
    memory.put(`Pencils/Projects/${id}/project.md`, note(id, ...more));
    memory.put(`Pencils/Projects/${id}/identity.md`, registry(id));
  }
  const store = open(memory);
  assert.deepEqual(await takeInbox(store, "p-garden01", new Date(2027, 0, 1, 9)), { cards: 7, entries: 0 });
  const of = async (id) => (await store.children(id, "tasks")).items.map(({ title, type, start = null, start_time = null, due, due_time = null, tags, body }) => [title, type, start, start_time, due, due_time, tags.join(), body]).sort();
  assert.deepEqual(await of("p-house001"), [["Fix the door", "bug", "2026-12-31", "14:00", "2026-12-31", "15:30", "tools", "2026-12-30 14:05"], ["Paint the wall", "task", null, null, "2027-01-03", null, "", "in white"]]);
  assert.deepEqual((await of("p-garden01")).map(([title, , , , due]) => [title, due]), [["Docs: Read", null], ["Old: Dust", null], ["Secret: Sleep", null], ["Water the bed", "2027-01-01"], ["Weed", null]], "a personal space, an archived project and one that shows no cards take no line");
  assert.equal(read(memory, NOTE).trim(), "");
});

test("a stop at any write leaves the lines or the cards, and never both or none", async () => {
  const base = garden("Buy soil\nCall Ada\n"), whole = base.copy();
  await takeInbox(open(whole), "p-garden01");
  for (let stop = 1; stop <= whole.writes(); stop++) {
    const memory = base.copy({ stop });
    await takeInbox(open(memory), "p-garden01").catch(() => {});
    const last = memory.copy(), store = open(last);
    await store.init().catch(() => {});
    const lines = read(last, NOTE).split("\n").filter(Boolean).length;
    assert.equal(lines + (await cards(store)).length, 2, `write ${stop}`);
  }
});

// Owner request, 2 January 2027 (F0.25-32): a line with the name of a tracker and its value is an entry, and no line goes away without its card or its entry.
const makeTrackers = async (store, more) => {
  for (const [title, log, body = ""] of [["Cat food", ["Food: g"]], ["Weight 2026", ["Weight: kg"], more]]) await store.mutate(() => store.createTask("p-garden01", { title, type: "tracker", log, show: "total", body }));
};
const entries = async (store) => Object.fromEntries((await cards(store)).filter(({ type }) => type === "tracker").map(({ title, body }) => [title, body.trim().split("\n").filter(Boolean)]));
const titles = async (store) => (await cards(store)).filter(({ type }) => type !== "tracker").map(({ title }) => title).sort();

test("a line with a value goes into its tracker, and each other line is a card", async () => {
  const memory = garden(""), store = open(memory), at = new Date(2027, 0, 1, 9, 30);
  await makeTrackers(store);
  const house = await store.mutate(() => store.createProject({ title: "House", key: "HOUS" })), rain = await store.mutate(() => store.createTask(house.id, { title: "Rain", type: "tracker", log: ["Rain: mm"], show: "total" }));
  memory.put(NOTE, ["- Rain: 5.4 mm 07:00", "- 2026-12-31 18:20 Weight: 71.4 kg", "- 2027-01-01 07:12 Weight: 70.9 kg", "- 2027-01-01 08:00 Weight: 71 kg", "- Cat food: 40 g, all of it", "- Garden cat food: 35 g yesterday", "- Weight: buy a scale", "- Cat food: 50 g", "\tshe wants more", "- Cat food: 60 g tomorrow"].join("\n"));
  assert.deepEqual(await takeInbox(store, "p-garden01", at), { cards: 3, entries: 6 });
  assert.equal((await store.listedTask(house.id, rain.id)).body, "- 2027-01-01 07:00 5.4 mm\n", "a tracker of another project");
  assert.deepEqual(await entries(store), { "Cat food": ["- 2027-01-01 09:30 40 g, all of it", "- 2026-12-31 35 g"], "Weight 2026": ["- 2026-12-31 18:20 71.4 kg"], "Weight 2027": ["- 2027-01-01 07:12 70.9 kg", "- 2027-01-01 08:00 71 kg"] });
  assert.deepEqual(await titles(store), ["Cat food: 50 g", "Cat food: 60 g", "Weight: buy a scale"]);
  assert.equal(read(memory, NOTE), "");
  // Sync brings a line back: with its time it is the same entry. Two equal lines without a time are two: the second one is a card.
  memory.put(NOTE, "- 2026-12-31 18:20 Weight: 71.4 kg\n- Cat food: 45 g\n- Cat food: 45 g\n");
  assert.deepEqual(await takeInbox(store, "p-garden01", at), { cards: 1, entries: 2 });
  assert.deepEqual([(await entries(store))["Weight 2026"].length, (await entries(store))["Cat food"].length, (await titles(store)).filter((one) => one === "Cat food: 45 g").length], [1, 3, 1]);
});

test("two lines that give one entry stay two", async () => {
  const memory = garden(""), store = open(memory);
  await makeTrackers(store);
  const text = ["- 2027-01-02 09:00 Cat food: 30 g yesterday", "- 2027-01-02 19:00 Cat food: 30 g yesterday", "- 2027-01-02 08:00:05 Cat food: 25 g", "- 2027-01-02 08:00:40 Cat food: 25 g", "- 2027-01-02 08:00:40 Cat food: 25 g"].join("\n");
  memory.put(NOTE, text);
  assert.deepEqual(await takeInbox(store, "p-garden01"), { cards: 3, entries: 2 }, "the last line is the one before it");
  assert.deepEqual([(await entries(store))["Cat food"], await titles(store)], [["- 2027-01-01 30 g", "- 2027-01-02 08:00 25 g"], ["Cat food: 25 g", "Cat food: 30 g yesterday"]]);
});

test("a tracker of the new year that a person changed does not stop the note", async () => {
  const memory = garden(""), store = open(memory), at = new Date(2027, 0, 1, 9);
  await makeTrackers(store);
  memory.put(NOTE, "- Weight: 71 kg\n");
  await takeInbox(store, "p-garden01", at);
  const made = (await cards(store)).find(({ title }) => title === "Weight 2027");
  await store.mutate(() => store.updateTask("p-garden01", made.id, { revision: made.revision, title: "Scale", log: ["Height: cm"], body: "" }));
  memory.put(NOTE, "- Buy soil\n- Weight: 72 kg\n");
  assert.deepEqual(await takeInbox(store, "p-garden01", at), { cards: 2, entries: 0 });
  assert.deepEqual([await titles(store), read(memory, NOTE)], [["Buy soil", "Weight: 72 kg"], ""]);
});

test("a tracker that is full gives a card, and the other lines go on", async () => {
  const memory = garden(""), store = open(memory);
  await makeTrackers(store, "x".repeat(199_995));
  memory.put(NOTE, "- 2026-12-31 18:20 Weight: 71.4 kg\n- 2026-12-31 18:30 Cat food: 40 g\n");
  assert.deepEqual(await takeInbox(store, "p-garden01"), { cards: 1, entries: 1 });
  assert.deepEqual([await titles(store), (await entries(store))["Cat food"], read(memory, NOTE)], [["Weight: 71.4 kg"], ["- 2026-12-31 18:30 40 g"], ""]);
});

test("a stop or a failed write at any place leaves each line in the note, in a tracker or in a card, and only one time", async () => {
  const base = garden("");
  await makeTrackers(open(base));
  base.put(NOTE, "- 2026-12-31 18:20 Cat food: 40 g\n- 2027-01-01 07:12 Weight: 70.9 kg\n- Weight: buy a scale\n");
  const before = base.writes(), whole = base.copy();
  await takeInbox(open(whole), "p-garden01");
  assert.ok(whole.writes() > 5, `${before} ${whole.writes()}`);
  for (let at = 1; at <= whole.writes(); at++) for (const kind of ["stop", "fail"]) {
    const memory = base.copy({ [kind]: at });
    await takeInbox(open(memory), "p-garden01").catch(() => {});
    const last = memory.copy(), store = open(last);
    await store.init().catch(() => {});
    const lines = read(last, NOTE).split("\n").filter(Boolean).length, logged = Object.values(await entries(store)).flat().length;
    assert.equal(lines + logged + (await titles(store)).length, 3, `${kind} ${at}: ${lines} lines, ${logged} entries`);
  }
});

test("a line that the project refuses stays in the note", async () => {
  const memory = garden("Buy soil\n"), store = open(memory);
  await assert.rejects(() => takeInbox(store, "p-other001"));
  assert.equal(read(memory, NOTE), "Buy soil\n");
});
