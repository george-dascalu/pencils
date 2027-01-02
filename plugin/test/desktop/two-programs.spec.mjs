// One project in two programs (owner request, 2027-01-01): the Pencils app uses the folder while Obsidian is open.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { page, scratch, useObsidian, vault } from "./obsidian.mjs";
import { Store } from "../../../server/store.js";
import { withFolder } from "../../../server/vault-folder.js";

useObsidian();
test.describe.configure({ timeout: 70000 });
const ask = async (method, url, body) => {
  const answer = await page.evaluate((all) => window.app.workspace.getLeavesOfType("pencils-projects")[0].view.pencils.ask(...all), [method, url, body]);
  if (!answer) throw new Error(`${method} ${url}: ${(await page.locator(".notice").allTextContents()).join(" | ")}`);
  return answer;
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// The app, and a project with six cards that Obsidian made.
async function both() {
  const { id } = await ask("POST", "", { title: "Garden" }), cards = [];
  for (let n = 0; n < 6; n++) cards.push((await ask("POST", `/${id}/tasks`, { title: `Card ${n}`, body: "Text\n" })).id);
  const store = withFolder(new Store(path.join(scratch, "server")), path.join(vault, "Pencils"), "Pencils");
  await store.init();
  store.watch();
  expect((await store.list()).warnings).toEqual([]);
  const save = async (card, change) => { // as a page: it asks again when another save came first
    const why = {}, count = (text) => { why[text] = (why[text] || 0) + 1; };
    for (let n = 0; n < 60; n++) try {
      const now = (await store.snapshot(id)).tasks.find((one) => one.id === card), input = now && change(now);
      if (input) return await store.mutate(() => store.updateTask(id, card, { ...input, revision: now.revision }), { project: id });
      count("not in the list");
      await wait(5);
    } catch (error) { if (![404, 409].includes(error.status)) throw error; count(`${error.status} ${error.message}`); await store.of(id).missed(); await wait(5); }
    throw new Error(`The app could not save: ${JSON.stringify(why)}`);
  };
  return { id, cards, store, save };
}

test("Obsidian and the app save at the same moment, also new titles: no save goes", async () => {
  const { id, cards, store, save } = await both(), mine = [], end = Date.now() + 12000;
  const there = page.evaluate(async ([id, cards, ms]) => {
    const { pencils } = window.app.workspace.getLeavesOfType("pencils-projects")[0].view, out = [], end = Date.now() + ms, rnd = (n) => Math.floor(Math.random() * n);
    for (let n = 0; Date.now() < end; n++) {
      const word = `obsidian${n}`, card = cards[rnd(6)];
      for (let turn = 0; turn < 60; turn++) {
        const now = await pencils.ask("GET", `/${id}/tasks/${card}`);
        if (now && await pencils.ask("PATCH", `/${id}/tasks/${card}`, { body: `${now.body.trimEnd()}\n${word}\n`, ...(rnd(4) === 0 && { title: `Name ${rnd(4)}` }), revision: now.revision })) { out.push([card, word]); break; }
        document.querySelectorAll(".notice").forEach((notice) => notice.remove());
        await new Promise((done) => setTimeout(done, 5));
      }
      await new Promise((done) => setTimeout(done, rnd(30)));
    }
    return out;
  }, [id, cards, 12000]);
  for (let n = 0; Date.now() < end; n++) {
    const word = `app${n}`, card = cards[n % 6];
    await save(card, ({ body }) => ({ body: `${body.trimEnd()}\n${word}\n`, ...(n % 5 === 0 && { title: `Name ${n % 4}` }) }));
    mine.push([card, word]);
    await wait(Math.random() * 30);
  }
  const all = [...mine, ...(await there)];
  await expect.poll(async () => { const { tasks } = await store.snapshot(id); return all.filter(([card, word]) => !tasks.find((one) => one.id === card)?.body.split("\n").includes(word)); }).toEqual([]);
  expect(mine.length).toBeGreaterThan(20);
  expect(all.length - mine.length).toBeGreaterThan(20);
  const folder = path.dirname(store.file(id, "tasks", cards[0]));
  await expect.poll(async () => (await fs.readdir(folder)).length).toBe(6);
  await expect.poll(async () => (await fs.readdir(folder)).filter((name) => !/^GARDEN-\d (Card|Name) \d\.md$/.test(name)), "the plugin gives the names").toEqual([]);
  expect([(await ask("GET", "")).warnings, (await store.list()).warnings]).toEqual([[], []]);
  store.close();
});

test("new cards on both sides at the same moment: each has its own number, and keeps it", async () => {
  const { id, store } = await both(), mine = [];
  const there = page.evaluate(async (id) => {
    const { pencils } = window.app.workspace.getLeavesOfType("pencils-projects")[0].view, out = [];
    for (let n = 0; n < 40; n++) { const made = await pencils.ask("POST", `/${id}/tasks`, { title: `Obsidian ${n}` }); out.push([made?.id ?? `refused ${n}`, made?.number]); await new Promise((done) => setTimeout(done, Math.random() * 40)); }
    return out;
  }, id);
  for (let n = 0; n < 40; n++) { const made = await store.mutate(() => store.createTask(id, { title: `App ${n}` }), { project: id }); mine.push([made.id, made.number]); await wait(Math.random() * 40); }
  const answered = [...mine, ...(await there)], now = async () => { await store.ready(); return Object.fromEntries((await store.snapshot(id)).tasks.map((card) => [card.id, card.number])); };
  await expect.poll(async () => answered.filter(([card, number]) => number === undefined || number === null).length).toBe(0);
  expect(new Set(answered.map(([, number]) => number)).size, "no number comes twice").toBe(80);
  await expect.poll(async () => { const numbers = await now(); return answered.filter(([card, number]) => numbers[card] !== number); }).toEqual([]);
  store.close();
});

test("a person types in the open note of a card while the app changes that card: each word stays", async () => {
  const { id, cards, store, save } = await both(), card = cards[0], typed = [];
  await page.evaluate((path) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(path), { active: true }), path.relative(vault, store.file(id, "tasks", card)));
  await page.locator(".workspace-leaf.mod-active .cm-content").click();
  await page.keyboard.press("Control+End");
  let on = true, n = 0;
  const app = (async () => { for (; on; n++) { await save(card, () => ({ priority: ["low", "medium", "high"][n % 3] })); await wait(700); } })();
  for (const end = Date.now() + 12000; Date.now() < end;) {
    const word = `typed${typed.length}`;
    await page.keyboard.type(`${word} `, { delay: 25 });
    typed.push(word);
    if (typed.length % 9 === 0) await wait(900); // Obsidian saves the note when a person rests
  }
  on = false;
  await app;
  const text = () => fs.readFile(store.file(id, "tasks", card), "utf8");
  await expect.poll(async () => { await store.ready(); const now = await text(); return typed.filter((word) => !new RegExp(`\\b${word}\\b`).test(now)); }).toEqual([]);
  await expect.poll(text).toContain(`priority: ${["low", "medium", "high"][(n - 1) % 3]}`);
  store.close();
});
