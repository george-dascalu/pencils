// Phase 1 only reads: a tab shows what a person can do there, and a change that still starts does not stay on the page.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, fingers, inTab, noFaults, note, openPlace, page, panel, phone, rows, tabTitle, useObsidian, vault } from "./obsidian.mjs";

useObsidian(async (vault) => { // a card with dates and a person, so the Calendar, the Timeline and Capacity have one to move
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0], task = (await store.snapshot(project.id)).tasks.find(({ title }) => title === "Sketch the project dashboard"), day = new Date().toISOString().slice(0, 10);
  await store.mutate(() => store.updateTask(project.id, task.id, { start: day, due: day, assignee: "Alex", estimate: 3, revision: task.revision }));
  await store.createTask(project.id, { title: "Two hours", start: day, due: day, start_time: "09:00", due_time: "11:00" });
  store.close();
});
const files = async () => Object.fromEntries(await Promise.all((await fs.readdir(path.join(vault, "Pencils"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name)).sort().map(async (file) => [path.relative(vault, file), `${(await fs.stat(file)).mtimeMs}`])));
// Keeps the text of each message of Obsidian, because a message goes away after some seconds.
const watchMessages = () => page.evaluate(() => { window.said = new Set(); new MutationObserver(() => document.querySelectorAll(".notice").forEach((one) => window.said.add(one))) .observe(document.body, { childList: true, subtree: true }); });
const said = () => page.evaluate(() => [...window.said].map((one) => one.textContent));

const only = '.task-reorder-handle, [data-action="task-new"], [data-action="board-add"], [data-feature="draw-tool"], [data-feature="image-add"], [data-action="board-undo"], .timeline-date-action, .timeline-link, .calendar-resize, .calendar-time-resize, [data-week-board-add], [data-backlog-arrange], [data-action="settings"], [data-action="organisation-settings"], #grid-bulk, [data-phone-category="add"], .bookmark-button, .presence-button';
// What an edit opens before it asks the store: the form of a card or an event, and the choice of dates on the Timeline.
const edits = "#task-form, .task-dates-popover, [data-calendar-create], .timeline-picking, .calendar-hours-selection, .kanban-touch-lift, .calendar-armed, [data-calendar-lifted]";
const views = ["Overview", "List", "Tree", "Table", "Kanban", "Calendar", "Timeline", "Capacity", "Project canvas"];
async function calendar(form) {
  await inTab().locator("body").evaluate((_, form) => localStorage.setItem("pencils:calendar-mode", JSON.stringify(form)), form);
  await page.evaluate(() => window.app.workspace.activeLeaf.view.draw());
  await expect(inTab().locator({ month: '[data-feature="date-task"]', week: "[data-hour]", board: ".week-board-cell", agenda: ".calendar-agenda" }[form]).first()).toBeVisible({ timeout: 8000 });
}
const forms = views.flatMap((name) => (name === "Calendar" ? ["month", "week", "board", "agenda"].map((form) => [name, form]) : [[name]]));
for (const device of ["a desktop", "a phone"]) for (const [name, form] of forms) test(`on ${device} no control of ${[name, form].filter(Boolean).join(" ")} starts an edit`, async () => {
  test.setTimeout(60000);
  if (device === "a phone") await phone();
  const ready = () => inTab().locator('[data-action="task-open"]:visible, .phone-task-open:visible, [data-node]:visible, .calendar-head:visible, .planning-head:visible, .capacity-task:visible, .timeline-row:visible, .dashboard-metric:visible').first().waitFor({ timeout: 8000 });
  await openPlace(name);
  expect((await panel().locator(".tree-item-inner").allTextContents()).slice(1), "each place has its test").toEqual(views);
  await ready();
  if (form) await calendar(form);
  const before = await files(), wrong = [], changes = [], seen = [];
  await watchMessages();
  await expect(page.locator(`${active} .view-action[aria-label="New card"]`)).toHaveCount(0);
  await page.evaluate(() => window.app.workspace.activeLeaf.view.send({ tools: true }));
  // One of each kind, with two real presses. A press can show new kinds.
  while (seen.length < 100) {
    await expect(inTab().locator(only).filter({ visible: true }), "no control that only edits").toHaveCount(0);
    const kind = await inTab().locator("body").evaluate((_, seen) => {
      document.querySelectorAll("[data-probe]").forEach((one) => one.removeAttribute("data-probe"));
      for (const one of document.querySelectorAll('button, input, select, summary, [role="button"], [data-node], [data-schedule-target], [data-hour], td, .timeline-bar')) {
        if (one.disabled || !one.checkVisibility({ checkVisibilityCSS: true }) || !one.getBoundingClientRect().width) continue;
        const { dataset } = one, kind = [one.tagName, one.id, [...one.classList].slice(0, 2), Object.keys(dataset).slice(0, 3), dataset.action, dataset.pro, dataset.feature, dataset.rowField, dataset.taskField].join();
        if (!seen.includes(kind)) { one.dataset.probe = ""; return kind; }
      }
      return null;
    }, seen);
    if (!kind) break;
    seen.push(kind);
    for (let press = 1; press <= 2; press++) {
      await inTab().locator("[data-probe]").first().click({ timeout: 700, force: true }).catch(() => {}); // the first press can take it away
      if (!(await page.locator(`${active} iframe[data-page]`).count())) { await openPlace(name); await ready(); break; } // a card opened as its note
      if (await inTab().locator(edits).count()) wrong.push(kind);
    }
    await page.keyboard.press("Escape");
    const refused = (await said()).filter((text) => /read-only/.test(text)).length;
    if (refused > changes.length) changes.push(kind);
  }
  console.log("controls pressed", name, form || "", seen.length, seen.filter((kind) => /^(INPUT|SELECT)/.test(kind)).join(" "));
  expect(wrong, "a control opens an edit").toEqual([]);
  await page.waitForTimeout(300); // for the answer to the last press
  expect([changes, (await said()).filter((text) => /read-only/.test(text))], "no control that shows starts a change (this or the one before)").toEqual([[], []]);
  expect(await files()).toEqual(before);
  noFaults();
});

test("a key of Pencils starts no edit in a view, and a finger lifts no card", async () => {
  const before = await files();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await watchMessages();
  await inTab().locator("#view-content").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("n");
  await expect(inTab().locator("#task-form")).toHaveCount(0);
  await openPlace("Kanban");
  const scrolls = (key) => inTab().locator(".kanban-card").first().evaluate((one, key) => one.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })), key);
  await inTab().locator(".kanban-card").first().waitFor({ timeout: 8000 });
  expect([await scrolls("PageDown"), await scrolls("End"), await scrolls("Delete")], "a card lets the keys through that scroll").toEqual([true, true, false]);
  await openPlace("Timeline");
  await inTab().locator("[data-schedule-target]").first().focus();
  for (const key of ["Space", "Enter", "Space", "Enter"]) await page.keyboard.press(key);
  await inTab().locator("[data-timeline-task]").first().focus();
  for (const key of ["Alt+ArrowRight", "Enter"]) await page.keyboard.press(key);
  await expect(inTab().locator(edits)).toHaveCount(0);
  expect(await said()).toEqual([]);
  await phone();
  await watchMessages(); // the app loaded again
  await openPlace("Kanban");
  const card = inTab().locator(".kanban-card").first(), touch = await fingers();
  await card.waitFor({ timeout: 8000 });
  const { x, y } = await card.boundingBox();
  await touch([[x + 30, y + 12]], [[x + 60, y + 140]], async () => { // a hold lifts the card after 350 ms
    await page.waitForTimeout(500);
    await expect(inTab().locator(".kanban-touch-lift")).toHaveCount(0);
  });
  for (const title of ["Sketch the project dashboard", "Two hours"]) {
    await openPlace("Calendar");
    await calendar("week");
    const { x, y, width, height } = await inTab().locator("[data-calendar-card]").filter({ hasText: title }).first().boundingBox(), at = [x + width / 2, y + height / 2];
    await touch([at], [at], async () => {
      await page.waitForTimeout(500);
      await expect(inTab().locator(edits), title).toHaveCount(0);
    });
    await expect(page.locator(`${active} .pencils-head`), "then the card opens, as after a tap").toContainText(title);
  }
  expect(await said()).toEqual([]);
  expect(await files()).toEqual(before);
});

test("a press on a card or a free day of the Calendar closes an open menu, and a card still opens", async () => {
  await openPlace("Calendar");
  await calendar("week");
  await page.evaluate(() => window.app.workspace.activeLeaf.view.send({ tools: true }));
  const menu = inTab().locator("details:has(> summary.icon-summary)").first(), card = inTab().locator("[data-calendar-card]").filter({ hasText: "Two hours" }).first();
  await menu.locator("> summary").click();
  await expect(menu).toHaveAttribute("open", "");
  await inTab().locator("[data-hour]").last().click();
  await expect(menu).not.toHaveAttribute("open", "");
  await card.click({ button: "right" });
  await expect(inTab().locator(".card-menu").filter({ visible: true })).toHaveCount(1);
  await inTab().locator("[data-hour]").last().click();
  await expect(inTab().locator(".card-menu").filter({ visible: true })).toHaveCount(0);
  await card.click();
  await expect(tabTitle()).toHaveText("Two hours");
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
  await expect(rows()).toHaveCount(9);
  expect(await fs.readFile(file, "utf8")).toBe(before);
});
