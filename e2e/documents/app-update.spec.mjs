// An open tab takes a new release by itself (owner request): it reloads when hidden with nothing
// unsent, and otherwise shows one line with a Reload button. Never twice for one version.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { itemWindowURL } from "../../public/item-window.js";
import { newCard } from "../helpers/new-card.mjs";
import { axeViolations, setTheme } from "../helpers/documents.mjs";

const NEXT = "99.0.0";
const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Updates" });
  const task = await store.createTask(project.id, { title: "Keep me" });
  return { project, task };
});

// Loads `address`, then lets the server report NEXT. Returns the number of loads so far.
async function open(page, address = `#project/${app.project.id}`) {
  const server = { version: null, checks: 0, loads: 0 };
  page.on("load", () => server.loads++);
  await page.route("**/api/health", async (route) => {
    server.checks++;
    if (server.version === "down") return route.fulfill({ status: 503, json: {} });
    if (server.version) return route.fulfill({ json: { ok: true, version: server.version } });
    return route.continue();
  });
  await page.goto(`${app.base}/${address}`);
  await expect(page.locator(".main, #dialogs > dialog").first()).toBeVisible();
  await expect.poll(() => server.checks).toBeGreaterThan(0);
  return server;
}
const notice = (page) => page.locator("#app-update");
const setHidden = (page, hidden) => page.evaluate((value) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (value ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
// The new version is seen while the tab is visible: the line shows and nothing reloads.
async function release(page, server) {
  server.version = NEXT;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notice(page)).toContainText("new version");
}

test("a hidden tab with nothing unsent reloads one time", async ({ page }) => {
  const server = await open(page);
  await release(page, server);
  expect(server.loads).toBe(1);
  await setHidden(page, true);
  await expect.poll(() => server.loads).toBe(2);
  // The server still answers NEXT to the old code (a stale cache): the line shows, no loop.
  await expect(notice(page)).toBeVisible();
  const checks = server.checks;
  await setHidden(page, true);
  await expect.poll(() => server.checks).toBeGreaterThan(checks);
  await expect(notice(page)).toBeVisible();
  expect(server.loads).toBe(2);
});

test("a tab already hidden when the version is first seen reloads", async ({ page }) => {
  const server = await open(page);
  await setHidden(page, true);
  server.version = NEXT;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => server.loads).toBe(2);
});

test("typed text in an open dialog keeps the tab, and so does a server out of reach", async ({ page }) => {
  const server = await open(page);
  await release(page, server);
  server.version = "down";
  let checks = server.checks;
  await setHidden(page, true);
  await expect.poll(() => server.checks).toBeGreaterThan(checks);
  await setHidden(page, false);
  await newCard(page);
  await page.locator("#task-form [name=title]").fill("Half typed");
  server.version = NEXT;
  checks = server.checks;
  await setHidden(page, true);
  await expect.poll(() => server.checks).toBeGreaterThan(checks);
  await expect(page.locator("#task-form [name=title]")).toHaveValue("Half typed");
  expect(server.loads).toBe(1);
});

test("a card's own window reloads too when nothing is unsent", async ({ page }) => {
  const url = new URL(itemWindowURL("card", app.project.id, app.task.id, { origin: "", pathname: "/" }), "http://x");
  const server = await open(page, `${url.search}${url.hash}`);
  await expect(page.locator("#task-form")).toBeVisible();
  const loads = server.loads;
  server.version = NEXT;
  await setHidden(page, true);
  await expect.poll(() => server.loads).toBeGreaterThan(loads);
});

test.describe("with a save that cannot be sent", () => {
  test.use({ allowErrors: [/503|Service Unavailable/] });

  test("the tab stays, and the line's button reloads", async ({ page }) => {
    await page.route("**/api/projects/*/tasks/*", (route) => route.request().method() === "PATCH" ? route.fulfill({ status: 503, json: { error: "Down" } }) : route.fallback());
    const server = await open(page, `#project/${app.project.id}`);
    await page.evaluate(({ project, task }) => {
      const key = `pencils:client`, url = `/projects/${project}/tasks/${task.id}`;
      const session = sessionStorage.getItem(key);
      return fetch("/api/session").then((r) => r.json()).then(({ user }) => {
        localStorage.setItem(`pencils:pending:${user?.username || "shared"}:${session}`, JSON.stringify([{ url, base: task, local: { ...task, title: "Unsent" }, generation: 1 }]));
      });
    }, { project: app.project.id, task: app.task });
    await page.reload();
    await expect(page.locator(".app-save-warning")).toBeVisible();
    await release(page, server);
    const loads = server.loads, checks = server.checks;
    await setHidden(page, true);
    await expect.poll(() => server.checks).toBeGreaterThan(checks);
    await expect(notice(page)).toBeVisible();
    expect(server.loads).toBe(loads);
    await setHidden(page, false);
    // The browser's own leave prompt still guards the unsent save.
    page.on("dialog", (dialog) => dialog.accept());
    await notice(page).getByRole("button", { name: "Reload" }).click();
    await expect.poll(() => server.loads).toBe(loads + 1);
  });
});

onDevices(["desktop", "phone", "ipad"], (device) => {
  test("the line is readable in light and dark and clear of the bottom bar", async ({ page }) => {
    const server = await open(page);
    await release(page, server);
    const button = notice(page).getByRole("button", { name: "Reload" });
    for (const theme of ["light", "dark"]) {
      await setTheme(page, theme);
      const style = await button.evaluate((el) => ({ text: getComputedStyle(el).color, fill: getComputedStyle(el).backgroundColor, line: getComputedStyle(el.closest(".toast")).color }));
      expect(style.text, theme).toBe(style.line);
      expect(style.fill, theme).toBe("rgba(0, 0, 0, 0)");
      expect((await axeViolations(page, "#app-update", null)).map((v) => v.id).filter((id) => id !== "region"), theme).toEqual([]);
    }
    const box = await notice(page).boundingBox(), view = page.viewportSize();
    expect(box.height, "one line or two, not a column").toBeLessThan(90);
    expect(box.x >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, JSON.stringify(box)).toBe(true);
    if (device !== "desktop") {
      const bar = await page.locator(".topbar .tabs").boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    if (device === "phone") {
      await page.goto(`${app.base}/#project/${app.project.id}/board`);
      const tools = page.locator(".board-tools");
      await expect(tools).toBeVisible();
      await expect.poll(async () => {
        const [line, dock] = [await notice(page).boundingBox(), await tools.boundingBox()];
        return line.y + line.height - dock.y;
      }).toBeLessThanOrEqual(0);
    }
  });
});
