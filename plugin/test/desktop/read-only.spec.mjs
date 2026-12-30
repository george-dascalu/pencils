// Phase 1 only reads: a tab shows what a person can do there, and a change that still starts does not stay on the page.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, inTab, noFaults, note, openPlace, page, panel, phone, rows, useObsidian, vault } from "./obsidian.mjs";

useObsidian(async (vault) => { // a card with dates and a person, so the Calendar, the Timeline and Capacity have one to move
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0], task = (await store.snapshot(project.id)).tasks.find(({ title }) => title === "Sketch the project dashboard"), day = new Date().toISOString().slice(0, 10);
  await store.mutate(() => store.updateTask(project.id, task.id, { start: day, due: day, assignee: "Alex", estimate: 3, revision: task.revision }));
  store.close();
});
const files = async () => Object.fromEntries(await Promise.all((await fs.readdir(path.join(vault, "Pencils"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name)).sort().map(async (file) => [path.relative(vault, file), `${(await fs.stat(file)).mtimeMs}`])));
// Keeps the text of each message of Obsidian, because a message goes away after some seconds.
const watchMessages = () => page.evaluate(() => { window.said = new Set(); new MutationObserver(() => document.querySelectorAll(".notice").forEach((one) => window.said.add(one))) .observe(document.body, { childList: true, subtree: true }); });
const said = () => page.evaluate(() => [...window.said].map((one) => one.textContent));

for (const device of ["a desktop", "a phone"]) test(`on ${device} no view shows a control that only edits, and none of the controls that show changes a file`, async () => {
  test.setTimeout(120000);
  if (device === "a phone") await phone();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await watchMessages();
  const before = await files(), names = (await panel().locator(".tree-item-inner").allTextContents()).slice(1), pressed = {};
  expect(names).toContain("Project canvas");
  for (const name of names) {
    await openPlace(name);
    await expect(page.locator(`${active} .view-action[aria-label="New card"]`)).toHaveCount(0);
    await inTab().locator('[data-action="task-open"]:visible, .phone-task-open:visible, [data-node]:visible, .agenda-row:visible, .week-board-card:visible, .calendar-task:visible, .capacity-task:visible, .timeline-row:visible').first().waitFor({ timeout: 8000 });
    await page.evaluate(() => window.app.workspace.activeLeaf.view.send({ tools: true }));
    const only = inTab().locator('.task-reorder-handle, [data-action="task-new"], [data-action="board-add"], [data-feature="draw-tool"], [data-feature="image-add"], [data-action="board-undo"], .timeline-date-action, .calendar-resize, [data-action="settings"], [data-action="organisation-settings"], #grid-bulk, [data-phone-category="add"], .bookmark-button, .presence-button').filter({ visible: true });
    await expect(only, `${name} has no control that only edits`).toHaveCount(0);
    // One of each kind, with a real press.
    const kinds = await inTab().locator("body").evaluate(() => {
      const seen = new Set();
      for (const one of document.querySelectorAll('button, input, select, summary, [role="button"], [data-node], [data-schedule-target], td, .timeline-bar')) {
        if (one.disabled || !one.checkVisibility({ checkVisibilityCSS: true }) || !one.getBoundingClientRect().width) continue;
        const kind = [one.tagName, one.id, [...one.classList].slice(0, 2), [...one.attributes].filter(({ name }) => name.startsWith("data-")).map(({ name }) => name).slice(0, 3), one.dataset.action, one.dataset.pro, one.dataset.feature, one.dataset.rowField, one.dataset.taskField].join();
        if (!seen.has(kind)) { seen.add(kind); one.dataset.probe = seen.size; }
      }
      return seen.size;
    });
    pressed[name] = kinds;
    for (let n = 1; n <= kinds; n++) {
      const one = inTab().locator(`[data-probe="${n}"]`).first();
      if (await one.isVisible().catch(() => false)) await one.click({ timeout: 1500, force: true }).catch(() => {}); // a press before can take it away
      await page.keyboard.press("Escape");
      if (!(await page.locator(`${active} iframe[data-page]`).count())) await openPlace(name); // a card opened as its note
    }
  }
  console.log("controls pressed", JSON.stringify(pressed));
  expect((await said()).filter((text) => /read-only/.test(text)), "no control that shows starts a change").toEqual([]);
  expect(await files()).toEqual(before);
  noFaults();
});

test("a press on a field opens the card, and a card does not move", async () => {
  const title = "Fix keyboard focus in dialogs", before = await files(), opened = () => page.evaluate(() => window.app.workspace.getActiveFile()?.path);
  const file = path.relative(vault, await note(title));
  await openPlace("List");
  const wide = rows().filter({ has: page.locator(`[aria-label*="${title}"]`) }).locator(".row-status");
  await wide.hover();
  await page.mouse.down();
  expect(await wide.locator("select").evaluate((one) => [one === document.activeElement, Boolean(document.querySelector("#shared-select-menu"))]), "no list of choices opens").toEqual([false, false]);
  await page.mouse.move(2, 2);
  await page.mouse.up();
  // The first card opens beside the List. The List is narrow then and has the rows of a phone.
  for (const [view, field] of [["List", '[data-row-field="title"]'], ["List", '.phone-field[data-field="status"]'], ["Table", '[data-task-field="title"]'], ["Kanban", ".row-priority"]]) {
    await openPlace(view);
    const line = inTab().locator(".task-row, tr[data-task-order-row], .kanban-card").filter({ has: page.locator(`[aria-label*="${title}"]`) }).first();
    await line.locator(field).click({ timeout: 5000 });
    await expect.poll(opened, `${view} ${field}`).toBe(file);
  }
  await openPlace("Kanban");
  await watchMessages();
  const column = (status) => inTab().locator(`.kanban-column:has([data-status="${status}"])`), card = inTab().locator(".kanban-card", { hasText: title });
  const place = await card.boundingBox(), away = await column("in-progress").boundingBox();
  await page.mouse.move(place.x + 20, place.y + 12); await page.mouse.down(); await page.mouse.move(away.x + 40, away.y + 120, { steps: 8 }); await page.mouse.up();
  await expect.poll(() => card.boundingBox()).toEqual(place);
  expect(await said()).toEqual([]);
  expect(await files()).toEqual(before);
});

test("an object on a board stays at its place, and no key changes one", async () => {
  const before = await files();
  await openPlace("Project canvas");
  await watchMessages();
  const nodes = inTab().locator(".canvas [data-node]"), sticky = inTab().locator('[data-node="n-note"]');
  await expect(nodes).toHaveCount(4, { timeout: 8000 });
  const places = () => nodes.evaluateAll((all) => all.map((one) => [one.dataset.node, one.style.cssText, one.textContent]));
  await expect(inTab().locator('[data-tool="hand"]')).toHaveClass(/active/); // a drag moves the view
  const first = await places(), box = await sticky.boundingBox();
  const drag = async () => { const { x, y, width, height } = await sticky.boundingBox(); await page.mouse.move(x + width / 2, y + height - 12); await page.mouse.down(); await page.mouse.move(x + width / 2 + 60, y + height + 30, { steps: 6 }); await page.mouse.up(); };
  await drag();
  await expect.poll(async () => Math.round((await sticky.boundingBox()).x - box.x), "the view moves with the hand").toBe(60);
  await inTab().locator('[data-tool="cursor"]').click();
  await drag();
  await sticky.click();
  await expect(sticky, "you can select an object").toHaveClass(/selected/);
  await expect(inTab().locator("#selection-tools").filter({ visible: true })).toHaveCount(0);
  for (const key of ["Control+d", "Delete", "Backspace", "ArrowDown", "Enter", "x", "n", "t", "p", "Control+x", "Control+v", "Control+z"]) { await page.keyboard.press(key); await page.keyboard.press("Escape"); await sticky.click(); }
  await sticky.dblclick();
  await page.keyboard.type("Changed");
  await page.keyboard.press("Escape");
  await sticky.click({ button: "right" });
  await expect(inTab().locator(".board-context-menu:visible, .document-menu:visible")).toHaveCount(0);
  expect(await places()).toEqual(first);
  expect(await said()).toEqual([]);
  expect(await files()).toEqual(before);
  // A card on the board still opens.
  await inTab().locator('[data-node="n-task"] [data-pro="task-details"]').click();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("Map the first user journey");
  noFaults();
});

test("a change that still starts gives a message, and the page shows the file again", async () => {
  const title = "Sketch the project dashboard", file = await note(title), before = await fs.readFile(file, "utf8");
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await watchMessages();
  const status = () => rows().filter({ has: page.locator(`[aria-label*="${title}"]`) }).locator('select[data-row-field="status"]'), was = await status().inputValue();
  const change = () => status().evaluate((one) => { one.value = "done"; one.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(was).not.toBe("done");
  // A page that changes something without a person must not load again and again. (A script of this test counts as a person.)
  await page.evaluate(async (url) => { const { view } = window.app.workspace.activeLeaf; window.frame_ = view.frame; await view.receive({ id: 0, method: "PATCH", url, body: "{}", person: false }, view.port); }, `/api/projects/${path.basename(path.dirname(path.dirname(file)))}/tasks/${path.basename(file, ".md")}`);
  expect([await said(), await page.evaluate(() => window.app.workspace.activeLeaf.view.frame === window.frame_)]).toEqual([[], true]);
  await inTab().locator("#view-content").click({ position: { x: 5, y: 5 } });
  await change();
  await expect.poll(said).toEqual(["This copy is read-only."]);
  await expect(status()).toHaveValue(was, { timeout: 8000 });
  await expect(rows()).toHaveCount(8);
  expect(await fs.readFile(file, "utf8")).toBe(before);
});
