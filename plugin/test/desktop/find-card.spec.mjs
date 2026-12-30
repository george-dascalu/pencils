import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, app, command, noFaults, openPlace, page, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let first, gone, hidden;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0];
  await store.mutate(async () => {
    first = await store.createTask(project.id, { title: "Water the quince" });
    gone = await store.createTask(project.id, { title: "Prune the quince" });
    const other = await store.createProject({ title: "Old orchard" });
    await store.createTask(other.id, { title: "Sell the quince" });
    hidden = await store.updateProject(other.id, { revision: other.revision, archived: true });
  });
  store.close();
  const file = path.join(vault, "Pencils", gone.file);
  await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(/^---\n/, "---\narchived: true\n"));
});

const prompt = () => page.locator(".prompt"), results = () => prompt().locator(".suggestion-item");
const find = async (text) => {
  await command(page, "find-card");
  await expect(prompt().locator("input")).toBeFocused();
  await page.keyboard.type(text);
};

test("the command finds a card by its title or its ID, and Enter opens its note", async () => {
  await openPlace("List");
  await find("quince");
  await expect(results()).toHaveCount(1); // not the archived card, and no card of the archived project
  await expect(results()).toHaveText(new RegExp(`^${first.key} Water the quince · `));
  const tabs = () => page.evaluate(() => { let n = 0; window.app.workspace.iterateRootLeaves(() => { n++; }); return n; }), before = await tabs();
  await page.keyboard.press("Enter");
  await expect(tabTitle()).toHaveText("Water the quince");
  await expect(page.locator(`${active} .pencils-head h1`)).toHaveText("Water the quince");
  expect(await tabs()).toBe(before);
  await find(first.key);
  await expect(results().first()).toContainText("Water the quince");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(tabs).toBe(before + 1);
  await expect(tabTitle()).toHaveText("Water the quince");
  noFaults();
});

test("without text, the card that changed last comes first", async () => {
  await openPlace("List");
  const file = path.join(vault, "Pencils", first.file), later = new Date(Date.now() + 60000);
  await fs.utimes(file, later, later);
  await expect.poll(() => page.evaluate((name) => window.app.vault.getAbstractFileByPath(name).stat.mtime, `Pencils/${first.file}`)).toBeGreaterThan(Date.now() + 30000);
  await find("");
  await expect(results().first()).toContainText("Water the quince");
});

test("with 1,300 cards the list shows its result soon after a key", async () => {
  await app.close();
  const folder = path.join(vault, "Pencils", "Projects", first.project), key = first.key.split("-")[0];
  for (let n = 100; n < 1400; n++) await fs.writeFile(path.join(folder, "tasks", `t-${String(n).padStart(8, "0")}.md`), `---\nid: t-${String(n).padStart(8, "0")}\nkind: task\nproject: ${first.project}\ntitle: Card ${n}\ntype: task\nstatus: backlog\npriority: medium\nparent: null\nassignee: ""\ndue: null\ntags: []\ncreated: 2026-12-30T14:43:15.062Z\nupdated: 2026-12-30T14:43:15.063Z\nnumber: ${n}\nkey: ${key}-${n}\n---\nText\n`);
  await start();
  await openPlace("List");
  const from = Date.now();
  await find("Card 123");
  await expect(results().first()).toContainText("Card 123");
  console.log("command to result, 1,300 cards:", Date.now() - from, "ms");
  await page.evaluate(() => {
    const list = document.querySelector(".prompt-results");
    window.spent = new Promise((resolve) => {
      let from;
      document.querySelector(".prompt input").addEventListener("keydown", () => { from = performance.now(); }, { once: true });
      new MutationObserver((_, watch) => { if (from && list.firstElementChild?.textContent.includes("Card 1234")) { watch.disconnect(); resolve(performance.now() - from); } }).observe(list, { childList: true, subtree: true, characterData: true });
    });
  });
  await page.keyboard.type("4");
  const spent = await page.evaluate(() => window.spent);
  console.log("key to result, 1,300 cards:", Math.round(spent), "ms");
  expect(spent).toBeLessThan(200);
});
