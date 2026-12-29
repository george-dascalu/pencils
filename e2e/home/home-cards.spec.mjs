// Home's card lists and counts agree with what the person expects: a list by due date is in date
// order without done cards, and a count opens the cards that it counts.
import { test, expect, useApp } from "../fixtures.mjs";

const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return new Intl.DateTimeFormat("en-CA").format(d); };
const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Home cards", key: "HC" });
  for (const [title, offset, status] of [["Third", 3, "todo"], ["First", 0, "todo"], ["Finished", 1, "done"], ["Second a", 2, "todo"], ["Second b", 2, "backlog"]])
    await store.createTask(project.id, { title, due: day(offset), status });
  return { project };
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
