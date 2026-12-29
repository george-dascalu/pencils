// Pencils opens without a connection (owner request): the worker keeps the app's files and the last
// answers a start needs, the page says it shows a copy and from when, and the copies go when the
// person signs out or the server refuses them. A copy never replaces something newer.
import os from "node:os";
import { test, expect, onDevices } from "../fixtures.mjs";
import { startCustomApp, useCustomApp } from "../helpers/custom-server.mjs";
import { startGateway } from "../helpers/gateway.mjs";
import { Auth } from "../../server/auth.js";

test.use({ serviceWorkers: "allow" });
const gate = { tag: "@gate" };
const login = { username: "ada", password: "temporary-test-password" };
const app = useCustomApp({
  seed: async (store) => {
    const project = await store.createProject({ title: "Away" });
    return { project, card: await store.createTask(project.id, { title: "Pack the bag" }) };
  },
  server: async (store) => {
    const auth = new Auth(store, "required");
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

// Signs in, opens `address` and waits until the worker controls the page and holds what it needs.
async function open(page, address = `#project/${app.project.id}/list`) {
  await page.goto(`${server.base}/${address}`);
  await page.locator("[name=username]").fill(login.username);
  await page.locator("[name=password]").fill(login.password);
  await page.locator("#login-form [type=submit]").click();
  await expect(page.locator(".main")).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => kept(page)).toEqual(expect.arrayContaining(["/api/session", "/api/projects", "/api/organisations", ...(address === "#home" ? ["/api/home"] : [`/api/projects/${app.project.id}`])]));
  await expect.poll(async () => (await kept(page, FILES)).filter((name) => /^\/$|^\/assets\/(app|styles)-/.test(name)).length).toBe(3);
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
  await expect(page.locator(".toast.error")).toContainText("offline copy");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator('.home-panel[data-type="note"]')).toContainText("From the other device");
  await expect(page.locator(".home-panel")).toHaveCount(1);
});

test.describe("signed out", () => {
  // With no copy left, a start without the server fails, and Firefox and WebKit report each request.
  test.use({ allowErrors: [/^console: \[JavaScript Error: "Failed to load .*ServiceWorker|^TypeError: Load failed$|^\/127\.0\.0\.1:\d+\/api\/\S*\.$/] });
  test("signing out deletes the copies", gate, async ({ page }) => {
    await open(page);
    await page.goto(`${server.base}/#project/${app.project.id}/settings/personal`);
    await page.locator('[data-feature="logout"]').click();
    await expect(page.locator("#login-form")).toBeVisible();
    await expect.poll(async () => (await kept(page)).filter((name) => name !== "/api/session")).toEqual([]);
    await server.stop();
    await page.reload();
    // The login page, or the app's error when its session answer went with the other copies.
    await expect(page.locator("#login-form, .toast.error").first()).toBeVisible();
    await expect(page.locator("#app")).not.toContainText(app.project.title);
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
    await (await caches.open(copies)).put("/api/projects/p-gone?boards=summary", new Response("{}"));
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
