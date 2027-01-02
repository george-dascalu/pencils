// Pencils opens without a connection (owner request): the worker keeps the app's files and the last
// answers a start needs, the page says it shows a copy and from when, and the copies go when the
// person signs out or the server refuses them. A copy never replaces something newer.
import os from "node:os";
import { test, expect, onDevices } from "../fixtures.mjs";
import { startCustomApp, useCustomApp } from "../helpers/custom-server.mjs";
import { startGateway } from "../helpers/gateway.mjs";
import { newCard } from "../helpers/new-card.mjs";
import { Auth } from "../../server/auth.js";
import { blankTable } from "../../public/document-sheet-model.js";

test.use({ serviceWorkers: "allow" });
// Playwright keeps what a service worker asked for in the memory of the test worker, approximately
// 1 MB for each test here, until that process ends: a worker that ran this file later reached its
// heap limit. A worker option of its own gives this file a process of its own, which ends with it.
test.use({ launchOptions: [async ({ launchOptions }, use) => use(launchOptions), { scope: "worker" }] });
const gate = { tag: "@gate" };
const login = { username: "ada", password: "temporary-test-password" };
let auth;
const app = useCustomApp({
  seed: async (store) => {
    const project = await store.createProject({ title: "Away" });
    return { project, card: await store.createTask(project.id, { title: "Pack the bag" }) };
  },
  server: async (store) => {
    auth = new Auth(store, "required");
    await auth.save({ ...login, admin: true, organisations: {} });
    return { auth, productionAssets: true };
  },
});
// The server's side of a stop: the page's requests fail as they do without a connection.
let server;
test.beforeEach(async () => { server = await startGateway(app.base); });
test.afterEach(() => server.stop());

const COPIES = "pencils-api-copies", FILES = "pencils-app-files";
const kept = (page, name = COPIES) => page.evaluate(async (cache) => (await caches.has(cache)) ? (await (await caches.open(cache)).keys()).map((r) => new URL(r.url).pathname) : [], name);
const line = (page) => page.locator(".connection-banner");
const row = (page) => page.locator(`[data-task-order-row="${app.card.id}"]`);
const ADA = async (page) => (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
// A change from another device of the same person.
const elsewhere = async (page, method, path, body) => {
  const reply = await fetch(`${app.base}/api${path}`, { method, headers: { cookie: await ADA(page), "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  expect(reply.ok, `${method} ${path}`).toBe(true);
  return reply.json();
};
// The browser says that the network is back, so the page tries at once.
const back = (page) => page.evaluate(() => window.dispatchEvent(new Event("online")));

// Signs in, opens `address` and waits until the worker controls the page and holds what it needs.
async function signIn(page) {
  await page.locator("[name=username]").fill(login.username);
  await page.locator("[name=password]").fill(login.password);
  await page.locator("#login-form [type=submit]").click();
  await expect(page.locator(".main")).toBeVisible();
}
async function open(page, address = `#project/${app.project.id}/list`) {
  await page.goto(`${server.base}/${address}`);
  await signIn(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => kept(page)).toEqual(expect.arrayContaining(["/api/session", "/api/projects", "/api/organisations", ...(address === "#home" ? ["/api/home"] : [`/api/projects/${app.project.id}`])]));
  await expect.poll(async () => (await kept(page, FILES)).filter((name) => /^\/$|^\/assets\/(app|styles)-/.test(name)).length).toBe(3);
  // The page shows before its view has loaded, and the worker keeps a file after the page has it.
  await expect(page.getByText("Opening view…")).toHaveCount(0);
  const used = () => page.evaluate(() => performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname).filter((name) => name.startsWith("/assets/")));
  await expect.poll(async () => { const files = await kept(page, FILES); return (await used()).filter((name) => !files.includes(name)); }, "each file that the page used has a copy").toEqual([]);
}

onDevices(["desktop", "phone"], () => {
  test("a project opens without the server and says when its copy was made", gate, async ({ page }) => {
    await open(page);
    await server.stop();
    await page.reload();
    await expect(row(page)).toBeVisible();
    await expect(line(page)).toHaveText(/^Offline copy from \d\d:\d\d\. /);
    await expect(line(page)).toBeInViewport({ ratio: 1 });
    await server.restart();
    await page.reload();
    await expect(row(page)).toBeVisible();
    await expect(line(page)).toHaveCount(0);
  });
});

// On the first visit the worker does not see what the page asked for before it, so the page sends a list.
test("a view opens without the server although a file of it came after the worker, on the first visit", gate, async ({ page }) => {
  const doc = await app.store.createDocument(app.project.id, { title: "Tickets", body: "Two seats." });
  let late;
  server.rule = (method, url) => /^\/assets\/chunk-/.test(url) && server.asked.some((one) => one.includes(`/api/projects/${app.project.id}`)) && (late ||= url) === url ? "slow" : null;
  await open(page, `#project/${app.project.id}/documents/${doc.id}`);
  expect(late, "a file of the view came late").toBeTruthy();
  await server.stop();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Document content", exact: true })).toContainText("Two seats.");
});

// A reload with Shift gives a page that no worker controls until the next load.
test("a page that was loaded past the worker asks the server once for each answer", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Needs the DevTools protocol");
  await open(page);
  const before = server.asked.length, devtools = await page.context().newCDPSession(page);
  await Promise.all([page.waitForEvent("load"), devtools.send("Page.reload", { ignoreCache: true })]);
  await expect(row(page)).toBeVisible();
  await expect.poll(() => server.asked.slice(before).filter((one) => one === "GET /").length, "the page, and the worker with the page's list").toBe(2);
  expect(await page.evaluate(() => navigator.serviceWorker.ready.then(() => navigator.serviceWorker.controller))).toBe(null);
  // This list comes after the app's own one, so the worker gets the marker after all that the app sent.
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    new PerformanceObserver((list) => {
      if (list.getEntries().some((entry) => entry.name.endsWith("?once"))) active.postMessage({ keep: [`${location.origin}/api/hotkeys?marker`] });
    }).observe({ type: "resource" });
    await (await fetch("/api/bookmarks?once")).text();
  });
  await expect.poll(() => server.asked).toContain("GET /api/hotkeys?marker");
  expect(server.asked.filter((one) => one === "GET /api/bookmarks?once")).toHaveLength(1);
});

test("a card edited on the offline copy waits, then saves, and the page is live again", gate, async ({ page }) => {
  await open(page);
  await server.stop();
  await page.reload();
  await expect(page.locator("#save-warning-title")).toHaveText(/^Offline copy from \d\d:\d\d$/);
  const field = row(page).locator('[data-row-field="title"]');
  await field.fill("Pack both bags");
  await field.press("Enter");
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease") && localStorage.getItem(key).includes("Pack both bags")));
  await expect(line(page)).toBeVisible();
  // Changed elsewhere meanwhile: the page must not stay on its copy.
  await app.store.createTask(app.project.id, { title: "Added elsewhere" });
  await server.restart();
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.map((t) => t.title).sort()).toEqual(["Added elsewhere", "Pack both bags"]);
  await page.evaluate(() => document.activeElement.blur());
  await expect(page.locator(".task-row")).toHaveCount(2);
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator(".app-save-warning")).toBeHidden();
});

