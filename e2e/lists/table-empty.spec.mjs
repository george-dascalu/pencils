// An empty Table says that the project has no cards, as List does. It blames filters only when a
// filter is active.
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Empty table", key: "ET" }) }));

test("an empty Table says how to add a card, and blames a filter only when one is active", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/table`);
  const empty = page.locator("#view-content > .empty");
  await expect(empty.locator("h2")).toHaveText("Create your first card");
  await expect(empty.locator("p")).toHaveText("Choose New → Card to add your first card.");
  await expect(page.locator(".table-no-results, [data-table-action='clear-filters'], #view-content [data-action='filters-reset']")).toHaveCount(0);
  // The column menu still works with no table on the page.
  await page.locator('[data-board-menu="table-columns"] > summary').click();
  await page.locator('[data-column-visible="estimate"]').click();
  await page.locator('[data-feature="columns-close"]').click();
  await page.locator("#search").fill("nothing");
  await expect(page.locator(".table-no-results")).toContainText("No cards match these filters.");
  await expect(page.locator(".table-no-results button")).toHaveText(["Clear column filters", "Clear all filters"]);
});
