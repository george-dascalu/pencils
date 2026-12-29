// Home's card lists and counts agree with what the person expects: a list by due date is in date
// order without done cards, and a count opens the cards that it counts.
import { test, expect, useApp } from "../fixtures.mjs";

const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return new Intl.DateTimeFormat("en-CA").format(d); };
const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Home cards", key: "HC" });
  for (const [title, offset, status] of [["Third", 3, "todo"], ["First", 0, "todo"], ["Finished", 1, "done"], ["Second a", 2, "todo"], ["Second b", 2, "backlog"]])
    await store.createTask(project.id, { title, due: day(offset), status });
  const counted = await store.createProject({ title: "Home counts", key: "HN" });
  for (const [title, assignee, offset, status] of [["Mine soon", "George", 2, "todo"], ["Mine done", "George", 2, "done"], ["Mine late", "George", -3, "todo"], ["Theirs soon", "Alex", 2, "todo"], ["Nobody", "", null, "backlog"]])
    await store.createTask(counted.id, { title, assignee, status, ...(offset === null ? {} : { due: day(offset) }) });
  return { project, counted };
});
const panel = (page, type) => page.locator(`.home-panel[data-type="${type}"]`);
async function setPanels(page, panels) {
  await page.goto(app.base);
  await page.locator(".home-grid").waitFor();
  await page.evaluate((panels) => fetch("/api/home", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ panels }) }), panels);
  await page.reload();
  await page.locator(".home-grid").waitFor();
}
const at = (id, type, y, settings = {}) => ({ id, type, x: 0, y, w: 6, h: 6, settings });

test("a Card list by due date shows the earliest card first and no done card", async ({ page }) => {
  await setPanels(page, [at("t", "tasks", 0, { project: app.project.id, due: "next7" })]);
  await expect(panel(page, "tasks").locator(".home-task-title")).toHaveText(["First", "Second a", "Second b", "Third"]);
  await expect(panel(page, "tasks").locator(".home-count")).toHaveText("4 cards · Home cards");
});

// Done cards count for "Assigned to me". List has no filter for "today", so that count opens all cards.
for (const [name, settings, count, rows] of [
  ["Assigned to me", { assignee: "me" }, 3, 3],
  ["my cards due in 7 days", { assignee: "me", due: "next7" }, 1, 1],
  ["overdue", { due: "overdue" }, 1, 1],
  ["no due date in one status", { due: "none", status: "backlog" }, 1, 1],
  ["due today", { due: "today" }, 0, 5],
])
  test(`the count of "${name}" opens List with the matching cards`, async ({ page }) => {
    await setPanels(page, [at("s", "stat", 0, { project: app.counted.id, ...settings })]);
    await expect(panel(page, "stat").locator("strong")).toHaveText(String(count));
    await panel(page, "stat").locator(".home-stat").click();
    await expect(page).toHaveURL(/\/list$/);
    await expect(page.locator(".task-row")).toHaveCount(rows);
  });

// UX review, 29 December 2026: a panel with no project of its own read the organisation's first
// project, while Home's tabs and the Projects dropdown showed the project chosen last.
test("a panel with no project of its own reads the project that Home shows", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.counted.id}/list`);
  await expect(page.locator(".task-row")).toHaveCount(5);
  await setPanels(page, [at("s", "stat", 0, { assignee: "me" }), at("t", "tasks", 6, { due: "next7" })]);
  await expect(panel(page, "stat").locator(".home-stat")).toHaveText("3Home counts");
  await expect(panel(page, "tasks").locator(".home-count")).toHaveText("2 cards · Home counts");
});
