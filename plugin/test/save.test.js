// A save in Obsidian: what it writes, what it does not write, and what a stop leaves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore, indexFile, dispatch, memoryVault } from "../dist/test-host.mjs";

const P = "Pencils/Projects/p-garden01", INDEX = ".obsidian/plugins/pencils/index.json";
const card = (id, title, more = "") => `---\n# My own remark\nid: ${id}\nkind: task\nproject: p-garden01\ntitle: ${title}\ntype: task\nstatus: todo\npriority: medium\nmine: [ 1, 2 ] # and a second one\nparent: null\ndue: null\nassignee_id: null\n${more}created: 2026-12-01T10:00:00.000Z\nupdated: 2026-12-01T10:00:00.000Z\n---\nThe text of ${title}.\n`;
const garden = (more = {}) => ({
  "Notes/Mine.md": "A note of the owner",
  "Pencils/Organisations/o-default.md": "---\nid: o-default\nkind: organisation\ntitle: Ours\ncolor: \"#66856f\"\npeople:\n  - id: m-ada00001\n    name: Ada\n---\n",
  [`${P}/project.md`]: "---\nid: p-garden01\nkind: project\nkey: GARD\norganisation: o-default\ntitle: Garden\ncolor: \"#587563\"\npeople:\n  - m-ada00001\n---\n",
  [`${P}/identity.md`]: "---\nkind: task-identities\nproject: p-garden01\nnext: 3\ntasks:\n  t-one00001: 1\n  t-two00001: 2\n---\nTask number registry.\n",
  [`${P}/tasks/t-one00001.md`]: card("t-one00001", "Dig", "number: 1\nkey: GARD-1\naliases:\n  - GARD-1\n  - Dig\n"),
  [`${P}/tasks/t-two00001.md`]: card("t-two00001", "Plant", "number: 2\nkey: GARD-2\naliases:\n  - GARD-2\n  - Plant\n"),
  ...more,
});
const open = (memory, options) => makeStore({ adapter: memory.adapter, vault: memory.vault }, "Pencils", options);
const ask = async (store, method, url, body) => { const answer = await dispatch(store, { method, url: `/api/projects/p-garden01${url}`, body: body && JSON.stringify(body) }); return { ...answer, data: JSON.parse(answer.body) }; };
const read = (memory, path) => { const data = memory.files.get(path)?.text; return data instanceof ArrayBuffer ? Buffer.from(data).toString() : data; };
const text = (memory, path) => read(memory, `${P}/${path}`);
const shown = (memory) => [...memory.files.keys()].filter((path) => !path.split("/").some((part) => part.startsWith("."))).sort();
const lines = (before, after) => after.split("\n").filter((line) => !before.split("\n").includes(line));

test("a save changes only its lines of the note, also for a card from the index", async () => {
  const memory = memoryVault(garden()), first = open(memory), index = indexFile(first, memory.adapter, INDEX);
  await first.snapshot("p-garden01");
  await index.save();
  const store = open(memory), again = indexFile(store, memory.adapter, INDEX), before = text(memory, "tasks/t-one00001.md"), other = text(memory, "tasks/t-two00001.md"), all = shown(memory);
  assert.ok(await again.load() > 3);
  const { data: { tasks } } = await ask(store, "GET", ""), { revision } = tasks.find(({ id }) => id === "t-one00001");
  const { status, data } = await ask(store, "PATCH", "/tasks/t-one00001", { priority: "high", revision });
  assert.deepEqual([status, data.priority], [200, "high"]);
  const after = text(memory, "tasks/t-one00001.md");
  assert.deepEqual(lines(before, after).map((line) => line.split(":")[0]), ["priority", "updated"]);
  assert.equal(text(memory, "tasks/t-two00001.md"), other);
  assert.deepEqual(shown(memory), all); // no temporary file, no history and no backup that Obsidian or Sync could see
  assert.deepEqual([...memory.files.keys()].filter((path) => /^Pencils\/\.(?!pencils\/versions\/)/.test(path)), []); // and no hidden file stays, without the log of the versions
});

test("a save does not write over a change that Obsidian did not see yet", async () => {
  const memory = memoryVault(garden()), store = open(memory), path = `${P}/tasks/t-one00001.md`;
  const { data: { tasks } } = await ask(store, "GET", ""), { revision } = tasks.find(({ id }) => id === "t-one00001");
  const other = card("t-one00001", "Dig deep", "number: 1\nkey: GARD-1\n");
  memory.putLate(path, other);
  assert.equal((await ask(store, "PATCH", "/tasks/t-one00001", { priority: "high", revision })).status, 409);
  assert.equal(memory.files.get(path).text, other);
});

