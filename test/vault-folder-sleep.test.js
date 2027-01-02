// One program sleeps before a file call of its save, for longer than the lock waits. The other one saves in that time.
// A save that says "ok" must be there for both programs, and of a save that failed nothing stays.
// It tries some of the calls, and for one kind of save all of those at its end. STEP=1 tries each call (approximately 15 minutes).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { AsyncLocalStorage } from "node:async_hooks";
import { Problem } from "../server/problem.js";
import { setUp } from "./two-programs.js";

const STEP = Number(process.env.STEP) || 41, run = new AsyncLocalStorage(), real = { ...fs };
for (const name of ["open", "rename", "rm", "link", "mkdir", "readFile", "writeFile", "readdir", "stat", "lstat", "utimes", "access", "appendFile"]) fs[name] = async (...all) => { await run.getStore()?.(name, all); return real[name](...all); };

const KINDS = {
  "a new text and title": { work: (desk, id, { dig }) => desk.updateTask(id, dig.id, { title: "Dig deeper", body: "From Obsidian", revision: dig.revision }), seen: ({ tasks }, { dig }) => { const { title, body } = tasks.find((card) => card.id === dig.id); return [title === "Dig deeper", body.trim() === "From Obsidian"]; } },
  "a new card with a subtask": { work: (desk, id) => desk.createTask(id, { title: "Plant", type: "story", subtasks: [{ title: "Water", type: "task" }] }), seen: ({ tasks }) => ["Plant", "Water"].map((title) => tasks.some((card) => card.title === title)) },
  "a change on a board": { work: (desk, id, { board }) => desk.updateBoard(id, board.id, { revision: board.revision, operationId: "op-1", changes: [{ kind: "nodes", id: "n-1", before: null, after: { id: "n-1", type: "sticky", text: "Water", x: 0, y: 0, w: 50, h: 50 } }] }), seen: ({ boards }) => [boards[0].nodes.length > 0] },
};
KINDS["a save that fails"] = { ...KINDS["a new text and title"], work: async (...all) => { await KINDS["a new text and title"].work(...all); throw new Problem(409, "No"); } };

// `wakes`: after the save of the other program, or in the middle of its repair: before or after it takes the half save back.
async function sleepAt(at, { work, seen }, wakes) {
  const last = [], { store, desk, garden, dig } = await setUp({ after: (work) => last.push(work) }, { adapter: true }), id = garden.id, inner = store.of(id), problems = [];
  const board = await desk.mutate(() => desk.createBoard(id, { title: "Plan" })), had = { dig, board }, { journal, saving } = desk;
  await store.mutate(() => {});
  inner.saving.patience = 50;
  saving.pulse = 10_000; // its timer must not add calls
  let calls = 0, where, other, goOn = () => {}, ends;
  const save = async () => { for (let n = 0; ; n++) try { await store.mutate(() => store.createTask(id, { title: "From the app" }), { project: id }); return; } catch (error) { if (![409, 423].includes(error.status) || n > 5) throw error; } };
  const answer = await run.run(async (name, all) => {
    const shared = name === "rename" ? /\.(md|canvas|board)$|\/tx-\d+\.json$/.test(all[1]) : name === "rm" && /\/Projects\/.*\.(md|canvas)$/.test(all[0]);
    if (shared && typeof all.at(-1) !== "function") problems.push(`${name} of a ${all[1].slice?.(-5) ?? "note"} file has no last question`);
    calls++;
    if (journal.active?.phase === "committed") ends ??= calls;
    if (calls !== at) return;
    where = `${at}: ${name} ${String(all[0]).split("Pencils/").pop()} (${journal.active?.phase})`;
    saving.touched = -Infinity;
    await run.exit(async () => {
      if (wakes === "after the save") return save();
      const { rollback } = inner.journal, asleep = new Promise((done) => { goOn = done; });
      let wake;
      const woke = new Promise((done) => { wake = done; });
      inner.journal.rollback = async (...all) => { inner.journal.rollback = rollback; if (wakes === "before the repair") { wake(); await asleep; } const conflicts = await rollback.apply(inner.journal, all); wake(); await asleep; return conflicts; };
      other = save();
      await Promise.race([woke, other]);
    });
  }, () => desk.mutate(() => work(desk, id, had))).then(() => "ok", (error) => error);
  goOn();
  await other;
  if (where) {
    if (answer !== "ok" && ![409, 423].includes(answer.status)) problems.push(`the message ${answer.message}`);
    for (const one of [inner, desk, inner]) {
      one.changed(null);
      const snapshot = await one.snapshot(id), found = seen(snapshot, had);
      if (found.some((one) => one !== (answer === "ok"))) problems.push(`${one.saving.owner} sees ${found} after ${answer}`);
      if (snapshot.tasks.filter(({ title }) => title === "From the app").length !== 1) problems.push("the card of the app is not there one time");
      problems.push(...snapshot.warnings, ...(await one.journal.issues()).map(({ files }) => `not repaired: ${files}`));
      await one.mutate(() => one.updateProject(id, { color: "#123456", revision: snapshot.project.revision })); // each program can save
      for (const record of await real.readdir(one.journal.root)) if ((await real.readdir(`${one.journal.root}/${record}`)).length) problems.push("a record stays in the journal");
    }
  }
  for (const work of last) await work();
  for (const one of [desk, inner, store]) one.journal.context.disable(); // Node keeps each one, and each later await gets slower
  return { where, calls, ends, problems: problems.map((text) => `${where ?? at} ${wakes}: ${text}`) };
}

describe("a sleep in a save", { concurrency: true }, () => {
  for (const [nth, [what, kind]] of Object.entries(KINDS).entries()) for (const [more, wakes] of ["after the save", "before the repair", "after the repair"].entries()) test(`${what}, and it wakes up ${wakes}`, async () => {
    const problems = [];
    const { calls, ends } = await sleepAt(0, kind, wakes);
    assert.ok(calls > 50);
    for (let at = 1; at <= calls; at++) if (at % STEP === (nth * 11 + more * 17) % STEP || (at >= ends && !nth && more === 2)) problems.push(...(await sleepAt(at, kind, wakes)).problems);
    assert.deepEqual([...new Set(problems)], []);
  });
});
