// Each open tab or desktop window held one live-event connection, and a browser gives one host
// six connections on HTTP/1.1: with six tabs open, the seventh could not load and no tab could
// save (improvement report of 29 December 2026, item 18). A hidden tab now holds none.
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Many windows" });
  await store.createTask(project.id, { title: "A card" });
  return { project };
});

// A background tab, as the browser reports it.
const setHidden = (page, hidden) => page.evaluate((value) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (value ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

test("only the shown tab holds a live-event connection, and a tab shown again catches up @gate", async ({ page, context }) => {
  const url = `${app.base}/#project/${app.project.id}/list`, before = app.store.events.listenerCount("change");
  const connections = () => app.store.events.listenerCount("change") - before;
  const row = (each, title) => each.locator(".task-row").filter({ hasText: title });
  const pages = [page];
  // Eight tabs, each one hidden when the next opens, as in a browser window.
  for (let i = 0; i < 8; i++) {
    const tab = pages[i] || (pages[i] = await context.newPage());
    await tab.goto(url);
    await expect(row(tab, "A card")).toHaveCount(1);
    await expect.poll(connections).toBe(1);
    if (i < 7) {
      await setHidden(tab, true);
      await expect.poll(connections).toBe(0);
    }
  }
  await app.store.mutate(() => app.store.createTask(app.project.id, { title: "Made meanwhile" }));
  await expect(row(pages[7], "Made meanwhile")).toHaveCount(1);
  await expect(row(page, "Made meanwhile")).toHaveCount(0);
  await setHidden(pages[7], true);
  await setHidden(page, false);
  await expect(row(page, "Made meanwhile")).toHaveCount(1);
  await expect.poll(connections).toBe(1);
});