test("a read changes no file, on the home device also", async () => {
  for (const home of [false, true]) {
    const memory = memoryVault(garden({ [`${P}/tasks/t-new00001.md`]: card("t-new00001", "No number") })), before = new Map(memory.files), store = open(memory, { home });
    await ask(store, "GET", ""); await store.list(); await store.listOrganisations();
    assert.deepEqual([...memory.files.keys()], [...before.keys()]);
    for (const [path, { text }] of before) assert.equal(memory.files.get(path).text, text, path);
  }
});

test("a new card on another device has the next number, and the register stays as it is", async () => {
  const memory = memoryVault(garden({ [`${P}/tasks/t-six00001.md`]: card("t-six00001", "From the iPad", "number: 6\nkey: GARD-6\n") })), register = text(memory, "identity.md"), store = open(memory);
  const { status, data } = await ask(store, "POST", "/tasks", { title: "Water", subtasks: [{ title: "Fill the can" }] });
  assert.deepEqual([status, data.key], [201, "GARD-7"]);
  assert.deepEqual((await ask(store, "GET", "")).data.tasks.map(({ key }) => key).sort(), ["GARD-1", "GARD-2", "GARD-6", "GARD-7", "GARD-8"]);
  assert.equal(text(memory, "identity.md"), register);
});

test("the home device puts the numbers in order, and the card that was made later gets the next one", async () => {
  const late = card("t-aaa00001", "Later", "number: 3\nkey: GARD-3\naliases:\n  - GARD-3\n").replace("created: 2026-12-01", "created: 2026-12-02"), early = card("t-bbb00001", "Earlier", "number: 3\nkey: GARD-3\n");
  const memory = memoryVault(garden({ [`${P}/tasks/t-aaa00001.md`]: late, [`${P}/tasks/t-bbb00001.md`]: early })), store = open(memory, { home: true });
  await store.repair();
  const keys = async () => Object.fromEntries((await ask(store, "GET", "")).data.tasks.map(({ title, key }) => [title, key]));
  assert.deepEqual(await keys(), { Dig: "GARD-1", Plant: "GARD-2", Earlier: "GARD-3", Later: "GARD-4" });
  assert.match(text(memory, "identity.md"), /next: 5\n/);
  const before = new Map(memory.files);
  await store.repair(); // nothing is left to do, so no note changes
  for (const [path, { text }] of before) assert.equal(memory.files.get(path)?.text, text, path);
});

test("a damaged register does not stop a project, and the home device makes it again", async () => {
  for (const [name, bad] of [["two cards with one number", (one) => one.replace("t-two00001: 2", "t-two00001: 1")], ["no YAML", () => "---\ntasks: [\n---\n"], ["no list", (one) => one.replace(/tasks:[^]*---\n/, "tasks: 5\n---\n")]]) {
    const start = garden(), memory = memoryVault({ ...start, [`${P}/identity.md`]: bad(start[`${P}/identity.md`]) }), phone = open(memory);
    const made = await ask(phone, "POST", "/tasks", { title: "Water" });
    assert.deepEqual([made.status, made.data.key], [201, "GARD-3"], name);
    const store = open(memory, { home: true });
    await store.repair();
    const { data } = await ask(store, "GET", "");
    assert.deepEqual(data.tasks.map(({ key }) => key).sort(), ["GARD-1", "GARD-2", "GARD-3"], name);
    assert.deepEqual([(await ask(store, "POST", "/tasks", { title: "Weed" })).data.key, data.warnings], ["GARD-4", []], name);
  }
});

test("a wrong project key stops only its own project, and changes no register", async () => {
  const B = "Pencils/Projects/p-beds0001", other = garden(), start = garden({
    [`${B}/project.md`]: other[`${P}/project.md`].replaceAll("p-garden01", "p-beds0001").replace("key: GARD", "key: beds"),
    [`${B}/identity.md`]: `---\nkind: task-identities\nproject: p-beds0001\nnext: 9\ntasks: {}\n---\nTask number registry.\n`,
    [`${B}/tasks/t-bed00001.md`]: card("t-bed00001", "Sow").replaceAll("p-garden01", "p-beds0001"),
    [`${P}/tasks/t-new00001.md`]: card("t-new00001", "From the iPad"),
  }), memory = memoryVault(start), store = open(memory, { home: true });
  await store.tidy(true);
  assert.match(text(memory, "tasks/t-new00001.md"), /^number: 3$/m);
  assert.equal(read(memory, `${B}/identity.md`), start[`${B}/identity.md`]);
  const before = new Map(memory.files);
  await store.tidy();
  assert.deepEqual([...before].filter(([path, { text }]) => memory.files.get(path)?.text !== text && !path.includes("/.pencils/")).map(([path]) => path), [], "nothing starts again");
  memory.put(`${B}/project.md`, read(memory, `${B}/project.md`).replace("key: beds", "key: BEDS")); store.changed(`/${B}/project.md`);
  await store.tidy();
  assert.match(read(memory, `${B}/tasks/t-bed00001.md`), /^key: BEDS-9$/m);
});