// An edit made in a row of the copy, as far as this browser's storage.
const pending = (page, text) => page.waitForFunction((text) => Object.keys(localStorage).some((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease") && localStorage.getItem(key).includes(text)), text);
const titleOf = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id)?.title;

test("an edit made on the copy is sent after the server restarted and the person signed in again", gate, async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "Before the restart" });
  await open(page);
  await server.stop();
  await page.reload();
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.fill("Edited without the server");
  await field.press("Enter");
  await pending(page, "Edited without the server");
  // A restart of the server (each release) ends every session: they are in memory.
  auth.sessions.clear();
  await server.restart();
  await expect(page.locator("#login-form")).toBeVisible({ timeout: 20_000 });
  expect(await titleOf(card.id)).toBe("Before the restart");
  await signIn(page);
  await expect.poll(() => titleOf(card.id)).toBe("Edited without the server");
  await expect(page.locator(`[data-task-order-row="${card.id}"]`)).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator(".app-save-warning")).toBeHidden();
});

// The save of the name brings the other device's text into the page's record, and the caret in the text
// keeps the page from a redraw: the editor still shows the copy's text (`seen` in project-documents.js).
test("text typed on the copy after its name was saved does not replace the text of another device", gate, async ({ page }) => {
  const doc = await app.store.createDocument(app.project.id, { title: "Packing list", body: "From the copy." });
  const saved = () => app.store.getDocument(app.project.id, doc.id);
  await open(page, `#project/${app.project.id}/documents/${doc.id}`);
  await server.stop();
  await page.reload();
  const text = page.getByRole("textbox", { name: "Document content", exact: true });
  await expect(text).toContainText("From the copy.");
  await page.locator(`[data-document-tab="${doc.id}"]`).press("F2");
  const name = page.getByRole("textbox", { name: "File name", exact: true });
  await name.fill("Packing list for Rome");
  await name.press("Enter");
  await pending(page, "Packing list for Rome");
  await text.click();
  await page.keyboard.press("ControlOrMeta+End");
  await app.store.updateDocument(app.project.id, doc.id, { revision: (await saved()).revision, body: "From another device." });
  await server.restart();
  await expect.poll(async () => (await saved()).title, { timeout: 15_000 }).toBe("Packing list for Rome");
  await expect(line(page), "the caret holds the copy back").toBeVisible();
  await expect(text).toContainText("From the copy.");
  await page.keyboard.type(" Mine.");
  await expect(page.locator("[data-document-save-problem]")).toContainText("This document changed elsewhere.");
  expect((await saved()).body).toBe("From another device.");
});

// The same for a card: the save of the priority brings the other device's name, and the caret in the row
// keeps the old name on screen (`undrawn` in app.js).
test("a card name typed on the copy after its priority was saved does not replace the name of another device", gate, async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "From the copy", priority: "low" });
  const saved = async () => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === card.id);
  await open(page);
  await server.stop();
  await page.reload();
  const title = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="priority"]`).selectOption("urgent");
  await pending(page, "urgent");
  await title.click();
  await page.keyboard.press("End");
  await app.store.updateTask(app.project.id, card.id, { revision: (await saved()).revision, title: "From another device" });
  await server.restart();
  await expect.poll(async () => (await saved()).priority, { timeout: 15_000 }).toBe("urgent");
  await expect(title, "the caret keeps the row as it is").toHaveValue("From the copy");
  await page.keyboard.type(" and mine");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease") && localStorage.getItem(key).includes('"conflicts"')));
  expect((await saved()).title).toBe("From another device");
});

test("an edit that the server refuses does not keep the page a copy, and the page says why", async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "Deleted elsewhere" });
  await open(page);
  await server.stop();
  await page.reload();
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.fill("Edited after its delete");
  await field.press("Enter");
  await pending(page, "Edited after its delete");
  await app.store.deleteTask(app.project.id, card.id, (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === card.id).revision);
  await server.restart();
  // A focused field holds a redraw back, on a copy as on a live page.
  await page.evaluate(() => document.activeElement.blur());
  await expect(line(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(`[data-task-order-row="${card.id}"]`)).toHaveCount(0);
  await expect(page.locator("#save-warning-title")).toHaveText("Changes are not saved");
});

test("one slow answer does not make a page with live data a read-only copy", async ({ page }) => {
  const other = await app.store.createProject({ title: "Slow to open" });
  const card = await app.store.createTask(other.id, { title: "Shown from the server" });
  await open(page);
  // The other project gets a copy, and the page goes back.
  await page.evaluate((id) => { location.hash = `#project/${id}/list`; }, other.id);
  await expect(page.locator(`[data-task-order-row="${card.id}"]`)).toBeVisible();
  await expect.poll(() => kept(page)).toContain(`/api/projects/${other.id}`);
  await page.evaluate((id) => { location.hash = `#project/${id}/list`; }, app.project.id);
  await expect(row(page)).toBeVisible();
  server.rule = (method, path) => path.startsWith(`/api/projects/${other.id}`) ? "slow" : null;
  await page.evaluate((id) => { location.hash = `#project/${id}/list`; }, other.id);
  await expect(page.locator(`[data-task-order-row="${card.id}"]`)).toBeVisible({ timeout: 10_000 });
  // At once: a page that took the copy would be live again some seconds later.
  expect(await line(page).count()).toBe(0);
  expect(await page.evaluate(() => fetch("/api/health").then((r) => r.ok))).toBe(true);
});

