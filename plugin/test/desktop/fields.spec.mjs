// The note of a card changes in place: its title, its fields, its subtasks, and the panel "Card details".
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, inTab, noFaults, openPlace, page, phone, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let made;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), { id } = (await store.list()).projects[0];
  await store.mutate(async () => {
    const organisation = await store.getOrganisation("o-default");
    await store.updateOrganisation("o-default", { revision: organisation.revision, people: [{ id: "m-ada00001", name: "Ada" }, { id: "m-bob00001", name: "Bob" }] });
    const project = (await store.snapshot(id)).project;
    await store.updateProject(id, { revision: project.revision, people: ["m-ada00001", "m-bob00001"] });
    made = { card: await store.createTask(id, { title: "Dig the bed", type: "task", body: "The first line.\n\nThe last line.\n" }), other: await store.createTask(id, { title: "Plant", type: "task" }) };
  });
  store.close();
});

const file = (card) => path.join(vault, "Pencils", card.file), text = (card) => fs.readFile(file(card), "utf8");
const note = () => page.locator(".pencils-card"), head = () => note().locator(".cm-sizer > .pencils-head"), foot = () => note().locator(".cm-sizer > .pencils-foot"), field = (name) => head().locator(`button[data-field="${name}"]`);
const open = async (card) => { await page.evaluate((name) => window.app.workspace.getMostRecentLeaf().openFile(window.app.vault.getAbstractFileByPath(name), { active: true }), `Pencils/${card.file}`); await expect(head().locator("h1")).toHaveText(card.title, { timeout: 8000 }); };
const choose = async (name, value) => { await field(name).click(); await page.locator(".menu-item", { hasText: value }).click(); };
const panel = () => page.locator('.workspace-leaf-content[data-type="pencils-card"]'), editor = () => panel().locator("iframe[data-page]").contentFrame().locator(".task-dialog");

test("two quick edits of one card are both saved", async () => {
  await open(made.card);
  await page.evaluate(([project, id]) => { // two menus are not as quick as this
    const { pencils } = window.app.workspace.getLeavesOfType("pencils-projects")[0].view;
    return Promise.all([{ status: "in-progress" }, { priority: "urgent" }].map((change) => pencils.edit(project, "tasks", id, change)));
  }, [made.card.project, made.card.id]);
  await expect.poll(() => text(made.card)).toMatch(/status: in-progress[^]*priority: urgent|priority: urgent[^]*status: in-progress/);
  noFaults();
});

test("a year that a person types is saved when it is complete", async () => {
  await open(made.card);
  const due = head().locator('input[data-field="due"]');
  await due.evaluate((input) => input.showPicker = () => {});
  await due.focus();
  await page.keyboard.type("01052027");
  await page.keyboard.press("Enter");
  await expect.poll(() => text(made.card)).toMatch(/^due: "?2027-0(1-05|5-01)"?$/m);
  noFaults();
});

test("a menu changes a field, and the store decides what the menu has", async () => {
  await open(made.card);
  await shot(page, "card-fields");
  for (const [name, value, line] of [["status", "In progress", "status: in-progress"], ["priority", "Urgent", "priority: urgent"], ["assignee", "Bob", "assignee_id: m-bob00001"], ["type", "Bug", "type: bug"]]) {
    await choose(name, value);
    await expect.poll(() => text(made.card), name).toContain(line);
    await expect(field(name)).toHaveText(value);
  }
  expect(await text(made.card)).toContain('assignee: "Bob"');
  await field("assignee").click();
  await expect(page.locator(".menu-item")).toHaveText(["Nobody", "Ada", "Bob"]);
  await shot(page, "card-menu");
  await page.locator(".menu-item", { hasText: "Nobody" }).click();
  await expect(field("assignee")).toHaveText("Person");
  noFaults();
});

test("a new tag, and a tag that goes away", async () => {
  await open(made.card);
  await choose("tags", "New tag…");
  await page.locator(".modal input").fill("#spring");
  await page.keyboard.press("Enter");
  await expect(field("tags")).toHaveText("#spring");
  expect(await text(made.card)).toMatch(/tags:\n\s+- spring\n/);
  await choose("tags", "#spring");
  await expect(field("tags")).toHaveText("Tags");
  noFaults();
});

test("a date from the calendar of the device, and a date that the store refuses", async () => {
  await open(made.card);
  const input = (name) => field(name).locator("input");
  await input("due").fill("2026-12-31");
  await input("due").blur();
  await expect.poll(() => text(made.card)).toMatch(/^due: "?2026-12-31"?$/m);
  await expect(field("due")).toContainText("Due 31 Dec");
  await input("start").fill("2027-01-05"); // after the end
  await input("start").blur();
  await expect(page.locator(".notice")).toBeVisible();
  await expect(field("start")).toHaveText("Start");
  await expect(input("start")).toHaveValue("");
  await input("due").fill("");
  await input("due").blur();
  await expect(field("due")).toHaveText("Due");
  noFaults();
});