test("a stop while a damaged register is made again loses no number", async () => {
  const start = garden(), base = memoryVault({ ...start, [`${P}/identity.md`]: start[`${P}/identity.md`].replace(/next: \d+/, "next: 9").replace("t-two00001: 2", "t-two00001: 1") }), whole = base.copy();
  await open(whole, { home: true }).tidy(true);
  assert.match(text(whole, "identity.md"), /next: 9\n/);
  for (let stop = 1; stop <= whole.writes(); stop++) {
    const memory = base.copy({ stop });
    await open(memory, { home: true }).tidy(true).catch(() => {});
    const last = memory.copy(), store = open(last, { home: true });
    await store.tidy(true);
    assert.match(text(last, "identity.md"), /next: 9\n/, `write ${stop}`);
    assert.deepEqual(await store.journal.issues(), []);
  }
});

test("a new project key goes to the cards of the project at once", async () => {
  const memory = memoryVault(garden()), store = open(memory, { home: true }), { revision } = (await ask(store, "GET", "")).data.project;
  assert.equal((await ask(store, "PATCH", "", { key: "BED", revision })).status, 200);
  assert.deepEqual((await ask(store, "GET", "")).data.tasks.map(({ key }) => key).sort(), ["BED-1", "BED-2"]);
});

test("a new, empty folder takes its first project, on each device", async () => {
  for (const home of [true, false]) {
    const memory = memoryVault({}), store = open(memory, { home });
    await store.tidy(true);
    assert.deepEqual([...memory.files.keys()], [], "a start makes no folder");
    const { status, body } = await dispatch(store, { method: "POST", url: "/api/projects", body: JSON.stringify({ title: "Garden", key: "GARD" }) });
    assert.equal(status, 201, body);
    assert.equal((await dispatch(store, { url: "/api/projects" })).status, 200);
  }
});

test("a new card in a project without a key has no empty name for links", async () => {
  const start = garden(), memory = memoryVault({ ...start, [`${P}/project.md`]: start[`${P}/project.md`].replace("key: GARD\n", "") }), { data } = await ask(open(memory), "POST", "/tasks", { title: "Water" });
  assert.deepEqual(data.aliases, ["Water"]);
});

const PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const jobs = {
  "a change of two fields": async (store, one) => ask(store, "PATCH", "/tasks/t-one00001", { title: "Dig the bed", body: "New text. ".repeat(40), revision: one.revision }),
  "a new card with a subtask": async (store) => ask(store, "POST", "/tasks", { title: "Water", subtasks: [{ title: "Fill the can" }] }),
  "a deleted card": async (store, one) => ask(store, "DELETE", "/tasks/t-one00001", { revision: one.revision }),
  "a done card of a repeat": async (store, one) => ask(store, "PATCH", "/tasks/t-one00001", { due: "2026-12-30", recurrence: { unit: "day", interval: 1 }, status: "done", revision: one.revision }),
  "a new document": async (store) => ask(store, "POST", "/documents", { title: "Plan", body: "# Spring" }),
};
for (const [name, job] of Object.entries(jobs)) for (const home of [false, true]) test(`${name} that stops at any write leaves whole notes, ${home ? "on the home device" : "on another device"}`, async () => {
  const plain = (value) => value.replace(/\b(t|d)-[0-9a-f]{8}(-[0-9a-f-]+)?\b/g, "new").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time");
  const base = memoryVault(garden()), notes = (memory) => shown(memory).map((path) => plain(`${path}\n${read(memory, path)}`)).sort().join("\n\n");
  const one = (await ask(open(base), "GET", "")).data.tasks.find(({ id }) => id === "t-one00001"), before = notes(base);
  const whole = base.copy(), done = await job(open(whole, { home }), one), after = notes(whole), count = whole.writes();
  assert.ok(done.status < 300 && before !== after && count > 8, JSON.stringify([done.status, count]));
  for (let stop = 1; stop <= count; stop++) {
    const memory = base.copy({ stop });
    await job(open(memory, { home }), one).catch(() => {});
    // The repair can stop too, at each of its writes.
    for (let again = 1, end = false; !end; again++) {
      const next = memory.copy({ stop: again });
      await open(next, { home }).init().catch(() => {});
      end = next.writes() < again;
      const last = next.copy(), store = open(last, { home }), { data } = await ask(store, "GET", "");
      const place = `write ${stop} of ${count}, then write ${again} of the repair`;
      assert.ok([before, after].includes(notes(last)), `${place}: ${notes(last)}`);
      assert.deepEqual([data.warnings, await store.journal.issues(), [...last.files.keys()].filter((path) => path.endsWith(".tmp"))], [[], [], []], place);
      if (end) assert.equal((await ask(store, "POST", "/tasks", { title: "After the stop" })).status, 201, place);
    }
  }
});

