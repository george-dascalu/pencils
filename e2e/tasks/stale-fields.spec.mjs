// A card field that shows an older value than the page's record. A save that merges another writer's
// change gives the page the joined record, and a field in use, a Table cell or an open date editor
// still shows the old value. The next edit starts from what the field showed: it keeps the other
// writer's change, or it goes to Recovery & backups for review.
import { test, expect, useApp } from "../fixtures.mjs";
import { DEFAULT_SCHEMA } from "../../server/model.js";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Stale fields", key: "SF", schema: { ...DEFAULT_SCHEMA, fields: [{ id: "site", name: "Site", type: "text" }, { id: "ref", name: "Ref", type: "text" }] } }) }));
const saved = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id);
const anotherWriter = async (card, changes) => app.store.updateTask(app.project.id, card.id, { revision: (await saved(card.id)).revision, ...changes });
// The live refresh gets no answer: the page learns of the other writer's change only from its own save, and the view is
// not drawn again after it (stale-views.spec.mjs has the draw).
const noLiveUpdates = (page) => page.route(/\/delta\?since=/, () => {});
// Lets the first `free` saves of a card go, and holds each later one until the test lets it go.
async function holdSaves(page, card, free = 0) {
  const saves = { held: [], open: false, all: () => { saves.open = true; saves.held.forEach((go) => go()); } };
  await page.route(`**/api/projects/${app.project.id}/tasks/${card.id}`, async (route) => {
    if (route.request().method() === "PATCH" && !saves.open && free-- <= 0) await new Promise((go) => saves.held.push(go));
    await route.continue();
  });
  return saves;
}
// The save of the priority finds no server and waits in this browser.
async function priorityWaits(page, card) {
  const url = `**/api/projects/${app.project.id}/tasks/${card.id}`;
  await page.route(url, (route) => route.abort());
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="priority"]`).selectOption("urgent");
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease") && localStorage[key].includes('"error":"')));
  await page.unroute(url);
}
const setDate = (field, value) => field.evaluate((input, value) => { input.value = value; for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true })); }, value);
const problem = (page) => page.locator(".app-save-warning");
async function open(page, view, values) {
  const card = await app.store.createTask(app.project.id, values);
  await noLiveUpdates(page);
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  return card;
}

test("a name typed in a List row that a merged save left old goes to review", async ({ page }) => {
  const card = await open(page, "list", { title: "Old name", priority: "low" });
  const row = page.locator(`[data-task-order-row="${card.id}"]`), title = row.locator('[data-row-field="title"]');
  await expect(title).toHaveValue("Old name");
  await anotherWriter(card, { title: "Their name" });
  // The save of the priority waits until the caret is in the name.
  const saves = await holdSaves(page, card);
  await row.locator('[data-row-field="priority"]').selectOption("urgent");
  await title.click();
  await page.keyboard.press("End");
  saves.all();
  await expect.poll(async () => (await saved(card.id)).priority).toBe("urgent");
  await expect(problem(page)).toBeHidden();
  await expect(title, "the field in use is not drawn again").toHaveValue("Old name");
  await page.keyboard.type(" and mine");
  await page.keyboard.press("Enter");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).title).toBe("Their name");
});

test("a name in a List row that Escape set to the saved one saves with no review", async ({ page }) => {
  const card = await open(page, "list", { title: "Old name", priority: "low" });
  const title = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await priorityWaits(page, card);
  await title.click();
  await anotherWriter(card, { title: "Their name" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await saved(card.id)).priority).toBe("urgent");
  await expect(title).toHaveValue("Old name");
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  await expect(title).toHaveValue("Their name");
  await title.fill("Their name and mine");
  await title.press("Enter");
  await expect.poll(async () => (await saved(card.id)).title).toBe("Their name and mine");
  await expect(problem(page)).toBeHidden();
});

test("a name that the page drew after a merge at its start saves with no review", async ({ page }) => {
  const card = await open(page, "list", { title: "Old name", priority: "low" });
  await priorityWaits(page, card);
  await anotherWriter(card, { title: "Their name" });
  // The stored edit is merged first, and the project is drawn before the merged save ends.
  const saves = await holdSaves(page, card, 1);
  await page.route(new RegExp(`/api/projects/${app.project.id}(\\?.*)?$`), async (route) => { await expect.poll(() => saves.held.length).toBe(1); await route.continue(); });
  await page.reload();
  const title = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await expect(title).toHaveValue("Their name");
  saves.all();
  await expect.poll(async () => (await saved(card.id)).priority).toBe("urgent");
  await title.fill("Their name and mine");
  await title.press("Enter");
  await expect.poll(async () => (await saved(card.id)).title).toBe("Their name and mine");
  await expect(problem(page)).toBeHidden();
});

test("a name typed twice in a List row saves with no review", async ({ page }) => {
  const card = await open(page, "list", { title: "First" });
  const title = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  for (const name of ["Second", "Third"]) {
    await title.fill(name);
    await title.press("Enter");
    await expect.poll(async () => (await saved(card.id)).title).toBe(name);
  }
  await expect(problem(page)).toBeHidden();
});

test("a Table cell that a merged save left old keeps the other writer's value, and later edits of it save", async ({ page }) => {
  const card = await open(page, "table", { title: "Old name", priority: "low", tags: ["old"], estimate: 1 });
  const cell = (field) => page.locator(`[data-id="${card.id}"][data-task-field="${field}"]`);
  await expect(cell("title")).toHaveValue("Old name");
  await anotherWriter(card, { title: "Their name", estimate: 2 });
  await cell("priority").selectOption("urgent");
  await expect.poll(async () => (await saved(card.id)).priority).toBe("urgent");
  await expect(cell("title"), "the Table is not drawn again").toHaveValue("Old name");
  // Cells that nobody else changed save as before, also the second time.
  for (const [field, text, value] of [["priority", "high", "high"], ["tags", "old, new", ["old", "new"]], ["tags", "new", ["new"]]]) {
    if (field === "priority") await cell(field).selectOption(text);
    else { await cell(field).fill(text); await cell(field).press("Enter"); }
    await expect.poll(async () => (await saved(card.id))[field]).toEqual(value);
  }
  await expect(problem(page)).toBeHidden();
  await cell("estimate").fill("5");
  await cell("estimate").press("Enter");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).estimate).toBe(2);
});

// A new start takes the end with it (F0.25-15), and a new end leaves the start.
test("an edit of the due date keeps the start date that a merged save brought", async ({ page }) => {
  const card = await open(page, "list", { title: "Trip", start: "2026-11-10", due: "2026-11-20" });
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).first().click();
  const form = page.locator("#task-dates-form"), start = form.locator("[name=start]"), due = form.locator("[name=due]");
  await expect(start).toHaveValue("2026-11-10");
  await anotherWriter(card, { start: "2026-11-05" });
  await setDate(due, "2026-11-21");
  await expect.poll(async () => (await saved(card.id)).due).toBe("2026-11-21");
  expect((await saved(card.id)).start).toBe("2026-11-05");
  await expect(start, "the open editor is not drawn again").toHaveValue("2026-11-10");
  await setDate(due, "2026-11-22");
  await expect.poll(async () => (await saved(card.id)).due).toBe("2026-11-22");
  expect((await saved(card.id)).start).toBe("2026-11-05");
  await expect(problem(page)).toBeHidden();
  // The start date is this person's to change too: both changed it, so it goes to review.
  await setDate(start, "2026-11-12");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).start).toBe("2026-11-05");
});

test("a start that moves an end which another person changed goes to review, and their end stays", async ({ page }) => {
  const card = await open(page, "list", { title: "Short trip", start: "2026-11-02", due: "2026-11-20" });
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).first().click();
  const form = page.locator("#task-dates-form");
  await expect(form.locator("[name=due]")).toHaveValue("2026-11-20");
  await anotherWriter(card, { due: "2026-11-25" });
  await setDate(form.locator("[name=start]"), "2026-11-03");
  await expect(form.locator("[name=due]")).toHaveValue("2026-11-21");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).due).toBe("2026-11-25");
});

test("an edit of the dates while a merged save is followed by a newer one keeps the start date that it brought", async ({ page }) => {
  const card = await open(page, "list", { title: "Long trip", start: "2026-11-10", due: "2026-11-20" });
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).first().click();
  const due = page.locator("#task-dates-form [name=due]");
  await expect(due).toHaveValue("2026-11-20");
  await anotherWriter(card, { start: "2026-11-05" });
  const saves = await holdSaves(page, card, 1);
  await setDate(due, "2026-11-21");
  await expect.poll(() => saves.held.length, "the merged save is in flight").toBe(1);
  await setDate(due, "2026-11-22");
  saves.held[0]();
  await expect.poll(() => saves.held.length, "the newer edit follows it").toBe(2);
  await setDate(due, "2026-11-23");
  saves.all();
  await expect.poll(async () => (await saved(card.id)).due).toBe("2026-11-23");
  expect((await saved(card.id)).start).toBe("2026-11-05");
  await expect(problem(page)).toBeHidden();
});

test("a repeat rule chosen where a merged save brought another one goes to review", async ({ page }) => {
  const card = await open(page, "list", { title: "Weekly trip", start: "2026-11-02", due: "2026-11-02", recurrence: { unit: "week", interval: 1 } });
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).first().click();
  const form = page.locator("#task-dates-form");
  await anotherWriter(card, { recurrence: { unit: "month", interval: 1 } });
  await setDate(form.locator("[name=start]"), "2026-11-01");
  await expect.poll(async () => (await saved(card.id)).start).toBe("2026-11-01");
  await expect(problem(page)).toBeHidden();
  await setDate(form.locator("[name=repeat_unit]"), "day");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).recurrence).toEqual({ unit: "month", interval: 1 });
});

test("an edit of one custom field in the Table keeps the mark of another one that a merged save left old", async ({ page }) => {
  const card = await open(page, "table", { title: "Custom fields", priority: "low" });
  const cell = (field) => page.locator(`[data-id="${card.id}"][data-task-field="${field}"]`);
  await expect(cell("fields.ref")).toHaveValue("");
  await anotherWriter(card, { fields: { ref: "Theirs" } });
  await cell("priority").selectOption("urgent");
  await expect.poll(async () => (await saved(card.id)).priority).toBe("urgent");
  await expect(cell("fields.ref"), "the Table is not drawn again").toHaveValue("");
  for (const site of ["North", "South"]) {
    await cell("fields.site").fill(site);
    await cell("fields.site").press("Enter");
    await expect.poll(async () => (await saved(card.id)).fields).toEqual({ site, ref: "Theirs" });
  }
  await expect(problem(page)).toBeHidden();
  await cell("fields.ref").fill("Mine");
  await cell("fields.ref").press("Enter");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).fields).toEqual({ site: "South", ref: "Theirs" });
});
