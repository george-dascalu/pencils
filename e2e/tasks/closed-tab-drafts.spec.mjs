// A new tab takes over the drafts of a tab that is closed. It stores them at once: a draft that waits for a review has
// no save that stores it later, so the next start of the page had lost it without a word (found 1 January 2027).
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Closed tab", key: "CT" }) }));

test("a draft of a closed tab that waits for a review is still there after the new tab starts again", async ({ page, context }) => {
  const { store, base, project } = app, card = await store.createTask(project.id, { title: "Old name" });
  // No live update: the page learns of the other writer's name only from its own save.
  await context.route(/\/delta\?since=/, (route) => route.fulfill({ json: { version: 0, records: [] } }));
  const list = `${base}/#project/${project.id}/list`, problem = (tab) => tab.locator(".app-save-warning");
  await page.goto(list);
  const title = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await expect(title).toHaveValue("Old name");
  await store.updateTask(project.id, card.id, { revision: card.revision, title: "Their name" });
  await title.fill("My name");
  await title.press("Enter");
  await expect(problem(page)).toBeVisible();
  await page.close();
  // A closed tab stops its mark of life, and after 12 seconds a new tab can take its drafts.
  const next = await context.newPage();
  await next.goto(`${base}/icon.svg`);
  await next.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.endsWith(":lease")) localStorage.setItem(key, "0"); });
  await next.goto(list);
  await expect(problem(next)).toBeVisible();
  await next.reload();
  await expect(problem(next)).toBeVisible();
  const review = JSON.parse(await next.evaluate(() => Object.entries(localStorage).find(([key, value]) => key.startsWith("pencils:pending:") && !key.endsWith(":lease") && value.includes("My name"))?.[1] || "[]"));
  expect(review[0]?.local.title).toBe("My name");
  expect((await store.snapshot(project.id)).tasks.find(({ id }) => id === card.id).title).toBe("Their name");
});