test("a picture goes into the project, and the page gets it again", async () => {
  const memory = memoryVault(garden()), store = open(memory), { status, data } = await ask(store, "POST", "/attachments", { name: "dot.png", data: PICTURE });
  assert.equal(status, 201);
  const answer = await dispatch(store, { url: data.url });
  assert.deepEqual([answer.type, Buffer.from(answer.body).toString("base64")], ["image/png", PICTURE]);
});

test("the home device finds a card that needs a number, and nothing after it gave one", async () => {
  const path = `${P}/tasks/t-new00001.md`, memory = memoryVault(garden()), store = open(memory, { home: true });
  await ask(store, "GET", "");
  await store.repair();
  assert.equal(await store.untidy(), false);
  await memory.adapter.write(path, card("t-new00001", "From the iPad", "number: 2\nkey: GARD-2\n")); // the number of another card
  store.changed(`/${path}`);
  assert.equal(await store.untidy(), true);
  await store.repair();
  assert.equal(await store.untidy(), false);
  assert.match(read(memory, path), /^number: 3$/m);
  assert.match(text(memory, "tasks/t-two00001.md"), /^number: 2$/m);
});

test("a folder that a Pencils server uses opens for no device, and nothing changes there", async () => {
  const memory = memoryVault(garden({ "Pencils/.pencils/writer.lock": "1234" })), before = [...memory.files.keys()], store = open(memory, { home: true });
  await assert.rejects(() => store.snapshot("p-garden01"), { status: 423, message: /server uses this folder/ });
  assert.deepEqual([...memory.files.keys()], before);
});

test("with files of a newer version, a device changes no file: at its start, in its trash and for each request", async () => {
  const whole = memoryVault(garden()), first = open(whole, { home: true });
  await ask(first, "PATCH", "/tasks/t-one00001", { status: "done", revision: (await ask(first, "GET", "/tasks/t-one00001")).data.revision });
  let stopped; // a save that did not end: its repair is work for the newer version too
  for (let at = 1; !stopped; at++) {
    const memory = whole.copy({ stop: at }), store = open(memory);
    await ask(store, "POST", "/documents", { title: "Notes", body: "" }).catch(() => {});
    if ([...memory.files.keys()].some((path) => /\/journal\/.*\.json$/.test(path))) stopped = memory;
  }
  const old = "Pencils/.trash/old", memory = stopped.copy(), all = () => JSON.stringify([...memory.files.keys()].map((path) => [path, read(memory, path)]));
  memory.put(old, "---\nid: t-old00001\nkind: task\nproject: p-garden01\ntitle: Old\n---\n");
  const before = all(), store = open(memory, { home: true, readOnly: true });
  await store.settleAll();
  await store.tidy(true).catch(() => {});
  await store.purgeTrash(Date.now() + 365 * 86_400_000);
  const { data: card } = await ask(store, "GET", "/tasks/t-one00001");
  assert.equal(card.status, "done");
  for (const [method, url, body] of [["PATCH", "/tasks/t-one00001", { status: "todo", revision: card.revision }], ["DELETE", `/tasks/t-one00001?revision=${card.revision}`], ["POST", "/tasks", { title: "New" }], ["POST", "/documents", { title: "New", body: "" }],
    ["POST", "/boards", { title: "New" }], ["POST", "/attachments", { name: "a.png", data: "iVBORw0KGgo=" }]]) assert.equal((await ask(store, method, url, body)).status, 403, `${method} ${url}`);
  assert.equal(all(), before);
  assert.equal(memory.writes(), 0);
  store.readOnly = false; // the plugin has the newer version now
  assert.equal((await ask(store, "PATCH", "/tasks/t-one00001", { status: "todo", revision: card.revision })).status, 200);
  assert.equal([...memory.files.keys()].some((path) => /\/journal\/.*\.json$/.test(path)), false, "the repair of the stopped save");
});
