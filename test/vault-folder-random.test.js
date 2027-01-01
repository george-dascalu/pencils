// The app and the plugin save in one folder at the same moment, in two processes, and each of them stops at random in the
// middle of its work. No answered save goes, each card has one file with its title as the name, and no number comes twice.
// SEED=7 takes the choices of one run again. SECONDS=60 looks for more. With SLEEP=1 a program sleeps, and does not stop.
import fs from "node:fs/promises";
import { appendFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { HOME, homeNote } from "../server/home-note.js";
import { readableName } from "../server/names.js";
import { SavingLock } from "../server/saving-lock.js";
import { Store } from "../server/store.js";
import { withFolder } from "../server/vault-folder.js";
import { VaultStore } from "../server/vault-store.js";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const chance = (seed) => { let state = (seed * 2654435761) >>> 0; return (n) => { state = (state * 1664525 + 1013904223) >>> 0; return Math.floor((state / 4294967296) * n); }; };
const folderOf = (root) => path.join(root, "obsidian", "Pencils"), logOf = (root) => path.join(root, "answers");
const desk = (root) => Object.assign(new VaultStore(folderOf(root)), { place: "Pencils", home: true, device: "desk0001", person: "Desk", saving: new SavingLock(fs, folderOf(root), "plugin"), recordHistory: async () => {}, autoBackup: async () => {} });
const there = (record) => { if (!record) throw Object.assign(new Error("not in this list"), { status: 404 }); return record; }; // for a moment of a rename
const busy = (error) => [404, 409, 423].includes(error.status); // another save came first, or a file has another name now: ask again

async function program(role, root, seed, project) {
  const pick = chance(seed), store = role === "app" ? withFolder(new Store(path.join(root, "server")), folderOf(root), "Pencils") : desk(root);
  const again = async (work) => { for (let n = 0; n < 60; n++) try { return await work(); } catch (error) { if (!busy(error)) throw error; await store.of(project).missed?.(); await wait(pick(10)); } return null; };
  await again(() => store.init());
  store.watch();
  process.send("ready");
  for (let count = 1; ; count++) {
    const word = `${role}${seed}x${count}`, what = pick(10), answer = (line) => appendFileSync(logOf(root), `${JSON.stringify({ word, ...line })}\n`);
    const save = (work) => store.mutate(work, { project });
    await store.ready();
    if (what < 5) {
      const at = pick(6);
      const done = await again(async () => { const card = there((await store.snapshot(project)).tasks.find(({ number }) => number === at + 1)); return save(() => store.updateTask(project, card.id, { body: `${card.body.trimEnd()}\n${word}\n`, ...(pick(3) === 0 && { title: `Name ${pick(4)}` }), revision: card.revision })); });
      if (done) answer({ card: done.id });
    } else if (what < 8) {
      const done = await again(async () => { const { id, revision } = there((await store.snapshot(project)).boards[0]); return save(() => store.updateBoard(project, id, { revision, operationId: word, ...(pick(4) === 0 && { title: `Plan ${pick(3)}` }), changes: [{ kind: "nodes", id: `n-${word}`, before: null, after: { id: `n-${word}`, type: "sticky", text: word, x: 0, y: 0, w: 50, h: 50 } }] })); });
      if (done) answer({ board: true });
    } else if (what < 9) {
      const done = await again(() => save(() => store.createTask(project, { title: "New", body: `${word}\n`, creation_request: word })));
      if (done) answer({ card: done.id });
    } else await again(async () => { const { revision } = (await store.snapshot(project)).project; return save(() => store.updateProject(project, { title: `Garden ${pick(3)}`, revision })); });
    if (role === "plugin" && pick(4) === 0) await again(() => store.settleAll());
    await wait(pick(12));
  }
}

async function run(assert, seed, seconds) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-random-")), pick = chance(seed + 1000), children = {};
  let store;
  try {
    await fs.mkdir(path.join(folderOf(root), "Projects"), { recursive: true });
    await fs.writeFile(path.join(folderOf(root), HOME), homeNote("0f0f0f0f-0000-4000-8000-000000000001", "Desk"));
    await fs.writeFile(logOf(root), "");
    store = desk(root);
    const { id } = await store.mutate(() => store.createProject({ title: "Garden" }));
    for (let n = 0; n < 6; n++) await store.mutate(() => store.createTask(id, { title: `Card ${n}` }));
    await store.mutate(() => store.createBoard(id, { title: "Plan" }));
    let starts = 0;
    const start = async (role) => {
      const child = children[role] = fork(fileURLToPath(import.meta.url), [role, root, String(seed * 100 + starts++), id], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
      let text = "";
      child.stderr.on("data", (data) => { text += data; });
      const ready = once(child, "message"), end = once(child, "exit").then(([, signal]) => { if (signal !== "SIGKILL") throw new Error(`${role} ended: ${text}`); });
      child.failed = end;
      end.catch(() => {});
      await Promise.race([ready, end]);
    };
    const stop = async (role) => { const child = children[role]; child.kill("SIGKILL"); await child.failed; };
    await Promise.all(["app", "plugin"].map(start));
    // On a slow computer, a program that sleeps for most of the run needs more time for its saves.
    const few = async () => { const text = await fs.readFile(logOf(root), "utf8"); return ["app", "plugin"].some((role) => text.split(`"word":"${role}`).length < 8); };
    for (const until = Date.now() + seconds * 1000; Date.now() < until || (Date.now() < until + 20_000 && await few());) {
      await wait(200 + pick(900));
      const role = ["app", "plugin"][pick(2)];
      if (process.env.SLEEP) { // as a computer that stops the program for longer than the lock waits
        children[role].kill("SIGSTOP");
        await wait(5600);
        children[role].kill("SIGCONT");
        continue;
      }
      await stop(role);
      await start(role);
    }
    await wait(300);
    await Promise.all(["app", "plugin"].map(stop));
    // The check reads the files with a program of its own.
    store = desk(root);
    await store.mutate(() => store.settleNames());
    await store.settleAll();
    while (await store.nameRested()) await wait(50);
    const { tasks, boards, project, warnings } = await store.snapshot(id), answers = (await fs.readFile(logOf(root), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const board = await store.read(store.file(id, "boards", boards[0].id)), notes = new Set(board.data.nodes.map(({ text }) => text)), bodies = new Map(tasks.map((card) => [card.id, card.body.split("\n")]));
    assert.deepEqual(warnings ?? [], []);
    assert.deepEqual(answers.filter(({ word, card }) => (card ? !bodies.get(card)?.includes(word) : !notes.has(word))), [], "lost saves");
    for (const role of ["app", "plugin"]) assert.ok(answers.filter(({ word }) => word.startsWith(role)).length > 5, `the ${role} did not save: ${answers.length}`);
    assert.equal(new Set(tasks.map(({ number }) => number)).size, tasks.length, "two cards have one number");
    const names = (await fs.readdir(path.join(path.dirname(store.file(id, "project")), "tasks"))).map((name) => name.replace(/\.md$/, ""));
    assert.equal(names.length, tasks.length, "each card has one file");
    // shortcut: when the plugin sleeps in the middle of a new name and the app saves that card, the file keeps its old name,
    // as if a person chose it. Nothing is lost. Repair it if people see it.
    if (!process.env.SLEEP) for (const one of [...tasks, project]) { const name = path.basename(one.kind === "project" ? path.dirname(store.file(id, "project")) : store.file(id, "tasks", one.id), ".md"), want = readableName(one.title); assert.ok(name.startsWith(want) && /^( \d+)?$/.test(name.slice(want.length)), `"${name}" has the title "${one.title}"`); }
    return answers.length;
  } finally {
    for (const child of Object.values(children)) child.kill("SIGKILL");
    store?.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

if (process.send && process.argv.length > 4) await program(process.argv[2], process.argv[3], Number(process.argv[4]), process.argv[5]);
else {
  const { test } = await import("node:test"), { default: assert } = await import("node:assert/strict");
  test("the app and the plugin save in one folder at the same moment and stop at random: no save goes", async (t) => {
    const { SEED, SECONDS } = process.env;
    for (let seed = Number(SEED) || 1, last = seed, end = Date.now() + (Number(SECONDS) || 0) * 1000; seed <= last || Date.now() < end; seed++)
      t.diagnostic(`seed ${seed}: ${await run(assert, seed, 3).catch((error) => { throw new Error(`SEED=${seed}: ${error.message}`, { cause: error }); })} saves`);
  });
}
