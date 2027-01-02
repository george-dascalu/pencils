// The choice "Open a card in" (F0.24-76): the card editor of Pencils in the tab of the view, in place of the note beside it.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, app, command, inTab, noFaults, note, openCardsIn, openPlace, page, panel, phone, rows, shot, start, tabTitle, useObsidian } from "./obsidian.mjs";

const TITLE = "Build a calmer workspace", PANEL = "A panel in the view", NOTE = "A note beside the view";
const open = (name) => rows().filter({ hasText: name }).first().locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
const editor = () => inTab().locator("dialog.task-dialog"), title = () => editor().locator('[name="title"]');
const notes = () => page.evaluate(() => window.app.workspace.getLeavesOfType("markdown").filter((leaf) => leaf.view.file).length);

test.describe("one project", () => {
useObsidian();

test("a card opens in a panel at the right of its view, its change goes into the note, and the choice goes back", async () => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await openCardsIn(PANEL); // an open view takes the choice at once
  await open(TITLE);
  await expect(title()).toHaveValue(TITLE);
  expect(await notes(), "no tab of a note").toBe(0);
  const view = await page.locator("iframe[data-page]:visible").boundingBox(), box = await editor().boundingBox();
  expect(box.x, "the view stays in sight at the left").toBeGreaterThan(view.x + 200);
  expect(Math.abs(box.x + box.width - view.x - view.width), "the panel is at the right edge").toBeLessThan(32);
  for (const one of ['[data-feature="task-history"]', "[data-bookmark]"]) await expect(editor().locator(one), "Obsidian has the versions and the bookmarks").toBeHidden();
  await shot(page, "card-panel");
  await title().fill("A calm workspace");
  await expect.poll(() => note("A calm workspace").then(() => true, () => false), { timeout: 8000 }).toBe(true); // the note of the vault
  await open("Collect inspiration"); // another card takes the same panel
  await expect(title()).toHaveValue(/Collect inspiration/);
  await expect(editor()).toHaveCount(1);
  expect(await notes()).toBe(0);
  await app.close(); await start(); // the choice stays after a restart
  await openPlace("List");
  await open("A calm workspace");
  await expect(title()).toHaveValue("A calm workspace");
  await editor().locator('[data-action="dialog-close"]:visible').first().click();
  await expect(editor()).toHaveCount(0);
  await openCardsIn(NOTE);
  await open("A calm workspace");
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("A calm workspace");
  await expect(editor()).toHaveCount(0);
  noFaults();
});

test("a choice from Sync reaches an open view, a change stays when its tab closes at once, and a card that is gone says so", async () => {
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await page.evaluate(async () => { // data.json from another device
    const { pencils } = window.app.plugins.plugins;
    await pencils.saveData({ ...pencils.settings, cards: "panel" });
    await pencils.onExternalSettingsChange();
  });
  await open(TITLE);
  await expect(title()).toHaveValue(TITLE);
  await title().fill("Saved at the last moment");
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  await expect.poll(() => note("Saved at the last moment").then(() => true, () => false), { timeout: 8000 }).toBe(true);
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await inTab().locator("body").evaluate((body) => { // a row that is older than the files
    const card = body.appendChild(document.createElement("button"));
    Object.assign(card.dataset, { action: "task-open", id: "t-00000000" });
    card.click();
  });
  await expect(page.locator(".notice", { hasText: "The note of this card is not here." })).toBeVisible();
  noFaults();
});

// Owner's report, 2 January 2027: "why are we not opening our card modal and we're opening the note instead?" (F0.25-23)
test("on a phone the choice counts too: the panel has the full page between the bars of Obsidian, and its change goes into the note", async () => {
  await openCardsIn(PANEL);
  await phone();
  await openPlace("List");
  // The card is a step for Back: the button Back closes it, and the List stays.
  const steps = () => page.evaluate(() => window.app.workspace.activeLeaf.history.backHistory.length), before = await steps();
  const header = page.locator(`${active} .view-header-title`), tools = page.locator(`${active} .view-action:is([aria-label="Search and filter"], [aria-label="New card"])`);
  await open(TITLE);
  await expect(title()).toHaveValue(TITLE);
  expect(await notes(), "no note opens").toBe(0);
  await expect(header, "the header says what is open").toHaveText("Card");
  for (const one of await tools.all()) await expect(one).toBeHidden();
  const bar = await page.locator(`${active} .view-header`).boundingBox(), close = editor().locator('[data-action="dialog-close"]:visible').first(), top = await close.boundingBox(), box = await editor().boundingBox();
  expect(top.y, "its first row is below the header").toBeGreaterThanOrEqual(bar.y + bar.height - 1);
  expect([box.x, box.width]).toEqual([0, 390]);
  await shot(page, "phone-card-panel");
  await title().fill("A calm workspace");
  await expect.poll(() => note("A calm workspace").then(() => true, () => false), { timeout: 8000 }).toBe(true);
  await close.click();
  await expect(editor()).toHaveCount(0);
  await expect.poll(steps, "the closed card is no step").toBe(before);
  await expect(header).toHaveText("List");
  for (const one of await tools.all()) await expect(one).toBeVisible();
  await open("A calm workspace");
  await expect(title()).toHaveValue("A calm workspace");
  await expect.poll(steps).toBe(before + 1);
  await page.locator(".mobile-navbar-action-back").click();
  await expect(editor(), "Back closes the card").toHaveCount(0);
  await expect(header, "and it stays in the List").toHaveText("List");
  await expect(rows().first()).toBeVisible();
  expect(await steps()).toBe(before);
  const back = page.locator(".mobile-navbar-action-back"), forward = () => page.evaluate(() => window.app.workspace.activeLeaf.history.forwardHistory.length);
  await page.locator(".mobile-navbar-action-forward").click();
  await expect.poll(steps).toBe(before + 1);
  await expect.poll(steps, "a closed card does not come back, and its step goes").toBe(before);
  await expect(header).toHaveText("List");
  expect(await forward()).toBeGreaterThan(0);
  // A card that cannot close stays a step, so the next Back does not leave the List either.
  await open("A calm workspace");
  await expect.poll(steps).toBe(before + 1);
  await title().fill("");
  for (const time of ["first", "second"]) {
    await back.click();
    await expect.poll(steps, `the ${time} Back`).toBe(before);
    await expect(editor().locator(".task-close-notice")).toContainText("keep this edit as a draft");
    await expect.poll(steps, "the card is a step again").toBe(before + 1);
    await expect(header).toHaveText("Card");
  }
  await title().fill("A calm workspace");
  await back.click();
  await expect(editor()).toHaveCount(0);
  await expect.poll(steps).toBe(before);
  await page.locator(`${active} .view-action[aria-label="New card"]`).click();
  await expect(header).toHaveText("New card");
  await expect.poll(steps).toBe(before + 1);
  await back.click();
  await expect(inTab().locator(".task-create-form"), "Back closes the form of a new card").toHaveCount(0);
  await expect(header).toHaveText("List");
  await page.waitForTimeout(900); // longer than the time in which a card becomes a step again
  expect(await steps(), "and no step is lost or added").toBe(before);
  await openCardsIn(NOTE);
  await open("A calm workspace");
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("A calm workspace");
  noFaults();
});
});