test("the title changes in place, and the names for links follow it", async () => {
  await open(made.card);
  const title = head().locator("h1");
  await title.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Dig the north bed");
  await page.keyboard.press("Enter");
  await expect.poll(() => text(made.card)).toContain("title: Dig the north bed");
  expect(await text(made.card)).toMatch(/aliases:\n(\s+- .*\n)*\s+- Dig the north bed\n/);
  await expect(tabTitle()).toHaveText("Dig the north bed");
  await title.click();
  await page.keyboard.type("Not this");
  await page.keyboard.press("Escape");
  await expect(title).toHaveText("Dig the north bed");
  await title.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await expect(title, "a card has a title").toHaveText("Dig the north bed");
  noFaults();
});

test("a text that a person just typed stays, with its cursor, when a field changes", async () => {
  await open(made.card);
  await note().locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Typed now.");
  const cursor = () => page.evaluate(() => window.app.workspace.activeEditor.editor.getCursor()), before = await cursor();
  await choose("priority", "Urgent");
  await expect.poll(() => text(made.card)).toContain("priority: urgent");
  await page.waitForTimeout(2500); // Obsidian saves two seconds after the last key
  const now = await text(made.card);
  expect([now.includes("Typed now."), now.includes("priority: urgent")]).toEqual([true, true]);
  expect(await page.evaluate(() => window.app.workspace.getActiveFileView().editor.getCursor())).toEqual(before);
  noFaults();
});

test("subtasks: two new ones without a click between them, one is done, and one opens", async () => {
  await open(made.card);
  const add = foot().locator(".pencils-add");
  await add.click();
  for (const [title, count] of [["Fork", 1], ["Compost", 2]]) {
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await expect(foot().locator(".tree-item-self", { hasText: `Subtasks 0 of ${count}` })).toBeVisible();
    await expect(add).toBeFocused();
  }
  await foot().getByRole("checkbox").first().click();
  await expect(foot()).toContainText("Subtasks 1 of 2");
  await expect(foot().getByRole("checkbox", { checked: true })).toHaveCount(1);
  await shot(page, "card-subtasks");
  await foot().getByText("Compost").click();
  await expect(head().locator("h1")).toHaveText("Compost");
  await expect(head().locator('[data-field="parent"]')).toContainText("Dig the bed");
  noFaults();
});

test("the panel has the rest of the card: a comment, and it follows the card of the note", async () => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await open(made.card);
  await field("details").click();
  await expect(editor()).toBeVisible({ timeout: 8000 });
  for (const part of [".task-title-row", ".task-description", ".task-fields", ".task-tags"]) await expect(editor().locator(part), part).toBeHidden();
  await shot(page, "card-details");
  await open(made.other);
  await expect(editor().locator("#task-form")).toHaveAttribute("data-id", made.other.id, { timeout: 8000 });
  await page.evaluate((name) => window.app.vault.delete(window.app.vault.getAbstractFileByPath(name)), `Pencils/${made.other.file}`); // Obsidian returns to the note before
  await expect(editor().locator("#task-form")).toHaveAttribute("data-id", made.card.id, { timeout: 8000 });
  await page.evaluate((name) => window.app.vault.delete(window.app.vault.getAbstractFileByPath(name)), `Pencils/${made.card.file}`);
  await expect(panel()).toContainText("Open a card to see its details.");
  noFaults();
});

test("a wrong property shows its reason, stays as it is, and goes away with a correct one", async () => {
  await open(made.card);
  const right = await text(made.card), wrong = right.replace(/^priority: .*$/m, "priority: soon");
  await fs.writeFile(file(made.card), wrong);
  const warning = page.locator(`${active} .cm-sizer > .pencils-head .pencils-warning`);
  await expect(warning).toContainText("Invalid priority");
  await shot(page, "card-warning");
  await page.waitForTimeout(400);
  expect(await text(made.card)).toBe(wrong);
  await fs.writeFile(file(made.card), right.replace(/^priority: .*$/m, "priority: low"));
  await expect(field("priority")).toHaveText("Low");
  await expect(warning).toHaveCount(0);
  noFaults();
});

test("on a phone the fields and the subtasks fit, and a menu changes a field", async () => {
  await phone();
  await open(made.card);
  const width = await page.evaluate(() => window.innerWidth);
  const ends = await head().locator(".pencils-fields > *").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().right)); // in one step: the card can draw them again
  expect(ends.length).toBeGreaterThan(3);
  expect(Math.max(...ends)).toBeLessThanOrEqual(width);
  await shot(page, "phone-fields");
  await note().locator(".cm-scroller").evaluate((one) => { one.scrollTop = 9999; });
  const [last, bar] = [await foot().boundingBox(), await page.locator(".mobile-navbar").boundingBox()];
  expect(last.y + last.height, "the subtasks are above the bar").toBeLessThanOrEqual(bar.y);
  await note().locator(".cm-scroller").evaluate((one) => { one.scrollTop = 0; });
  await choose("priority", "High");
  await expect(field("priority")).toHaveText("High");
  await field("details").click();
  await expect(editor()).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600); // the drawer moves
  await shot(page, "phone-details");
  noFaults();
});
