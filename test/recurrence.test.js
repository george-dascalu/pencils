import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { repeatText, validRepeat } from "../public/recurrence-model.js";
import { draftTaskFields, validDraftTask } from "../public/draft-task.js";
import { taskHistoryHTML } from "../public/task-history.js";

test("a repeat rule reads as plain words", () => {
  assert.equal(repeatText({ unit: "week", interval: 1 }), "every week");
  assert.equal(repeatText({ unit: "day", interval: 3 }), "every 3 days");
  assert.equal(repeatText({ unit: "month", interval: 12 }), "every 12 months");
});
test("a rule is a day, week or month and 1 to 365 of them", () => {
  for (const rule of [{ unit: "day", interval: 1 }, { unit: "month", interval: 365 }]) assert.equal(validRepeat(rule), true);
  for (const rule of [null, "weekly", {}, { unit: "year", interval: 1 }, { unit: "day", interval: 0 }, { unit: "day", interval: 366 }, { unit: "day", interval: 1.5 }, { unit: "day", interval: "1" }]) assert.equal(validRepeat(rule), false);
});
test("a board's draft card keeps its rule, and a bad one is refused", () => {
  const draft = draftTaskFields({ title: "Draft", recurrence: { unit: "week", interval: 2 } });
  assert.deepEqual(draft.recurrence, { unit: "week", interval: 2 });
  assert.equal(validDraftTask({ draft }), true);
  assert.equal(validDraftTask({ draft: { ...draft, recurrence: { unit: "year", interval: 1 } } }), false);
});

async function finish(t, input, change = {}, before = null) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-recurrence-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new Store(root);
  await store.init();
  const project = await store.createProject({ title: "Planner" });
  let card = await store.createTask(project.id, { title: "Gym", recurrence: { unit: "week", interval: 1 }, ...input });
  if (before) card = await before(store, project, card);
  const done = await store.updateTask(project.id, card.id, { revision: card.revision, status: "done", ...change });
  const { tasks } = await store.snapshot(project.id);
  return { card, tasks, next: tasks.find((item) => item.id === done.recurrence_next) };
}
test("the next card keeps the title, times, tags, assignee, order and rule, a week later", async (t) => {
  const { next } = await finish(t, { start: "2026-11-04", due: "2026-11-05", start_time: "22:00", due_time: "01:00", tags: ["health"], assignee: "Ada", order: 7, body: "Legs" });
  const { title, start, due, start_time, due_time, tags, assignee, order, body, recurrence, status } = next;
  assert.deepEqual({ title, start, due, start_time, due_time, tags, assignee, order, body: body.trim(), recurrence, status },
    { title: "Gym", start: "2026-11-11", due: "2026-11-12", start_time: "22:00", due_time: "01:00", tags: ["health"], assignee: "Ada", order: 7, body: "Legs", recurrence: { unit: "week", interval: 1 }, status: "backlog" });
});
test("a card with only a start date gets no due date on its next card", async (t) => {
  const { next } = await finish(t, { start: "2026-11-04" });
  assert.equal(next.start, "2026-11-11");
  assert.equal(next.due, null);
});
test("a monthly card at a month's end keeps its length, so it can still become done", async (t) => {
  const { next } = await finish(t, { start: "2027-01-30", due: "2027-01-31", start_time: "22:00", due_time: "01:00", recurrence: { unit: "month", interval: 1 } });
  assert.deepEqual([next.start, next.due], ["2027-02-28", "2027-03-01"]);
  const range = (await finish(t, { start: "2027-01-29", due: "2027-01-31", recurrence: { unit: "month", interval: 1 } })).next;
  assert.deepEqual([range.start, range.due], ["2027-02-28", "2027-03-02"]);
});
test("a board that is gone does not keep a repeating card from done: the next card goes without it", async (t) => {
  const { next } = await finish(t, { due: "2026-11-04" }, {}, async (store, project, card) => {
    const board = await store.createBoard(project.id, { title: "Plan" });
    const linked = await store.updateTask(project.id, card.id, { revision: card.revision, boards: [board.id] });
    await store.removeRecord(project.id, "boards", board.id, board.revision);
    return linked;
  });
  assert.equal(next.due, "2026-11-11");
  assert.deepEqual(next.boards || [], []);
});
test("a card without dates makes no next card", async (t) => {
  assert.equal((await finish(t, {})).tasks.length, 1);
});
test("a description saved together with Done reaches the next card", async (t) => {
  const { next } = await finish(t, { due: "2026-11-04", body: "Old" }, { body: "New" });
  assert.equal(next.body.trim(), "New");
});
test("version history names the rule in plain words", () => {
  const html = taskHistoryHTML([{ revision: "a", title: "Gym", updated: "2026-11-01T10:00:00Z" }], { revision: "b", title: "Gym", updated: "2026-11-02T10:00:00Z", recurrence: { unit: "week", interval: 2 } },
    { esc: String, icon: () => "", state: { config: {} }, label: String, task: () => null });
  assert.match(html, /<h4>Repeat<\/h4>/);
  assert.match(html, /<div>every 2 weeks<\/div>/);
});
