// Owner request F0.23-48: a right click on a card opens the card's own menu beside the pointer, in
// every view: Open card, then its fields in the project's order (Type, Assignee, Status, Priority,
// Dates, Tags), each with a submenu, then Copy ID, Duplicate, Archive and Delete. Status offers only
// the moves the workflow allows. Table's selected rows change together. The menu key or Shift+F10
// opens it from the keyboard; text being edited keeps the browser's menu.
import { test, expect, useApp } from "../fixtures.mjs";
import { DEFAULT_SCHEMA } from "../../server/model.js";

const app = useApp(async (store) => {
  const organisation = await store.createOrganisation({ title: "Card menu org", people: [{ id: "priya", name: "Priya Shah" }, { id: "sam", name: "Sam Okafor" }], teams: [] });
  const project = await store.createProject({
    title: "Card menu", key: "CM", organisation: organisation.id, people: ["priya", "sam"],
    // From To do a card may go back to Backlog or on to In progress, not straight to Review or Done.
    schema: { ...DEFAULT_SCHEMA, tags: [{ name: "design" }, { name: "build" }], transitions: { backlog: ["todo"], todo: ["backlog", "in-progress"], "in-progress": ["todo", "review"], review: ["in-progress", "done"], done: ["review"] } },
  });
  const cards = [];
  for (const title of ["Alpha", "Bravo", "Charlie", "Delta"]) cards.push(await store.createTask(project.id, { title, status: "todo", priority: "medium" }));
  const off = await store.createProject({ title: "Fields off", key: "FO", schema: { ...DEFAULT_SCHEMA, off: ["priority", "tags"] } });
  const plain = await store.createTask(off.id, { title: "Plain card", status: "todo" });
  // Enforced placement: a Story needs a parent, so a card without one can't become a Story.
  const types = DEFAULT_SCHEMA.types;
  const ruled = await store.createProject({ title: "Ruled", key: "RU", schema: { ...DEFAULT_SCHEMA, hierarchy: { mode: "enforced", roots: types.filter((t) => t !== "story"), children: Object.fromEntries(types.map((t) => [t, [...types]])) } } });
  const root = await store.createTask(ruled.id, { title: "Root card", type: "task" });
  return { project, cards, off, plain, ruled, root };
});
test.use({ viewportSize: { width: 1400, height: 900 } });

const menu = (page) => page.getByRole("dialog", { name: /^(Card actions|\d+ cards)$/ });
// A field row is named for its field, then its value.
const row = (page, name) => menu(page).getByRole("button", { name: new RegExp(`^${name}(\\s|$)`) }).first();
const sub = (page, name) => menu(page).getByRole("group", { name });
const saved = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id);
async function reset() {
  for (const t of (await app.store.snapshot(app.project.id)).tasks)
    await app.store.updateTask(app.project.id, t.id, { revision: t.revision, status: "todo", priority: "medium", assignee: "", tags: [], archived: false });
}
async function rightClick(page, target) {
  const box = await target.boundingBox();
  const at = { x: box.x + Math.min(30, box.width / 2), y: box.y + box.height / 2 };
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect(menu(page)).toBeVisible();
  return at;
}
const listRow = (page, t) => page.locator(`.task-row[data-task-order-row="${t.id}"]`);

test("a right click on a List row opens the card menu beside the pointer, its fields in the project's order", { tag: "@gate" }, async ({ page }) => {
  await reset();
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const at = await rightClick(page, listRow(page, app.cards[0]).locator(".task-id"));
  await expect(menu(page).locator(":scope > section > button, :scope > button")).toHaveText([
    /^Open card/, /^Type\s*Task/, /^Assignee\s*None/, /^Status\s*To do/, /^Priority\s*Medium/, /^Dates\s*None/, /^Tags\s*None/,
    /^Copy ID\s*CM-1/, /^Duplicate$/, /^Archive$/, /^Delete$/,
  ]);
  const box = await menu(page).boundingBox();
  expect(Math.abs(box.x - at.x) <= 8 && box.y >= at.y - 1 && box.y - at.y <= 12, JSON.stringify({ box, at })).toBe(true);
  // Rows edge to edge in the shared menu padding.
  expect(await menu(page).evaluate((el) => getComputedStyle(el).paddingTop)).toBe("4px");
  // Status: the workflow's moves from To do; Review and Done can't be chosen from here.
  await row(page, "Status").hover();
  await expect(sub(page, "Status")).toBeVisible();
  await expect(sub(page, "Status").getByRole("button")).toHaveText(["Backlog", "To do", "In progress", "In review", "Done"]);
  await expect(sub(page, "Status").getByRole("button", { name: "In review" })).toBeDisabled();
  await expect(sub(page, "Status").getByRole("button", { name: "To do" })).toHaveAttribute("aria-current", "true");
  // Beside its row, not over the menu.
  const [m, s] = [await menu(page).boundingBox(), await sub(page, "Status").boundingBox()];
  expect(s.x >= m.x + m.width - 6 || s.x + s.width <= m.x + 6, JSON.stringify({ m, s })).toBe(true);
  await sub(page, "Status").getByRole("button", { name: "In progress" }).click();
  await expect(menu(page)).toBeHidden();
  await expect.poll(async () => (await saved(app.cards[0].id)).status).toBe("in-progress");
  await expect(listRow(page, app.cards[0]).locator(".row-status")).toHaveText(/In progress/);
});

