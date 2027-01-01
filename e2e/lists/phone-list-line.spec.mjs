// Owner request (F0.24-86): on a phone each card of List has one line. The title is at the left, and at the right are only
// the values that say something: a person, a priority that is not Medium, and a date. The heading of the group has the status.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "One line", key: "OL" });
  const add = (title, values) => store.createTask(project.id, { title, status: "todo", priority: "medium", ...values });
  const full = await add("Tool repair", { assignee: "Rob", priority: "high", due: "2026-11-06" });
  const plain = await add("Pond survey", { due: "2026-11-04" });
  const bare = await add("Short call");
  await add("A very long card title that keeps going well past the width of any phone screen", { assignee: "Alexandra", priority: "low", due: "2027-02-03" });
  await add("A broken latch", { type: "bug", assignee: "Rob" });
  for (let i = 0; i < 12; i++) await add(`Row ${i}`, { due: "2026-11-09" });
  return { project, full, plain, bare };
});
const row = (page, task) => page.locator(`.task-row[data-task-order-row="${task.id}"]`);
const saved = async (task, field) => (await app.store.snapshot(app.project.id)).tasks.find((one) => one.id === task.id)[field];
const fields = (row) => row.locator(".phone-task .phone-field").evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.dataset.field || "date"));
const open = async (page, view = "list") => { await page.goto(`${app.base}/#project/${app.project.id}/${view}`); await page.locator(".task-row").first().waitFor(); };
const group = async (page, field) => { await (await reveal(page.locator("#group-by"))).selectOption(field); await page.getByRole("button", { name: "Close view options", exact: true }).click(); };

onDevices(["phone", "small"], () => test("a card has one line, with only the values that say something", async ({ page }) => {
  await open(page);
  expect(await fields(row(page, app.full))).toEqual(["assignee", "priority", "date"]);
  expect(await fields(row(page, app.plain))).toEqual(["date"]);
  expect(await fields(row(page, app.bare))).toEqual([]);
  const rows = await page.locator(".task-row").evaluateAll((els) => els.map((el) => {
    const middle = (one) => { const r = one.getBoundingClientRect(); return r.y + r.height / 2; }, title = el.querySelector(".phone-task-title");
    const parts = [title, ...el.querySelectorAll(".phone-task .phone-field"), el.querySelector(".task-reorder-handle")].map((one) => one.getBoundingClientRect().toJSON());
    return { height: el.getBoundingClientRect().height, off: Math.max(...[...el.querySelectorAll(".phone-field")].map((one) => Math.abs(middle(one) - middle(title)))), parts, title: title.textContent };
  }));
  expect(rows.length).toBeGreaterThan(15);
  for (const { height, off, parts, title } of rows) {
    expect(height, title).toBeGreaterThanOrEqual(44);
    expect(height, title).toBeLessThanOrEqual(49);
    expect(off, `${title}: one line`).toBeLessThanOrEqual(2);
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i].left, `${title}: the parts do not overlap`).toBeGreaterThanOrEqual(parts[i - 1].right - 0.5);
      expect(Math.min(parts[i].width, parts[i].height), `${title}: a target of 44px`).toBeGreaterThanOrEqual(44);
    }
    expect(parts.at(-1).right).toBeLessThanOrEqual(page.viewportSize().width);
  }
  const ends = await page.locator(".task-row .phone-due").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().right)));
  expect(new Set(ends).size, "the dates line up").toBe(1);
  const people = await page.locator('.task-row .phone-task [data-field="assignee"]').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => Math.round(el.getBoundingClientRect().right)));
  expect(people.length).toBe(3);
  expect(new Set(people).size, "the people line up, also without a priority and a date").toBe(1);
  // A type that is not the usual one still shows.
  await expect(page.locator(".task-row", { hasText: "A broken latch" }).locator(".phone-task .icon").first()).toBeVisible();
  await expect(row(page, app.bare).locator(".phone-task .icon")).toHaveCount(0);
}));

