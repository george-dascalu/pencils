// The note of a card changes in place: its title, its fields, its subtasks, and the panel "Card details".
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, inTab, noFaults, openPlace, page, phone, placeOf, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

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

const file = (card) => path.join(vault, "Pencils", placeOf(card)), text = (card) => fs.readFile(file(card), "utf8");
const note = () => page.locator(".pencils-card"), head = () => note().locator(".cm-sizer > .pencils-head"), foot = () => note().locator(".cm-sizer > .pencils-foot"), field = (name) => head().locator(`button[data-field="${name}"]`);
const open = async (card) => { await page.evaluate((name) => window.app.workspace.getMostRecentLeaf().openFile(window.app.vault.getAbstractFileByPath(name), { active: true }), `Pencils/${placeOf(card)}`); await expect(head().locator("h1")).toHaveText(card.title, { timeout: 8000 }); };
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

// Owner's review, 31 December 2026: three dots had three meanings, and the choices had no colour.
test("the status has a dot, the priority has its arrow and the person has no mark, on the card and in the menus", async () => {
  await open(made.card);
  await choose("assignee", "Ada");
  await choose("priority", "High");
  const color = (one) => one.evaluate((mark) => getComputedStyle(mark)[mark.firstChild ? "color" : "backgroundColor"]), mark = (name) => field(name).locator(".pencils-mark");
  await expect(mark("priority").locator("svg")).toHaveClass(/lucide-arrow-up/);
  await expect(mark("status")).toHaveCSS("border-radius", "50%");
  await expect(mark("assignee")).toHaveCount(0);
  const now = await color(mark("status")), high = await color(mark("priority"));
  await field("status").click();
  const items = page.locator(".menu-item:not([data-section=close])");
  await expect(items.locator(".pencils-mark")).toHaveCount(await items.count());
  expect(await color(items.filter({ hasText: "To do" }).locator(".pencils-mark")), "the same colour as on the card").toBe(now);
  await page.keyboard.press("Escape");
  await field("priority").click();
  expect(await color(items.filter({ hasText: "High" }).locator(".pencils-mark"))).toBe(high);
  noFaults();
});

test("the fields, the subtasks and the text start at one edge", async () => {
  await open(made.card);
  await foot().locator(".pencils-add").click();
  await page.keyboard.type("Fork");
  await page.keyboard.press("Enter");
  await expect(foot().getByRole("checkbox")).toBeVisible();
  const lefts = await note().first().evaluate((one) => {
    const of = (name) => { const range = document.createRange(), el = one.querySelector(`.cm-sizer ${name}`); range.selectNodeContents(el); return (el.matches("svg, input") ? el : range).getBoundingClientRect().left; };
    return { text: of(".cm-line"), title: of("h1"), key: of("[data-field=key]"), heading: of(".pencils-foot > :first-child"), circle: of("[role=checkbox] svg"), plus: of(".pencils-new svg"), subtask: of("[data-id] .tree-item-inner"), add: of(".pencils-add") };
  });
  for (const name of ["title", "key", "heading", "circle", "plus"]) expect(Math.abs(lefts[name] - lefts.text), `${name} ${JSON.stringify(lefts)}`).toBeLessThanOrEqual(1.5);
  expect(Math.abs(lefts.add - lefts.subtask), JSON.stringify(lefts)).toBeLessThanOrEqual(1.5);
  noFaults();
});