test("from the keyboard, Shift+F10 opens the menu, arrows reach a submenu and Escape steps back", async ({ page }) => {
  await reset();
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const id = listRow(page, app.cards[1]).locator(".task-id");
  await id.focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toBeVisible();
  await expect(row(page, "Open card")).toBeFocused();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  await expect(row(page, "Priority")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(sub(page, "Priority").getByRole("button").first()).toBeFocused();
  // Escape closes only the submenu, back on its row; a second Escape closes the menu, back on the card.
  await page.keyboard.press("Escape");
  await expect(sub(page, "Priority")).toBeHidden();
  await expect(row(page, "Priority")).toBeFocused();
  await expect(row(page, "Priority")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(sub(page, "Priority").getByRole("button").first()).toBeFocused();
  await expect(sub(page, "Priority").getByRole("button")).toHaveText(["Urgent", "High", "Medium", "Low", "Lowest"]);
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeHidden();
  await expect.poll(async () => (await saved(app.cards[1].id)).priority).toBe("urgent");
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(listRow(page, app.cards[1]).locator(".task-id")).toBeFocused();
});

test("a title being edited keeps the browser's menu", async ({ page }) => {
  await reset();
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const title = listRow(page, app.cards[0]).locator('[data-row-field="title"]');
  await title.click();
  await expect(title).toBeFocused();
  const prevented = await title.evaluate((el) => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(menu(page)).toHaveCount(0);
});

test("on Kanban, Assignee filters the project's people and Tags tick on and off with the menu open", async ({ page }) => {
  await reset();
  await page.goto(`${app.base}/#project/${app.project.id}/kanban`);
  const card = page.locator(`[data-drag-task="${app.cards[2].id}"]`);
  await rightClick(page, card.locator(".card-top"));
  await row(page, "Assignee").click();
  const people = sub(page, "Assignee");
  const names = () => people.getByRole("button").evaluateAll((els) => els.map((el) => el.textContent.trim()));
  // Each person after their short name.
  await expect.poll(names).toEqual(["Unassigned", "PriPriya Shah", "SamSam Okafor"]);
  await people.getByRole("searchbox", { name: "Filter people" }).fill("sam");
  await expect.poll(names).toEqual(["SamSam Okafor"]);
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeHidden();
  await expect.poll(async () => (await saved(app.cards[2].id)).assignee).toBe("Sam Okafor");
  await rightClick(page, card.locator(".card-top"));
  await row(page, "Tags").click();
  await sub(page, "Tags").getByRole("checkbox", { name: "design" }).check();
  await expect.poll(async () => (await saved(app.cards[2].id)).tags).toEqual(["design"]);
  await sub(page, "Tags").getByRole("checkbox", { name: "build" }).check();
  await expect.poll(async () => (await saved(app.cards[2].id)).tags).toEqual(["design", "build"]);
  await expect(sub(page, "Tags"), "the menu stays open for more tags").toBeVisible();
  await sub(page, "Tags").getByRole("checkbox", { name: "design" }).uncheck();
  await expect.poll(async () => (await saved(app.cards[2].id)).tags).toEqual(["build"]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
});

test("Table's selected rows change together; a row outside the selection changes alone", async ({ page }) => {
  await reset();
  await page.goto(`${app.base}/#project/${app.project.id}/table`);
  const key = (i) => page.locator(`tr[data-table-task]:nth-of-type(${i + 1}) td[data-column-key="key"]`);
  await expect(key(3)).toBeVisible();
  const [from, to] = [await key(0).boundingBox(), await key(2).boundingBox()];
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("td.range-selected")).toHaveCount(3);
  const picked = await page.locator("tr[data-table-task]").evaluateAll((rows) => rows.slice(0, 3).map((r) => r.dataset.tableTask));
  // A right click inside the range keeps it.
  await rightClick(page, page.locator(`tr[data-table-task]:nth-of-type(2) td[data-column-key="title"]`));
  await expect(menu(page)).toHaveAccessibleName("3 cards");
  await expect(page.locator("td.range-selected")).toHaveCount(3);
  await expect(row(page, "Open card")).toHaveCount(0);
  await expect(row(page, "Dates"), "dates are set card by card").toHaveCount(0);
  await row(page, "Priority").click();
  await sub(page, "Priority").getByRole("button", { name: "High" }).click();
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.filter((t) => t.priority === "high").map((t) => t.id).sort()).toEqual([...picked].sort());
  // Outside the range: that card alone.
  const last = await page.locator("tr[data-table-task]:nth-of-type(4)").getAttribute("data-table-task");
  await rightClick(page, page.locator(`tr[data-table-task]:nth-of-type(4) td[data-column-key="key"]`));
  await expect(menu(page)).toHaveAccessibleName("Card actions");
  await row(page, "Priority").click();
  await sub(page, "Priority").getByRole("button", { name: "Low", exact: true }).click();
  await expect.poll(async () => (await saved(last)).priority).toBe("low");
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.filter((t) => t.priority === "high").length).toBe(3);
});

test("Copy ID, Archive, Duplicate and Delete act on the card; Delete asks first and moves it to Trash", async ({ page, context }) => {
  await reset();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await rightClick(page, listRow(page, app.cards[3]).locator(".task-id"));
  await row(page, "Copy ID").click();
  await expect(page.locator(".toast").last()).toHaveText(/CM-4 copied/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("CM-4");
  await rightClick(page, listRow(page, app.cards[3]).locator(".task-id"));
  await row(page, "Archive").click();
  await expect.poll(async () => (await saved(app.cards[3].id)).archived).toBe(true);
  await expect(listRow(page, app.cards[3])).toHaveCount(0);
  await app.store.updateTask(app.project.id, app.cards[3].id, { revision: (await saved(app.cards[3].id)).revision, archived: false });
  await page.reload();
  await rightClick(page, listRow(page, app.cards[3]).locator(".task-id"));
  await row(page, "Duplicate").click();
  await expect(page.locator("#task-form .title-input")).toHaveValue("Delta (copy)");
  const copy = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.title === "Delta (copy)");
  expect(copy).toBeTruthy();
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-form")).toHaveCount(0);
  await rightClick(page, page.locator(`.task-row[data-task-order-row="${copy.id}"] .task-id`));
  await row(page, "Delete").click();
  const confirm = page.getByRole("alertdialog", { name: "Delete this card?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete card" }).click();
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.some((t) => t.id === copy.id)).toBe(false);
  await expect(page.locator(`.task-row[data-task-order-row="${copy.id}"]`)).toHaveCount(0);
});