test.describe("a request without an answer", () => {
  // Firefox writes a console line when the worker ends a request without an answer.
  test.use({ allowErrors: [/^console: \[JavaScript Error: "Failed to load .*ServiceWorker/] });
  // 15 seconds is the page's own limit, and the worker's.
  test("a request that the server never answers ends in the worker after the page's time limit", gate, async ({ page }) => {
    await open(page);
    // An address that the worker answers, with no copy that could end the wait.
    expect(await kept(page)).not.toContain("/api/overview");
    server.rule = (method, path) => path === "/api/overview" ? "hang" : null;
    // The page gives up at once: its abort does not reach the worker.
    expect(await page.evaluate(() => fetch("/api/overview", { signal: AbortSignal.timeout(300) }).then(() => "answered", () => "gave up"))).toBe("gave up");
    await expect.poll(() => server.dropped, { timeout: 20_000 }).toContain("GET /api/overview");
  });
});

test("a board opened from the copy leaves this device's newer checkpoint as it is", async ({ page }) => {
  const board = await app.store.createBoard(app.project.id, { title: "Sketch" });
  const address = `#project/${app.project.id}/board/${board.id}`, mine = `/api/projects/${app.project.id}`;
  const checkpoint = () => page.evaluate(async ([project, board]) => (await (await import("/drawing-store.js")).localDrawing("ada", project, board))?.board.nodes.map((node) => node.id), [app.project.id, board.id]);
  await open(page, address);
  await expect(page.locator("#canvas")).toBeVisible();
  await expect.poll(checkpoint).toEqual([]);
  await expect.poll(() => page.evaluate(async ([name, path]) => (await (await caches.open(name)).match(path, { ignoreSearch: true }))?.text(), [COPIES, mine])).toContain('"nodes"');
  // A save since the copy was made: the checkpoint is newer than the copy.
  await page.evaluate(async ([project, board]) => {
    const { drawingCheckpoint, localDrawing } = await import("/drawing-store.js"), saved = await localDrawing("ada", project, board);
    await drawingCheckpoint("ada", saved.project, { ...saved.board, nodes: [{ id: "later", type: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Saved after the copy" }] }, false);
  }, [app.project.id, board.id]);
  await server.stop();
  await page.reload();
  await expect(line(page)).toBeVisible();
  // The board is ready: its tools name the checkpoint.
  await expect(page.locator("[data-drawing-save]")).toHaveCount(1);
  expect(await checkpoint()).toEqual(["later"]);
});

test("Capacity goes back from the copy's organisation cards to the project's own when the server is back", async ({ page }) => {
  const scope = page.locator("#capacity-scope"), filters = page.locator('[data-board-menu="filters"] > summary');
  await open(page, `#project/${app.project.id}/capacity`);
  await filters.click();
  await scope.selectOption("organisation");
  await expect.poll(() => kept(page)).toContain("/api/overview");
  await server.stop();
  await page.reload();
  await expect(line(page)).toBeVisible();
  await filters.click();
  await scope.selectOption("organisation");
  await expect(scope).toBeEnabled();
  await expect(scope).toHaveValue("organisation");
  // An open menu and a focused field hold a redraw back.
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.activeElement.blur());
  await server.restart();
  await back(page);
  await expect(line(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(scope).toHaveValue("project");
});

test("a lost connection leaves an open page as it is, not as its older copy", async ({ page }) => {
  await open(page);
  // From here on the 30-second check runs when the test says so.
  await page.clock.install();
  await page.reload();
  await expect(row(page)).toBeVisible();
  await app.store.updateTask(app.project.id, app.card.id, { ...(await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === app.card.id), title: "Newer than the copy" });
  await page.clock.runFor(2000);
  const shown = () => row(page).evaluate((row) => row.textContent + [...row.querySelectorAll("input,textarea")].map((el) => el.value).join());
  await expect.poll(shown).toContain("Newer than the copy");
  await server.stop();
  const asked = page.waitForEvent("requestfailed", (request) => request.url().includes("/api/")).catch(() => {});
  await page.clock.runFor(31_000);
  await asked;
  // Nothing may change, so there is nothing to wait for but the check's own answers.
  await page.waitForTimeout(500);
  expect(await shown()).toContain("Newer than the copy");
});

test("Home opened from its copy cannot save over the newer panels, and takes them when the server is back", async ({ page }) => {
  await open(page, "#home");
  await server.stop();
  await page.reload();
  await expect(page.locator('.home-panel[data-type="projects"]')).toBeVisible();
  await expect(page.locator('.home-panel[data-type="note"]')).toHaveCount(0);
  // Another device adds a panel.
  const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const reply = await fetch(`${app.base}/api/home`, { method: "PATCH", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ panels: [{ id: "n", type: "note", x: 0, y: 0, w: 6, h: 4, settings: { text: "From the other device" } }] }) });
  expect(reply.status).toBe(200);
  await page.locator("#home-edit").click();
  await page.locator('[data-board-menu="home-add"] > summary').click();
  await server.restart();
  // Home saves all its panels at once: from the copy, that would remove the new one.
  await page.locator('[data-home-add="stat"]').click();
  await expect(page.locator(".toast.error")).toContainText("Reconnect to save changes");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator('.home-panel[data-type="note"]')).toContainText("From the other device");
  await expect(page.locator(".home-panel")).toHaveCount(1);
});

test.describe("signed out", () => {
  // With no copy left, a start without the server fails, and Firefox and WebKit report each request.
  test.use({ allowErrors: [/^console: \[JavaScript Error: "Failed to load .*ServiceWorker|^TypeError: Load failed$|^\/127\.0\.0\.1:\d+\/api\/\S*\.$/] });
  test("signing out deletes the copies", gate, async ({ page }) => {
    await open(page);
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    await expect.poll(() => kept(page)).toEqual([]);
    await server.stop();
    await page.reload();
    // The login page, or the app's error when its session answer went with the other copies.
    await expect(page.locator("#login-form, .toast.error").first()).toBeVisible();
    await expect(page.locator("#app")).not.toContainText(app.project.title);
  });

  test("a start without the server and without a copy of the session shows nothing of the other copies", async ({ page }) => {
    await open(page, "#home");
    await elsewhere(page, "PATCH", "/home", { panels: [{ id: "n", type: "note", x: 0, y: 0, w: 6, h: 4, settings: { text: "Only for Ada" } }] });
    await page.reload();
    await expect(page.locator('.home-panel[data-type="note"]')).toContainText("Only for Ada");
    await expect.poll(() => page.evaluate(async (name) => (await (await caches.open(name)).match("/api/home"))?.text(), COPIES)).toContain("Only for Ada");
    // The copy of the session is gone (it is older than 7 days, for example); the other copies are not.
    await page.evaluate(async (name) => (await caches.open(name)).delete("/api/session"), COPIES);
    await server.stop();
    await page.clock.install();
    await page.reload();
    await expect(line(page)).toHaveText("The local server is not available. Connect to its network again to save changes.");
    await expect(page.locator(".home-panel")).toHaveCount(0);
    await expect(page.locator("#app")).not.toContainText("Only for Ada");
    // The server answers again: the page starts again by itself, with the server's data.
    await page.evaluate(() => { window.sameStart = true; });
    await server.restart();
    await page.clock.fastForward(31_000);
    await expect(page.locator('.home-panel[data-type="note"]')).toContainText("Only for Ada");
    await expect(line(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.sameStart)).toBeUndefined();
  });

  test("a signed-out browser that starts without the server gets the sign-in page when the server answers", async ({ page }) => {
    await open(page);
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    await server.stop();
    await page.clock.install();
    await page.reload();
    await expect(line(page)).toHaveText("The local server is not available. Connect to its network again to save changes.");
    await server.restart();
    await page.clock.fastForward(31_000);
    await expect(page.locator("#login-form")).toBeVisible();
  });
});

test("an answer that the person is signed out deletes the copies", gate, async ({ page, context }) => {
  await open(page);
  await context.clearCookies();
  // A bare request, so only the worker can delete them.
  expect(await page.evaluate(() => fetch("/api/projects").then((r) => r.status))).toBe(401);
  await expect.poll(() => kept(page)).toEqual([]);
});

test("a refused project loses its copy, and a new release drops the old one's files", async ({ page }) => {
  await open(page);
  await page.evaluate(async ([copies, files]) => {
    await (await caches.open(copies)).put("/api/projects/p-gone", new Response("{}"));
    const cache = await caches.open(files);
    await cache.put("/assets/old.js", new Response(""));
    await cache.put("/", new Response("", { headers: { etag: "old" } }));
  }, [COPIES, FILES]);
  expect(await page.evaluate(() => fetch("/api/projects/p-gone").then((r) => r.ok))).toBe(false);
  await expect.poll(() => kept(page)).not.toContain("/api/projects/p-gone");
  expect(await kept(page)).toContain("/api/projects");
  await page.reload();
  await expect(row(page)).toBeVisible();
  await expect.poll(() => kept(page, FILES)).toEqual(expect.arrayContaining(["/"]));
  expect(await kept(page, FILES)).not.toContain("/assets/old.js");
});

// Browsers have no service workers on plain HTTP outside localhost.
const lan = process.env.LAN_TEST_HOST || Object.values(os.networkInterfaces()).flat().find((a) => a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address;
test("over plain HTTP on the local network the app starts as before, with no error", async ({ page }) => {
  test.skip(!lan, "Set LAN_TEST_HOST to a local private IPv4 address for this test.");
  const plain = await startCustomApp("offline-copy-lan", { host: lan, server: () => ({ productionAssets: true }) });
  try {
    await page.goto(plain.base);
    await expect(page.locator(".home-panel").first()).toBeVisible();
    expect(await page.evaluate(() => [isSecureContext, "caches" in window])).toEqual([false, false]);
  } finally {
    await page.goto("about:blank");
    await plain.close();
  }
});

// What another device does, past the gateway.
const requests = (path) => server.asked.filter((entry) => entry.split("?")[0] === path).length;
const note = (text) => ({ panels: [{ id: "n", type: "note", x: 0, y: 0, w: 6, h: 4, settings: { text } }] });
// Rewrites when a stored answer was kept, to make it older.
const age = (page, path, hours) => page.evaluate(async ([name, path, hours]) => {
  const cache = await caches.open(name), at = new Date(Date.now() - hours * 3_600_000);
  for (const request of await cache.keys()) if (!path || new URL(request.url).pathname === path) {
    const copy = await cache.match(request);
    await cache.put(request, new Response(await copy.text(), { headers: { "Content-Type": "application/json", "X-Pencils-Copy": at.toISOString() } }));
  }
  return at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}, [COPIES, path, hours]);

test.describe("the server answers some requests with errors", () => {
  test.use({ allowErrors: [/^50[03] (GET|PATCH) \/api\//] });

  test("Home stays a read-only copy while its panels fail to load", async ({ page }) => {
    await open(page, "#home");
    await elsewhere(page, "PATCH", "/home", { panels: [{ id: "projects", type: "projects", x: 0, y: 0, w: 12, h: 4, settings: {} }] });
    await page.reload();
    await expect(page.locator(".home-panel")).toHaveCount(1);
    await expect.poll(() => kept(page)).toContain("/api/home");
    await server.stop();
    await page.reload();
    await expect(page.locator(".home-panel")).toHaveCount(1);
    await elsewhere(page, "PATCH", "/home", note("Newer panel"));
    server.rule = (method, path) => method === "GET" && path === "/api/home" ? 503 : null;
    await server.restart();
    const before = requests("GET /api/home");
    await back(page);
    await expect.poll(() => requests("GET /api/home")).toBeGreaterThan(before);
    await expect.poll(() => requests("GET /api/hotkeys")).toBeGreaterThan(0);
    await page.locator("#home-edit").click();
    await page.locator('[data-board-menu="home-add"] > summary').click();
    await page.locator('[data-home-add="stat"]').click();
    await expect(page.locator(".toast.error").last()).toContainText("Reconnect to save changes");
    await expect(line(page)).toContainText("Offline copy from");
    expect(requests("PATCH /api/home")).toBe(0);
    server.rule = null;
    await back(page);
    await expect(page.locator('.home-panel[data-type="note"]')).toContainText("Newer panel");
    await expect(line(page)).toHaveCount(0);
  });

  test("a failed Search order, or any other error, does not end the copy", async ({ page }) => {
    await open(page);
    await server.stop();
    await page.reload();
    await expect(line(page)).toBeVisible();
    server.rule = (method, path) => path === "/api/search-items" ? 500 : null;
    await server.restart();
    const before = requests("GET /api/search-items");
    await back(page);
    // Two tries: the first one's result is on the page when the second starts.
    await expect.poll(() => requests("GET /api/search-items"), { timeout: 15_000 }).toBeGreaterThan(before + 1);
    await expect(line(page)).toBeVisible();
    await expect(page.locator("#save-warning-title")).toHaveText(/^Offline copy from/);
    server.rule = null;
    await back(page);
    await expect(line(page)).toHaveCount(0);
  });
});

for (const [name, rule, wait] of [["does not answer", "hang", 14_000], ["is stopped behind a proxy", 502, 5000]])
  test.describe(name, () => {
    test.use({ allowErrors: [/^502 /] });
    test(`the copy opens when the server ${name}`, gate, async ({ page }) => {
      await open(page);
      server.rule = () => rule;
      await page.reload();
      await expect(row(page)).toBeVisible({ timeout: wait });
      await expect(line(page)).toContainText("Offline copy from");
      server.rule = null;
      await back(page);
      await expect(line(page)).toHaveCount(0, { timeout: 25_000 });
    });
  });

test("a project setting cannot be saved from the copy, also when the server is back", async ({ page }) => {
  const template = (name) => ({ name, task: { title: name } });
  const project = async () => (await app.store.snapshot(app.project.id)).project;
  const set = async (names) => elsewhere(page, "PATCH", `/projects/${app.project.id}`, { revision: (await project()).revision, templates: names.map(template) });
  await open(page);
  await set(["One"]);
  await page.reload();
  await expect(row(page)).toBeVisible();
  await expect.poll(() => page.evaluate(async ([name, path]) => (await (await caches.open(name)).match(path, { ignoreSearch: true }))?.text(), [COPIES, `/api/projects/${app.project.id}`])).toContain('"One"');
  await server.stop();
  await page.reload();
  await expect(line(page)).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.locator("#global-search-input").fill("Card templates");
  await page.locator(".search-dialog").getByRole("button", { name: "Card templates", exact: true }).click();
  await expect(page.locator('[data-feature="template-delete"]')).toHaveCount(1);
  await set(["One", "Two"]);
  await server.restart();
  await back(page);
  // The open dialog holds the live data back, so the page is still the copy.
  await page.locator('[data-feature="template-delete"]').click();
  await expect(page.locator(".toast.error").last()).toContainText("Reconnect to save changes");
  expect((await project()).templates.map((t) => t.name)).toEqual(["One", "Two"]);
  await page.locator('dialog [data-action="dialog-close"]').last().click();
  await expect(line(page)).toHaveCount(0, { timeout: 12_000 });
});

test("a refresh of an open page does not take the copy's older cards", async ({ page }) => {
  const mine = `/api/projects/${app.project.id}`;
  const card = await app.store.createTask(app.project.id, { title: "As in the copy" });
  await open(page);
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await expect(field).toHaveValue("As in the copy");
  await app.store.updateTask(app.project.id, card.id, { ...card, title: "Newer than the copy" });
  await expect(field).toHaveValue("Newer than the copy");
  // The server says "read everything again", then goes away for that.
  server.rule = (method, path) => path.startsWith(`${mine}/delta`) ? { full: true, version: 1 } : /^\/api\/(projects|organisations)/.test(path) ? "refuse" : null;
  const before = server.asked.length;
  await app.store.createTask(app.project.id, { title: "Wakes the page" });
  await expect.poll(() => server.asked.slice(before).filter((entry) => /GET \/api\/(projects|organisations)(\?|$)/.test(entry)).length).toBeGreaterThan(1);
  // Nothing may change, so there is nothing to wait for.
  await page.waitForTimeout(500);
  await expect(field).toHaveValue("Newer than the copy");
  await expect(line(page)).toHaveCount(0);
});

test("a project deleted while its copy was open closes when the server is back", async ({ page }) => {
  const gone = await app.store.createProject({ title: "Short lived" });
  await open(page);
  await page.goto(`${server.base}/#project/${gone.id}/list`);
  await expect.poll(() => kept(page)).toContain(`/api/projects/${gone.id}`);
  await server.stop();
  await page.reload();
  await expect(line(page)).toBeVisible();
  await elsewhere(page, "DELETE", `/projects/${gone.id}`, { revision: (await app.store.snapshot(gone.id)).project.revision });
  await server.restart();
  await back(page);
  await expect(page.locator(".home-panel").first()).toBeVisible();
  await expect(line(page)).toHaveCount(0, { timeout: 15_000 });
});

test("copies of projects the person no longer has go with the next list", async ({ page }) => {
  await open(page);
  await page.evaluate(async (name) => {
    const cache = await caches.open(name);
    for (const path of ["/api/projects/p-gone", "/api/overview"]) await cache.put(path, new Response("{}", { headers: { "X-Pencils-Copy": new Date().toISOString() } }));
  }, COPIES);
  await page.evaluate(() => fetch("/api/projects").then((r) => r.text()));
  await expect.poll(() => kept(page)).not.toContain("/api/projects/p-gone");
  const left = await kept(page);
  expect(left).not.toContain("/api/overview");
  expect(left).toContain(`/api/projects/${app.project.id}`);
});

test("copies older than seven days are not shown", async ({ page }) => {
  await open(page);
  await age(page, "", 24 * 7 + 1);
  await server.stop();
  await page.reload();
  await expect(page.locator(".toast.error").first()).toBeVisible();
  await expect(page.locator("#app")).not.toContainText(app.project.title);
  await expect.poll(() => kept(page)).toEqual([]);
});

test("each project and each list has one copy, and the page names the time of what it shows", async ({ page }) => {
  await open(page);
  const mine = `/api/projects/${app.project.id}`;
  await page.evaluate(async (mine) => {
    for (const path of [`${mine}?boards=summary&board=b-1`, `${mine}?boards=summary&board=b-2`, "/api/visits?days=1&kinds=card", "/api/visits?days=2&kinds=card"]) await (await fetch(path)).text();
  }, mine);
  await expect.poll(async () => (await kept(page)).filter((path) => path === "/api/visits").length).toBe(1);
  expect((await kept(page)).filter((path) => path === mine)).toHaveLength(1);
  const time = await age(page, mine, 3);
  await server.stop();
  await page.reload();
  await expect(line(page)).toContainText(time);
});

test.describe("signed out without the server", () => {
  // Firefox and WebKit report each request that fails.
  // Firefox also writes a line for each font of the settings page that it cannot get.
  test.use({ allowErrors: [/^console: \[JavaScript Error: "(Failed to load .*ServiceWorker|downloadable font: download failed)|^TypeError: Load failed$|^\/127\.0\.0\.1:\d+\/api\/\S*\.$/] });
  test("signing out without the server lasts: the sign-in page, no copies, and the session ends when the server is back", gate, async ({ page }) => {
    await open(page);
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    await expect(page.locator('[data-feature="logout"]')).toBeVisible();
    const cookie = await ADA(page);
    await server.stop();
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator("#app")).not.toContainText(app.project.title);
    expect(await kept(page)).toEqual([]);
    await server.restart();
    // The cookie is still in the browser: a new start must not use it.
    await page.reload();
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator("#app")).not.toContainText(app.project.title);
    expect((await fetch(`${app.base}/api/projects`, { headers: { cookie } })).status).toBe(401);
    await expect.poll(() => kept(page)).toEqual([]);
    // The same person signs in again, and stays signed in.
    await signIn(page);
    await expect(page.locator('[data-feature="logout"]')).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-feature="logout"]')).toBeVisible();
  });

  test("the sign-in page that stays open ends the session when the server is back", async ({ page }) => {
    await open(page);
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    await expect(page.locator('[data-feature="logout"]')).toBeVisible();
    const cookie = await ADA(page);
    await server.stop();
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    await server.restart();
    await back(page);
    await expect.poll(async () => (await fetch(`${app.base}/api/projects`, { headers: { cookie } })).status).toBe(401);
  });

  test("after a sign-out without the server, the Back button does not bring the app back", async ({ page }) => {
    await open(page, "#home");
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    await expect(page.locator('[data-feature="logout"]')).toBeVisible();
    await server.stop();
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    await page.goBack();
    await page.waitForFunction(() => !location.hash.includes("settings"));
    // The page had its turn to draw.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator("#app")).not.toContainText(app.project.title);
  });

  // The page of a sign-out without the server, with the page's time in the test's hands. The server
  // is back afterwards, but does not hear of the sign-out: the browser's cookie is still good.
  async function signedOutUnheard(page, card) {
    await open(page);
    await server.stop();
    await page.clock.install();
    await page.reload();
    await expect(row(page)).toBeVisible();
    if (card) {
      const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
      await field.fill("Edited before the sign-out");
      await field.press("Enter");
      await pending(page, "Edited before the sign-out");
    }
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    server.rule = (method, path) => method === "DELETE" && path === "/api/session" ? "refuse" : null;
    await server.restart();
    server.asked.length = 0;
    // The 30-second check, and the next try to end the session.
    await page.clock.fastForward(31_000);
    await expect.poll(() => server.asked).toContain("DELETE /api/session");
    await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  }

  test("the sign-in page asks the server only about the session while its cookie is still good", async ({ page }) => {
    await signedOutUnheard(page);
    expect(server.asked.filter((asked) => asked.includes(" /api/") && !/ \/api\/(session|health)$/.test(asked))).toEqual([]);
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator("#app")).not.toContainText(app.project.title);
  });

  test("a person who stays after a sign-out, for an edit that the browser cannot keep, gets nothing more of the app", async ({ page }) => {
    const card = await app.store.createTask(app.project.id, { title: "Storage is full" });
    await open(page);
    await server.stop();
    await page.reload();
    // The browser's storage takes no more of the queue's edits.
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("pencils:pending:") && !key.endsWith(":lease")) throw new DOMException("full", "QuotaExceededError");
        return set.call(this, key, value);
      };
    });
    const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
    await field.fill("Only in this tab");
    await field.press("Enter");
    await expect(page.locator("#save-warning-toggle")).toBeVisible();
    await page.goto(`${server.base}/#project/${app.project.id}/settings/account`);
    // The browser asks, because the edit is nowhere else, and the person stays.
    page.on("dialog", (dialog) => dialog.type() === "beforeunload" ? dialog.dismiss() : dialog.accept());
    const question = page.waitForEvent("dialog");
    await page.locator('[data-feature="logout"]').click();
    expect((await question).type()).toBe("beforeunload");
    server.asked.length = 0;
    await page.locator('.tabs [data-view="documents"]').click();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    // The page is as it was, and asks the server for nothing.
    await expect(page.locator('[data-feature="logout"]')).toBeVisible();
    expect(server.asked.filter((asked) => asked.includes(" /api/") && !/ \/api\/(session|health)$/.test(asked))).toEqual([]);
  });

  test("an edit made before a sign-out without the server waits for the next sign-in", async ({ page }) => {
    const card = await app.store.createTask(app.project.id, { title: "Before the sign-out" });
    await signedOutUnheard(page, card);
    expect(server.asked.filter((asked) => asked.startsWith("PATCH "))).toEqual([]);
    expect(await titleOf(card.id)).toBe("Before the sign-out");
    server.rule = null;
    await signIn(page);
    await expect.poll(() => titleOf(card.id)).toBe("Edited before the sign-out");
  });
});

test("while a field in use holds the copy back, the page says that the server answers again", async ({ page }) => {
  await open(page);
  await server.stop();
  await page.reload();
  await expect(line(page)).toContainText("Reconnect to save changes.");
  await row(page).locator('[data-row-field="title"]').focus();
  await server.restart();
  await back(page);
  await expect(line(page)).toContainText("The server answers again.", { timeout: 20_000 });
  // The field loses focus: the current data comes.
  await page.evaluate(() => document.activeElement.blur());
  await expect(line(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(row(page)).toBeVisible();
});

// A live page with the page's time in the test's hands (the 30-second check).
async function liveWithClock(page) {
  await open(page);
  await page.clock.install();
  await page.reload();
  await expect(row(page)).toBeVisible();
}
// A restart of the server ends every session and every connection.
async function restartServer() {
  await server.stop();
  auth.sessions.clear();
  await server.restart();
}

test("after a restart of the server, a live page goes to the sign-in page by itself", async ({ page }) => {
  await liveWithClock(page);
  await restartServer();
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
});

test("an edit that the restarted server refuses brings the sign-in page, and goes after the sign-in", async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "Before the restart" });
  await editRefused(page, card);
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
  expect(await titleOf(card.id)).toBe("Before the restart");
  await signIn(page);
  await expect.poll(() => titleOf(card.id)).toBe("Edited after the restart");
});

test("after a restart of the server, a page with an edited document goes to the sign-in page", async ({ page }) => {
  const doc = await app.store.createDocument(app.project.id, { title: "Notes", body: "First line." });
  await open(page, `#project/${app.project.id}/documents/${doc.id}`);
  await page.clock.install();
  await page.reload();
  await page.locator(".cm-content").click();
  await page.keyboard.type("More. ");
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).documents.find((d) => d.id === doc.id).body).toContain("More.");
  // The caret stays in the document, which holds every redraw back.
  await expect(page.locator(".cm-content")).toBeFocused();
  await restartServer();
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
});

test("after a restart of the server, a page with an open table goes to the sign-in page", gate, async ({ page }) => {
  let table = await app.store.createDocument(app.project.id, { title: "Costs", document_type: "table" });
  const data = blankTable(table.id, "Costs");
  data.workbook.sheets["sheet-1"].cellData = { 0: { 0: { v: "Item" } } };
  table = await app.store.updateDocument(app.project.id, table.id, { revision: table.revision, table: data });
  await open(page, `#project/${app.project.id}/documents/${table.id}`);
  await page.clock.install();
  await page.reload();
  // The formula bar shows the selected cell: text that nobody typed.
  await expect(page.locator(".sheet-formula")).toHaveValue("Item");
  await restartServer();
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
});

test("after a restart of the server, a page with a saved settings field goes to the sign-in page", async ({ page }) => {
  const project = await app.store.createProject({ title: "Settings here" });
  await open(page);
  await page.clock.install();
  await page.goto(`${server.base}/#project/${project.id}/settings/general`);
  await page.reload();
  const name = page.locator('#project-form [name="title"]');
  await name.fill("Settings there");
  await name.blur();
  await expect(page.locator("[data-settings-save-state]")).toHaveText("Saved");
  await expect.poll(async () => (await app.store.snapshot(project.id)).project.title).toBe("Settings there");
  await restartServer();
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
});

test("an edit that the browser cannot keep holds the page when the session ended, and the page says so", async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "Storage is full" });
  await liveWithClock(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("pencils:pending:") && !key.endsWith(":lease")) throw new DOMException("full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  await restartServer();
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.fill("Only in this tab");
  await field.press("Enter");
  await expect(page.locator("#save-warning-title")).toHaveText("Browser draft is not saved");
  await page.evaluate(() => document.activeElement.blur());
  await page.clock.fastForward(31_000);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  // A new start would lose the edit: the page stays, and says why.
  await expect(field).toHaveValue("Only in this tab");
  await expect(page.locator(".toast.error", { hasText: "Your session ended" })).toBeVisible();
  await expect(page.locator("#login-form")).toHaveCount(0);
});

test("a sign-out elsewhere that this tab hears of late still brings the sign-in page", async ({ page }) => {
  await open(page);
  // The other tab's sign-out is complete: the session ended and the mark is gone again.
  auth.sessions.clear();
  await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "pencils:signed-out", newValue: "1" })));
  await expect(page.locator("#login-form")).toBeVisible();
});

// A page whose edit the restarted server refused: the edit waits for a sign-in.
async function editRefused(page, card) {
  await liveWithClock(page);
  await restartServer();
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.fill("Edited after the restart");
  await field.press("Enter");
  await pending(page, "Edited after the restart");
  await expect(page.locator("#save-warning-title")).toHaveText("Changes are not saved");
}
// Somebody signs in in another tab of this browser.
async function signInElsewhere(context, person = login) {
  const other = await context.newPage();
  await other.goto(server.base);
  await other.locator("[name=username]").fill(person.username);
  await other.locator("[name=password]").fill(person.password);
  await other.locator("#login-form [type=submit]").click();
  await expect(other.locator(".main")).toBeVisible();
  await other.close();
}

test("an edit that waited for a sign-in goes when the person signs in again in another tab", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "Before the other tab" });
  await editRefused(page, card);
  await signInElsewhere(context);
  await page.clock.fastForward(31_000);
  await expect.poll(() => titleOf(card.id)).toBe("Edited after the restart");
  // The warning is in the page but hidden when nothing waits.
  await expect(page.locator("#save-warning-toggle")).toBeHidden();
  await expect(page.locator("#login-form")).toHaveCount(0);
});