test("a card with no text says that a person can write there, until the first letter", async () => {
  await open(made.other);
  const hint = () => note().locator(".cm-content .cm-line").first().evaluate((line) => getComputedStyle(line, "::before").content);
  expect(await hint()).toBe('"Write a description"');
  await note().locator(".cm-content").click();
  expect(await hint(), "it stays while the cursor waits").toBe('"Write a description"');
  await page.keyboard.type("W");
  await expect.poll(hint).toBe("none");
  await page.keyboard.press("Backspace");
  await expect.poll(hint).toBe('"Write a description"');
  await page.keyboard.type("Water it.");
  await expect.poll(() => text(made.other)).toMatch(/---\n\s*Water it\./);
  expect(await text(made.other)).not.toContain("Write a description");
  await open(made.card);
  expect(await hint()).toBe("none");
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
  const file = path.join(path.dirname(placeOf(made.card)), `${made.card.key} Dig the north bed.md`), now = () => fs.readFile(path.join(vault, "Pencils", file), "utf8").catch(() => "");
  await expect.poll(now, "the file has the ID and the new title as its name").toContain("title: Dig the north bed");
  await expect(fs.access(path.join(vault, "Pencils", placeOf(made.card)))).rejects.toThrow("ENOENT");
  expect(await page.evaluate(() => window.app.workspace.getActiveFile().path), "the tab goes along").toBe(`Pencils/${file}`);
  expect(await now()).toMatch(/aliases:\n(\s+- .*\n)*\s+- Dig the north bed\n/);
  await expect(tabTitle()).toHaveText(`${made.card.key} Dig the north bed`);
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
  await page.evaluate((name) => window.app.vault.delete(window.app.vault.getAbstractFileByPath(name)), `Pencils/${placeOf(made.other)}`); // Obsidian returns to the note before
  await expect(editor().locator("#task-form")).toHaveAttribute("data-id", made.card.id, { timeout: 8000 });
  await page.evaluate((name) => window.app.vault.delete(window.app.vault.getAbstractFileByPath(name)), `Pencils/${placeOf(made.card)}`);
  await expect(panel()).toContainText("Open a card to see its details.");
  noFaults();
});

// Owner's review, 31 December 2026: two rows of icons came before the first content.
for (const kind of ["the desktop", "a phone"]) test(`on ${kind} the details have one row: the parts at the left, and a menu with names at the right`, async () => {
  if (kind === "a phone") await phone(); else await page.setViewportSize({ width: 1500, height: 900 });
  await open(made.card);
  await page.evaluate(() => window.app.commands.executeCommandById("pencils:card-details"));
  const row = editor().locator(".task-editor-header-row"), more = row.getByRole("button", { name: "More actions" });
  await expect(more).toBeVisible({ timeout: 8000 });
  await expect(row.getByRole("button", { name: "Delete card" })).toBeHidden();
  const place = await row.evaluate((one) => { const box = (name) => one.querySelector(name).getBoundingClientRect(), all = one.getBoundingClientRect(), [first, last] = [box("[data-editor-pane]"), box("[data-host=more]")]; return { level: Math.abs(first.top - last.top), left: first.left - all.left, right: all.right - last.right, height: all.height }; });
  expect(place.level).toBeLessThanOrEqual(1);
  expect(Math.max(place.left, place.right)).toBeLessThanOrEqual(16);
  expect(place.height).toBeLessThan(kind === "a phone" ? 64 : 48);
  await more.click();
  await expect(page.locator(".menu-item:not([data-section=close])")).toHaveText(["Duplicate card", "Archive card", "Delete card"]);
  await page.locator(".menu-item", { hasText: "Archive card" }).click();
  await expect.poll(() => text(made.card)).toContain("archived: true");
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
  noFaults();
});

for (const kind of ["the desktop", "a phone"]) test(`on ${kind} the subtasks come directly after the text, with the space for a scroll below them`, async () => {
  if (kind === "a phone") await phone();
  await open(made.card);
  const line = note().locator(".cm-line", { hasText: "The last line." }), box = async (one) => { const { y, height } = await one.boundingBox(); return { y, end: y + height }; };
  await expect.poll(async () => (await box(foot())).y - (await box(line)).end).toBeLessThan(60);
  if (kind === "a phone") expect((await box(foot())).end, "above the bar, with no scroll").toBeLessThan((await box(page.locator(".mobile-navbar"))).y);
  await shot(page, kind === "a phone" ? "phone-subtasks" : "card-text");
  const free = await note().locator(".cm-scroller").evaluate((one) => (one.scrollHeight + one.getBoundingClientRect().top - one.scrollTop - one.querySelector(".pencils-foot").getBoundingClientRect().bottom) / one.clientHeight);
  expect(free, "the last line can move to the middle of the screen").toBeGreaterThan(0.4);
  // A press in that space writes at the end of the text, as in each note of Obsidian.
  const last = await foot().boundingBox();
  await page.mouse.click(last.x + 60, last.y + last.height + 60);
  await page.keyboard.type(" And more.");
  await expect.poll(() => text(made.card)).toMatch(/The last line\.\s+And more\./);
  // A card with no text: a press below the fields starts it.
  await open(made.other);
  const { x, y, height } = await head().boundingBox();
  await page.mouse.click(x + 60, y + height + 70);
  await page.keyboard.type("Water it.");
  await expect.poll(() => text(made.other)).toContain("Water it.");
  noFaults();
});