onDevices(["phone"], () => test("a column that no card fills gives its room to the titles", async ({ page }) => {
  const project = await app.store.createProject({ title: "Few values", key: "FV" });
  const card = await app.store.createTask(project.id, { title: "A title that needs the full width of the phone", assignee: "Rob" });
  await page.goto(`${app.base}/#project/${project.id}/list`);
  const gap = () => page.locator(".task-row").first().evaluate((el) => Math.round(el.querySelector(".task-reorder-handle").getBoundingClientRect().left - el.querySelector('.phone-task [data-field="assignee"]').getBoundingClientRect().right));
  await expect.poll(gap).toBeLessThanOrEqual(8);
  await app.store.createTask(project.id, { title: "A card with a day", due: "2026-11-20", priority: "high" });
  await expect(page.locator(".task-row")).toHaveCount(2);
  await expect.poll(gap, card.title).toBeGreaterThanOrEqual(100);
}));

onDevices(["phone"], () => {
  test("a value opens its own choices, the rest of the line opens the card, and a value that goes leaves the focus in its line", async ({ page }) => {
    await open(page);
    await row(page, app.full).getByRole("button", { name: "Assignee for Tool repair", exact: false }).tap();
    await page.getByRole("listbox").getByRole("option", { name: "Unassigned", exact: true }).tap();
    await expect.poll(() => saved(app.full, "assignee")).toBeFalsy();
    await expect.poll(() => fields(row(page, app.full))).toEqual(["priority", "date"]);
    await expect(row(page, app.full).locator(":focus")).toHaveCount(1);
    const latch = page.locator(".task-row", { hasText: "A broken latch" });
    await latch.getByRole("button", { name: "Assignee for A broken latch", exact: false }).tap();
    await page.getByRole("listbox").getByRole("option", { name: "Unassigned", exact: true }).tap();
    await expect.poll(() => fields(latch)).toEqual([]);
    await expect(latch.locator(".phone-task-open")).toBeFocused();
    await expect(page.locator("#task-form")).toHaveCount(0);
    await row(page, app.full).locator(".phone-due").tap();
    await expect(page.locator(".date-popover, [role=dialog]").first()).toBeVisible();
    await page.keyboard.press("Escape");
    const line = await row(page, app.plain).locator(".phone-task").boundingBox();
    await page.touchscreen.tap(line.x + line.width / 2, line.y + line.height / 2);
    await expect(page.locator("#task-form")).toBeVisible();
  });

  test("in groups of another field, a dot before the title has the status and changes it", async ({ page }) => {
    await open(page);
    await group(page, "assignee");
    const status = row(page, app.plain).getByRole("button", { name: "Status for Pond survey", exact: false });
    await expect(status.locator(".task-color-dot")).toBeVisible();
    const dot = await status.boundingBox(), title = await row(page, app.plain).locator(".phone-task-title").boundingBox();
    expect(dot.x + dot.width / 2).toBeLessThan(title.x);
    expect(Math.min(dot.width, dot.height)).toBeGreaterThanOrEqual(44);
    expect(await fields(page.locator(".task-row", { hasText: "A very long card title" })), "the heading has the person").toEqual(["status", "priority", "date"]);
    await status.tap();
    await page.getByRole("listbox").getByRole("option", { name: "In progress", exact: true }).tap();
    await expect.poll(() => saved(app.plain, "status")).toBe("in-progress");
    await expect(status).toBeFocused();
    await group(page, "none");
    await expect(status).toBeVisible();
  });

  test("the card ID leads the line while IDs show, and Tree keeps its two lines", async ({ page }) => {
    await open(page);
    const key = row(page, app.plain).locator(".phone-task .card-key");
    await expect(key).toHaveText("OL-2");
    const [id, title] = [await key.boundingBox(), await row(page, app.plain).locator(".phone-task-title").boundingBox()];
    expect(id.x + id.width).toBeLessThanOrEqual(title.x);
    await page.evaluate(() => document.documentElement.setAttribute("data-ids-hidden", ""));
    await expect(key).toBeHidden();
    await open(page, "tree");
    expect((await row(page, app.plain).boundingBox()).height).toBeGreaterThan(60);
    expect(await fields(row(page, app.plain))).toEqual(["assignee", "status", "priority", "date"]);
  });
});
