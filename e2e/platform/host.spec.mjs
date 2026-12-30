// The Obsidian plugin shows this page in a tab and opens a card as its note, so the page asks its host first.
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Garden" });
  return { project, card: await store.createTask(project.id, { title: "Dig" }) };
});

test("a page with a host gives it the card to open, and shows no card editor", async ({ page }) => {
  await page.addInitScript(() => { window.opened = []; window.pencilsHost = { openCard: (id) => window.opened.push(id) }; });
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('[data-action="task-open"]:visible').first().click();
  await expect.poll(() => page.evaluate(() => window.opened)).toEqual([app.card.id]);
  await expect(page.locator(".task-dialog")).toHaveCount(0);
});
