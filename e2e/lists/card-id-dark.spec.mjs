// Owner request (F0.22-4, 4 November 2026, dark-theme List and Table screenshots): the card ID had
// a background of its own in dark mode. It sits on the row like the title, as in light mode.
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Card IDs", key: "ID" });
  await store.createTask(project.id, { title: "An ID on its row", assignee: "George", status: "todo", priority: "medium" });
  const dated = await store.createProject({ title: "Dates", key: "DATE" });
  await store.createTask(dated.id, { title: "Late", due: "2020-01-02" });
  await store.createTask(dated.id, { title: "In time", due: "2090-01-02" });
  return { project, dated };
});

for (const view of ["list", "tree", "table"]) test(`${view}: the card ID has no fill of its own in light or dark mode`, async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  const ids = page.locator(".main .task-id:visible");
  await expect(ids.first()).toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    const fills = await ids.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
    expect(fills, theme).toEqual(fills.map(() => "rgba(0, 0, 0, 0)"));
  }
});

// In the dark theme a late date was as grey as the others (F0.25-1).
for (const view of ["list", "tree", "kanban"]) test(`${view}: a late date is red in light and dark mode @gate`, async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.dated.id}/${view}`);
  const date = (title) => page.locator(".task-row, .kanban-card").filter({ hasText: title }).locator(".due:visible").first();
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    const [late, other] = await Promise.all(["Late", "In time"].map((title) => date(title).evaluate((el) => getComputedStyle(el).color.match(/\d+/g).map(Number))));
    expect(late[0] - Math.max(late[1], late[2]), `${theme}: ${late}`).toBeGreaterThan(50);
    expect(Math.abs(other[0] - other[1]), `${theme}: ${other}`).toBeLessThan(50);
  }
});