test.describe("two projects", () => {
const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
let far;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0];
  await store.mutate(async () => {
    const theirs = await store.createProject({ title: "Their project" });
    far = await store.createTask(theirs.id, { title: "Their card" });
    await store.createTask(project.id, { title: "Feed the cat", start: today, due: today, start_time: "09:00", due_time: "10:00", body: "Dry food." });
  });
  store.close();
});

test("the panel opens from a card in Week, saves its text, and follows a link and a card of another project", async () => {
  await page.setViewportSize({ width: 1700, height: 1100 });
  await openCardsIn(PANEL);
  await command(page, "projects");
  await panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "A little more possibility" }) }).last().getByText("Calendar", { exact: true }).click();
  const mode = inTab().locator("#calendar-mode");
  await mode.waitFor({ state: "attached", timeout: 8000 });
  await mode.selectOption("week", { force: true });
  await inTab().locator(".calendar-timed-card:visible", { hasText: "Feed the cat" }).first().locator('[data-action="task-open"]').click();
  await expect(title()).toHaveValue("Feed the cat");
  await expect(tabTitle()).toHaveText("Calendar");
  await shot(page, "card-panel-week");
  const words = editor().locator(".task-description [contenteditable=true]").first();
  await words.press("Control+End");
  await words.pressSequentially(" Also the dog.");
  await expect.poll(async () => fs.readFile(await note("Feed the cat"), "utf8"), { timeout: 8000 }).toContain("Also the dog.");
  const own = /^id: (.+)$/m.exec(await fs.readFile(await note(TITLE), "utf8"))[1];
  for (const [feature, project, id, name] of [["note-open", "", own, TITLE], ["global-open", far.project, far.id, "Their card"]]) { // as a comment draws a link, and as Capacity draws a card of another project
    await inTab().locator("body").evaluate((body, { feature, project, id }) => {
      const card = body.appendChild(document.createElement("button"));
      Object.assign(card.dataset, { [feature === "note-open" ? "action" : "feature"]: feature, project: project || location.hash.split("/")[1], id });
      card.click();
    }, { feature, project, id });
    await expect(title()).toHaveValue(name);
  }
  await expect(page.locator(".workspace-leaf.mod-active .view-header-title-parent")).toContainText("Their project"); // the tab goes along, as the page of the app does
  expect(await notes()).toBe(0);
  noFaults();
});
});
