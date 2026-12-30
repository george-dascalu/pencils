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
  assert.equal(await takeInbox(store, "p-garden01"), 2);
  assert.equal(read(memory, NOTE), "---\ncolour: red\n---\n# Inbox\n");
  assert.deepEqual((await cards(store)).map(({ title, key }) => [title, key]).sort(), [["Buy soil", "GARD-1"], ["Call Ada", "GARD-2"]]);
  memory.put(NOTE, "# Inbox\n- 2026-12-30 14:05 Buy soil\n");
  await takeInbox(store, "p-garden01");
  assert.deepEqual([(await cards(store)).length, read(memory, NOTE)], [2, "# Inbox\n"]);
  assert.equal(await takeInbox(store, "p-garden01"), 0);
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

test("a line that the project refuses stays in the note", async () => {
  const memory = garden("Buy soil\n"), store = open(memory);
  await assert.rejects(() => takeInbox(store, "p-other001"));
  assert.equal(read(memory, NOTE), "Buy soil\n");
});