test("after the person signs in again in another tab, this tab gets live changes again", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "Before the other device" });
  await liveWithClock(page);
  await restartServer();
  // The browser connects the live events again, and the server refuses them for good.
  server.asked.length = 0;
  await expect.poll(() => server.asked.filter((asked) => asked.startsWith("GET /api/events")).length, { timeout: 15_000 }).toBeGreaterThan(0);
  await signInElsewhere(context);
  await page.clock.fastForward(31_000);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  const fresh = (await app.store.snapshot(app.project.id)).tasks.find((task) => task.id === card.id);
  await elsewhere(page, "PATCH", `/projects/${app.project.id}/tasks/${card.id}`, { revision: fresh.revision, title: "From another device" });
  // No move of the clock: the change comes by the live events, not by the 30-second check.
  await expect(page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`)).toHaveValue("From another device");
});

test("when another person signs in elsewhere, a tab with an edit that waits starts again and sends nothing", async ({ page, context }) => {
  const bob = { username: "bob", password: "another-test-password" };
  await auth.save({ ...bob, admin: false, organisations: {} });
  const card = await app.store.createTask(app.project.id, { title: "Ada's card" });
  await editRefused(page, card);
  server.asked.length = 0;
  await page.evaluate(() => { window.sameStart = true; });
  await signInElsewhere(context, bob);
  await page.clock.fastForward(31_000);
  // The new start is Bob's page: nothing of Ada's project, and her edit stays in the browser.
  await page.waitForFunction(() => !window.sameStart);
  await expect(page.locator(".main")).toBeVisible();
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  await expect(page.locator(`[data-task-order-row="${card.id}"]`)).toHaveCount(0);
  await expect(page.locator("#app")).not.toContainText("Edited after the restart");
  expect(server.asked.filter((asked) => asked.startsWith("PATCH "))).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("pencils:pending:ada:") && localStorage.getItem(key).includes("Edited after the restart")))).toBe(true);
  expect(await titleOf(card.id)).toBe("Ada's card");
});

// Another tab of the same person signs out, with the server there.
async function signOutElsewhere(page, context) {
  const other = await context.newPage();
  await other.goto(`${server.base}/#project/${app.project.id}/settings/account`);
  await other.locator('[data-feature="logout"]').click();
  await expect(other.locator("#login-form")).toBeVisible();
  await other.close();
  // This tab had its turn.
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
}

