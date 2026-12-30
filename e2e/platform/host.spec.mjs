// The Obsidian plugin shows this page in a tab and opens a card as its note, so the page asks its host first.
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Garden" });
  const card = await store.createTask(project.id, { title: "Dig" });
  return { project, card, other: await store.createTask(project.id, { title: "Dig the bed", parent: card.id }) };
});

test("a page with a host gives it the card to open, and shows no card editor", async ({ page }) => {
  await page.addInitScript(() => { window.opened = []; window.pencilsHost = { openCard: (id) => window.opened.push(id) }; });
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('[data-action="task-open"]:visible').first().click();
  await expect.poll(() => page.evaluate(() => window.opened)).toEqual([app.card.id]);
  await expect(page.locator(".task-dialog")).toHaveCount(0);
});

test("a host can show the editor of one card, which fills the page and gives the other cards to the host", async ({ page }) => {
  await page.addInitScript((id) => {
    window.opened = [];
    window.pencilsHost = { window: `?window=card&card=${id}`, openCard: (other) => (other === id ? false : window.opened.push(other)) };
  }, app.card.id);
  await page.goto(`${app.base}/#project/${app.project.id}/overview`);
  const editor = page.locator(".task-dialog");
  await expect(editor.locator('[name="title"]')).toHaveValue("Dig");
  await expect.poll(async () => (await editor.boundingBox())?.width).toBe(page.viewportSize().width);
  // The other card is a relationship of this one.
  await editor.locator('[data-section-tab="relationships"]').click();
  await editor.locator('.task-relationship-row [data-action="task-open"], .task-relationship-row a, .task-relationship-row button').filter({ hasText: "Dig the bed" }).first().click();
  await expect.poll(() => page.evaluate(() => window.opened)).toEqual([app.other.id]);
  await expect(editor.locator('[name="title"]')).toHaveValue("Dig");
});
