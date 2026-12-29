// Each open tab or desktop window held one live-event connection, and a browser gives one host
// six connections on HTTP/1.1: with six tabs open, the seventh could not load and no tab could
// save (improvement report of 29 December 2026, item 18; the desktop app allows 20 item windows).
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Many windows" });
  await store.createTask(project.id, { title: "A card" });
  return { project };
});

test("eight tabs of the app share one connection, and each gets the changes @gate", async ({ page, context }) => {
  const url = `${app.base}/#project/${app.project.id}/list`, before = app.store.events.listenerCount("change");
  const pages = [page];
  await page.goto(url);
  for (let i = 0; i < 7; i++) {
    const next = await context.newPage();
    await next.goto(url);
    pages.push(next);
  }
  const row = (each, title) => each.locator(".task-row").filter({ hasText: title });
  for (const each of pages) await expect(row(each, "A card")).toHaveCount(1);
  const connections = () => app.store.events.listenerCount("change") - before;
  await expect.poll(connections).toBe(1);
  await app.store.mutate(() => app.store.createTask(app.project.id, { title: "Made meanwhile" }));
  await expect(row(pages.at(-1), "Made meanwhile")).toHaveCount(1);
  await expect(row(page, "Made meanwhile")).toHaveCount(1);
  // A tab that is shown takes the connection from its holder, which the browser may have suspended.
  await pages[3].evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await app.store.mutate(() => app.store.createTask(app.project.id, { title: "Made after a tab took over" }));
  await expect(row(pages[3], "Made after a tab took over")).toHaveCount(1);
  await expect(row(page, "Made after a tab took over")).toHaveCount(1);
  await expect.poll(connections).toBe(1);
  // With the holder closed, the next tab in line takes over.
  await pages[3].close();
  await app.store.mutate(() => app.store.createTask(app.project.id, { title: "Made after the first tab closed" }));
  await expect(row(pages.at(-1), "Made after the first tab closed")).toHaveCount(1);
});