test("a sign-out in another tab waits for the card that this tab writes, and its draft stays", async ({ page, context }) => {
  await liveWithClock(page);
  await newCard(page);
  await page.locator("#task-form [name=title]").fill("Half typed");
  await signOutElsewhere(page, context);
  await expect(page.locator("#task-form [name=title]")).toHaveValue("Half typed");
  // The tab says why it waits.
  await expect(page.locator(".toast.error")).toContainText("Your session ended");
  await expect(page.locator("#save-warning-title")).toHaveText("Your session ended");
  // The person closes the card and keeps its draft: the next check brings the sign-in page.
  page.on("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-form")).toHaveCount(0);
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).some((key) => !key.startsWith("pencils:pending:") && localStorage.getItem(key).includes("Half typed")))).toBe(true);
});

test("a tab that waited for the sign-in page stops its warning when the person is signed in again", async ({ page, context }) => {
  await liveWithClock(page);
  await newCard(page);
  await page.locator("#task-form [name=title]").fill("Half typed");
  await signOutElsewhere(page, context);
  await expect(page.locator("#save-warning-title")).toHaveText("Your session ended");
  await signInElsewhere(context);
  // The person closes the card before the next check, so nothing holds the page then.
  page.on("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-form")).toHaveCount(0);
  await page.clock.fastForward(31_000);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  await expect(page.locator("#save-warning-toggle")).toBeHidden();
  await expect(page.locator(".toast.error")).toHaveCount(0);
  await expect(page.locator("#login-form")).toHaveCount(0);
});