test("with the backlinks in the note, they come directly after the subtasks", async () => {
  await open(made.card);
  await page.evaluate(() => { const { leaf } = window.app.workspace.getMostRecentLeaf().view, state = leaf.getViewState(); state.state.backlinks = true; return leaf.setViewState(state); });
  const links = note().locator(".cm-sizer > .embedded-backlinks"), top = async (one) => (await one.boundingBox()).y;
  await expect(links).toBeVisible();
  test.skip(!await note().locator(".cm-sizer.has-backlinks").count(), "Obsidian 1.12 puts them above the subtasks");
  await expect.poll(async () => await top(links) - await top(foot())).toBeLessThan(120);
  expect(await top(links)).toBeGreaterThan(await top(foot()));
  noFaults();
});

test("on a phone the right drawer has the details while a card is open, and then the panel from before", async () => {
  await phone();
  const drawer = page.locator(".workspace-drawer.mod-right"), shown = () => page.evaluate(() => { const { rightSplit } = window.app.workspace; return rightSplit.children[rightSplit.currentTab].getViewState().type; });
  const toggle = async (open) => { await page.evaluate(() => window.app.commands.executeCommandById("app:toggle-right-sidebar")); await expect(drawer).toBeVisible({ visible: open }); };
  const before = await shown();
  expect(before).not.toBe("pencils-card");
  await open(made.card);
  await expect(field("details")).toHaveCount(0);
  await page.locator(`${active} [aria-label="More options"]`).click(); // a swipe opens the drawer too, but nothing shows that
  const lines = await page.locator(".menu-item").allTextContents();
  const at = lines.indexOf("Card details"), rename = lines.findIndex((line) => line.startsWith("Rename"));
  expect(at, "at the top, below the lines of the page").toBeGreaterThan(-1);
  expect(at).toBeLessThan(3);
  expect(at, "above the lines of the file").toBeLessThan(rename);
  await page.locator(".menu-item", { hasText: "Card details" }).click();
  await expect(editor()).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600); // the drawer moves
  await shot(page, "phone-details");
  await toggle(false);
  await open(made.other);
  await toggle(true);
  await expect(editor().locator("#task-form")).toHaveAttribute("data-id", made.other.id, { timeout: 8000 });
  await toggle(false);
  await openPlace("List");
  await expect.poll(shown).toBe(before);
  // The panel that a person chooses stays, also for the next card.
  await open(made.other);
  await expect.poll(shown).toBe("pencils-card");
  await page.evaluate(() => { const { rightSplit } = window.app.workspace; rightSplit.selectTab(rightSplit.children.find((leaf) => leaf.getViewState().type === "outline")); });
  await open(made.card);
  await page.waitForTimeout(400);
  expect(await shown()).toBe("outline");
  // A restart with the details as the chosen panel: away from the cards, the drawer has another one.
  await page.evaluate(() => { const { rightSplit } = window.app.workspace; rightSplit.selectTab(rightSplit.children.find((leaf) => leaf.getViewState().type === "pencils-card")); });
  await page.waitForTimeout(2500); // Obsidian saves its layout
  await page.reload();
  await page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"]);
  await expect(head().locator("h1")).toHaveText("Dig the bed");
  expect(await shown()).toBe("pencils-card");
  await openPlace("List");
  await expect.poll(shown).not.toBe("pencils-card");
  noFaults();
});
