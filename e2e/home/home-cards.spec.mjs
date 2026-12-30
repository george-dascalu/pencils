// Home's card lists and counts agree with what the person expects: a list by due date is in date
// order without done cards, and a count opens the cards that it counts.
import { test, expect, useApp } from "../fixtures.mjs";
import { openSidebar } from "../helpers/menu-controls.mjs";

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

// The server lists the cards in the order of the folder, which is by chance.
test("a Card list has one order: the date, if the list is by date, and then the card ID", async ({ page }) => {
  let answers = 0;
  await page.route(new RegExp(`/api/projects/${app.project.id}(\\?|$)`), async (route) => {
    answers++;
    const response = await route.fetch(), body = await response.json();
    await route.fulfill({ response, json: { ...body, tasks: body.tasks.sort((a, b) => b.key.localeCompare(a.key)) } });
  });
  await setPanels(page, [at("t", "tasks", 0, { project: app.project.id, due: "next7" }), at("u", "tasks", 6, { project: app.project.id })]);
  await expect(page.locator('[data-panel="t"] .home-task-title')).toHaveText(["First", "Second a", "Second b", "Third"]);
  await expect(page.locator('[data-panel="u"] .home-task-title')).toHaveText(["Third", "First", "Finished", "Second a", "Second b"]);
  expect(answers, "the cards came in the opposite order").toBeGreaterThan(0);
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

// Before, only the first return from the same view read the cards again.
test("Home reads the cards again each time that you come back to it", async ({ page }) => {
  await setPanels(page, [at("s", "stat", 0, { project: app.project.id })]);
  const count = panel(page, "stat").locator("strong"), before = Number(await count.textContent());
  for (const more of [1, 2]) {
    await page.locator('.tabs [data-view="tasks"]').click();
    await expect(page.locator(".task-row")).toHaveCount(before + more - 1);
    await app.store.createTask(app.project.id, { title: `Later ${more}` });
    await expect(page.locator(".task-row")).toHaveCount(before + more);
    await openSidebar(page);
    await page.locator(".sidebar .brand").click();
    await expect(count).toHaveText(String(before + more));
  }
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