test("an edit of a tab that waited for the sign-in page goes at the check that finds the person signed in again", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "Before the restart" });
  await editRefused(page, card);
  // Text in another field holds the way to the sign-in page.
  await row(page).locator('[data-row-field="title"]').evaluate((el) => { el.value = "Typed, not saved"; });
  await page.clock.fastForward(31_000);
  await expect(page.locator(".toast.error", { hasText: "Your session ended" })).toBeVisible();
  await signInElsewhere(context);
  await page.clock.fastForward(31_000);
  await expect.poll(() => titleOf(card.id)).toBe("Edited after the restart");
  await expect(page.locator(".toast.error", { hasText: "Your session ended" })).toHaveCount(0);
});

test("a copy that waited for the sign-in page stops its warning when the person is signed in again", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "On the copy" });
  await open(page);
  await server.stop();
  await page.clock.install();
  await page.reload();
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.fill("Typed on the copy");
  auth.sessions.clear();
  await server.restart();
  await page.clock.fastForward(6_000);
  const note = page.locator(".toast.error", { hasText: "Your session ended" });
  await expect(note).toBeVisible();
  await signInElsewhere(context);
  await page.clock.fastForward(6_000);
  await expect(note).toHaveCount(0);
  await expect(page.locator("#save-warning-title")).not.toHaveText("Your session ended");
  await expect(field).toHaveValue("Typed on the copy");
});