test("fields the project turned off have no row", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.off.id}/list`);
  await rightClick(page, page.locator(`.task-row[data-task-order-row="${app.plain.id}"] .task-id`));
  await expect(row(page, "Status")).toBeVisible();
  await expect(row(page, "Priority")).toHaveCount(0);
  await expect(row(page, "Tags")).toHaveCount(0);
});

test("clicking the field whose choices hovering opened keeps them open", async ({ page }) => {
  await reset();
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await rightClick(page, listRow(page, app.cards[0]).locator(".task-id"));
  await row(page, "Status").hover();
  await expect(sub(page, "Status")).toBeVisible();
  await row(page, "Status").click();
  await expect(sub(page, "Status")).toBeVisible();
  await expect(row(page, "Status")).toHaveAttribute("aria-expanded", "true");
  // Moving on through the choices keeps them, even across another row on the way.
  await row(page, "Priority").hover();
  await sub(page, "Status").hover();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200))); // past the hover delay: nothing should change
  await expect(sub(page, "Status")).toBeVisible();
});

test("Type offers only the types the project's placement rules allow", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.ruled.id}/list`);
  await rightClick(page, page.locator(`.task-row[data-task-order-row="${app.root.id}"] .task-id`));
  await row(page, "Type").click();
  await expect(sub(page, "Type").getByRole("button", { name: "Story", exact: true })).toBeDisabled();
  await expect(sub(page, "Type").getByRole("button", { name: "Bug", exact: true })).toBeEnabled();
});

test("Copy ID works without the clipboard API, as over plain HTTP on the local network", async ({ page }) => {
  await reset();
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined, configurable: true });
    window.copied = [];
    document.addEventListener("copy", () => window.copied.push(String(document.getSelection() || document.activeElement?.value?.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd))));
  });
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await rightClick(page, listRow(page, app.cards[1]).locator(".task-id"));
  await row(page, "Copy ID").click();
  await expect(page.locator(".toast").last()).toHaveText(/CM-2 copied/);
  expect(await page.evaluate(() => window.copied)).toEqual(["CM-2"]);
  await expect(listRow(page, app.cards[1]).locator(".task-id"), "focus back on the card").toBeFocused();
});