onDevices(["phone"], () => {
  test("a phone with an open card says that the session ended until the person dismisses it", async ({ page }) => {
    const card = await app.store.createTask(app.project.id, { title: "Read on the phone" });
    await liveWithClock(page);
    await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
    await expect(page.locator("#task-form")).toBeVisible();
    await restartServer();
    await page.clock.fastForward(31_000);
    // The card covers the top bar and its warning, so the message stays, above the card.
    const note = page.locator(".toast.error", { hasText: "Your session ended" });
    await expect(note).toBeVisible();
    await page.clock.fastForward(10_000);
    await expect(note).toBeVisible();
    await expect(page.locator("#toasts:popover-open")).toHaveCount(1);
    expect(await note.evaluate((el) => {
      const box = el.querySelector(".toast-text").getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    await note.locator("[data-toast-close]").click();
    await expect(note).toHaveCount(0);
  });
});

// Search loads two lists when it opens: the server must not stop under them.
async function openSearch(page) {
  const loaded = Promise.all(["/api/bookmarks", "/api/search-items"].map((path) => page.waitForResponse((response) => new URL(response.url()).pathname === path)));
  await page.keyboard.press("Control+k");
  await expect(page.locator("dialog.search-dialog")).toBeVisible();
  await loaded;
}

onDevices(["desktop", "phone"], () => {
  test("with Search open, the message that the session ended is above it", gate, async ({ page }) => {
    await liveWithClock(page);
    await openSearch(page);
    await restartServer();
    await page.clock.fastForward(31_000);
    const note = page.locator(".toast.error", { hasText: "Your session ended" });
    await expect(note).toBeVisible();
    // A blocking dialog blurs and covers the page under it. The messages are in the browser's top
    // layer, after the dialog, and look as they do on the page.
    const box = await page.locator("#toasts").evaluate((el) => {
      const style = getComputedStyle(el), rect = el.getBoundingClientRect();
      return { above: el.matches(":popover-open") && !!document.querySelector("dialog.search-dialog:modal"), border: style.borderTopWidth, padding: style.paddingTop, background: style.backgroundColor, overflow: style.overflowY, centre: Math.round(Math.abs(rect.x + rect.width / 2 - innerWidth / 2)), below: Math.round(innerHeight - rect.bottom) > 0, inside: rect.top > 0 && rect.left >= 0 && rect.right <= innerWidth };
    });
    expect(box).toEqual({ above: true, border: "0px", padding: "0px", background: "rgba(0, 0, 0, 0)", overflow: "visible", centre: 0, below: true, inside: true });
    // The message itself holds nothing: after Search closes, the next check brings the sign-in page.
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.search-dialog")).toHaveCount(0);
    await page.clock.fastForward(31_000);
    await expect(page.locator("#login-form")).toBeVisible();
  });
});

test("a message above Search goes back to the page when the person is signed in again", async ({ page, context }) => {
  await liveWithClock(page);
  await openSearch(page);
  await restartServer();
  await page.clock.fastForward(31_000);
  const note = page.locator(".toast.error", { hasText: "Your session ended" });
  await expect(note).toBeVisible();
  await signInElsewhere(context);
  await page.clock.fastForward(31_000);
  await expect(note).toHaveCount(0);
  expect(await page.locator("#toasts").getAttribute("popover")).toBeNull();
  await expect(page.locator("dialog.search-dialog")).toBeVisible();
});

// Another tab signs out while the server is away: the server does not hear of it, and that tab closes.
async function signOutUnheardElsewhere(context) {
  const other = await context.newPage();
  await other.goto(`${server.base}/#project/${app.project.id}/settings/account`);
  await other.locator('[data-feature="logout"]').click();
  await expect(other.locator("#login-form")).toBeVisible();
  await other.close();
}
const signedIn = async (cookie) => !!(await (await fetch(`${app.base}/api/session`, { headers: { cookie } })).json()).user;

test("a copy that waits after a sign-out elsewhere loads nothing when the server answers, and tells it of the sign-out", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "Held on the copy" });
  await open(page);
  const cookie = await ADA(page);
  await server.stop();
  await page.clock.install();
  await page.reload();
  // Text in a field without the caret: it holds the way to the sign-in page, but not the copy.
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.evaluate((el) => { el.value = "Typed on the copy"; });
  await signOutUnheardElsewhere(context);
  const note = page.locator(".toast.error", { hasText: "Your session ended" });
  await expect(note).toBeVisible();
  await server.restart();
  server.asked.length = 0;
  // The server still takes the cookie: the copy must not ask if that is a session, nor load with it.
  await page.clock.fastForward(6_000);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  expect(server.asked.filter((asked) => /^GET \/api\/(session|projects)/.test(asked))).toEqual([]);
  await expect(note).toBeVisible();
  // The tab that signed out is gone, so this tab tells the server.
  await page.clock.fastForward(6_000);
  await expect.poll(() => signedIn(cookie)).toBe(false);
  // The text is given up: the sign-in page comes.
  await field.evaluate((el) => { el.value = el.defaultValue; });
  await page.clock.fastForward(6_000);
  await expect(page.locator("#login-form")).toBeVisible();
});

test("a tab that waits after a sign-out elsewhere loads nothing more, and tells the server of the sign-out", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "Held on the page" });
  await liveWithClock(page);
  const cookie = await ADA(page);
  // Text in a field without the caret: nothing holds the 30-second check back.
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.evaluate((el) => { el.value = "Typed, not saved"; });
  await server.stop();
  await signOutUnheardElsewhere(context);
  await expect(page.locator(".toast.error", { hasText: "Your session ended" })).toBeVisible();
  await server.restart();
  server.asked.length = 0;
  await page.clock.fastForward(31_000);
  // The check had its turn: the page asked the server something.
  await expect.poll(() => server.asked.length).toBeGreaterThan(0);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  expect(server.asked.filter((asked) => asked.startsWith("GET /api/projects"))).toEqual([]);
  await expect.poll(() => signedIn(cookie)).toBe(false);
  await expect(field).toHaveValue("Typed, not saved");
});

async function boardWithClock(page) {
  const board = (await app.store.snapshot(app.project.id)).boards[0];
  await open(page, `#project/${app.project.id}/board/${board.id}`);
  await page.clock.install();
  await page.reload();
  await page.locator("#canvas").waitFor();
}

test("a board that waits after a sign-out elsewhere asks the server only to end the session", async ({ page, context }) => {
  await boardWithClock(page);
  // A selected tool holds the page.
  await page.locator('.board-tools [data-tool="sticky"]').click();
  await server.stop();
  await signOutUnheardElsewhere(context);
  await expect(page.locator(".toast.error", { hasText: "Your session ended" })).toBeVisible();
  await server.restart();
  server.asked.length = 0;
  // The board asks who is here every 0.8 seconds, and the server still takes the cookie.
  await page.clock.fastForward(12_000);
  await expect.poll(() => requests("DELETE /api/session")).toBe(1);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  // The live events are the browser's own connection, and it comes back by its own timer: an event
  // loads nothing while the page waits.
  expect(server.asked.filter((asked) => !["DELETE /api/session", "GET /api/health", "GET /api/events"].includes(asked.split("?")[0]))).toEqual([]);
});

test("on a board, the top bar says at once that the server is away and that it is back", async ({ page }) => {
  await boardWithClock(page);
  await server.stop();
  await page.clock.fastForward(1_000);
  await expect(page.locator("#save-warning-title")).toHaveText("Server not available");
  await server.restart();
  await page.clock.fastForward(1_000);
  await expect(page.locator("#save-warning-toggle")).toBeHidden();
});

test("the line that the server is away goes after a check that found the caret in a field", async ({ page }) => {
  await liveWithClock(page);
  await server.stop();
  // Two checks, and the check for a new release with the second one, find no server.
  await page.clock.fastForward(61_000);
  await expect(page.locator("#save-warning-title")).toHaveText("Server not available");
  // A change of view draws the line.
  const view = (name) => page.evaluate((hash) => { location.hash = hash; }, `#project/${app.project.id}/${name}`);
  await expect(async () => {
    await view("tree");
    await view("list");
    await expect(line(page)).toHaveText("The local server is not available. Connect to its network again to save changes.", { timeout: 1_000 });
  }).toPass();
  await row(page).locator('[data-row-field="title"]').focus();
  await server.restart();
  server.asked.length = 0;
  // The check holds its redraw back for the caret, and asks only about the session.
  await page.clock.fastForward(30_000);
  await expect.poll(() => requests("GET /api/session")).toBeGreaterThan(0);
  await page.evaluate(() => fetch("/api/health").then((answer) => answer.ok));
  // The header's warning goes with that answer.
  await expect(page.locator("#save-warning-toggle")).toBeHidden();
  await page.evaluate(() => document.activeElement.blur());
  await page.clock.fastForward(31_000);
  await expect(line(page)).toHaveCount(0);
});

test("a sign-out in another tab waits for text that this tab holds, then brings the sign-in page", async ({ page, context }) => {
  const card = await app.store.createTask(app.project.id, { title: "As it was" });
  await liveWithClock(page);
  const field = page.locator(`[data-task-order-row="${card.id}"] [data-row-field="title"]`);
  await field.fill("Typed, not saved");
  await signOutElsewhere(page, context);
  await expect(field).toHaveValue("Typed, not saved");
  // The text is given up: the next check brings the sign-in page.
  await field.fill("As it was");
  await page.evaluate(() => document.activeElement.blur());
  await page.clock.fastForward(31_000);
  await expect(page.locator("#login-form")).toBeVisible();
});

test("a page that the server refuses for an ended session starts again at the sign-in page", async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.sameStart = true; });
  auth.sessions.clear();
  // A change elsewhere makes the page ask the server.
  await app.store.createTask(app.project.id, { title: "Added elsewhere" });
  await expect(page.locator("#login-form")).toBeVisible({ timeout: 20_000 });
  // A new start: nothing of the last session is in the page's memory.
  expect(await page.evaluate(() => window.sameStart)).toBeUndefined();
});

test("the login page deletes the copies of a session that ended", async ({ page, context }) => {
  await open(page);
  await context.clearCookies();
  await page.reload();
  await expect(page.locator("#login-form")).toBeVisible();
  // /api/session answers 200 here, and nothing else is asked: no 401 deletes them.
  await expect.poll(() => kept(page)).toEqual([]);
});

test.describe("desktop app", () => {
  test.use({ userAgent: "Mozilla/5.0 Chrome/140.0 Electron/38.0 PencilsItemWindows/1" });
  test("the shell keeps its own reconnect window: no worker", async ({ page }) => {
    await page.goto(server.base);
    await page.locator("[name=username]").fill(login.username);
    await page.locator("[name=password]").fill(login.password);
    await page.locator("#login-form [type=submit]").click();
    await expect(page.locator(".home-panel").first()).toBeVisible();
    // Nothing may happen, so there is nothing to wait for.
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((list) => list.length))).toBe(0);
  });
});
