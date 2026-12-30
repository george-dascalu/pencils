// Background refreshes (29 October 2026). Changes from other browsers or Obsidian reach an open
// page within a second or two. Saves from this browser, and changes in other projects, no longer
// rebuild the page. When a rebuild does happen, keyboard focus stays on the same control (a board
// object, the board, a task opener) and an open New menu stays open.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Focus", key: "FO" });
  const other = await store.createProject({ title: "Elsewhere", key: "EL" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "n-sticky", type: "sticky", x: 120, y: 120, w: 180, h: 140, text: "Keep me focused" }] });
  return { project, other };
});

async function open(page, view = "board", stream = true) {
  // The page's event stream for this project sends the current version when it connects.
  const connected = stream && page.waitForResponse((r) => r.url().endsWith(`/api/events?project=${app.project.id}`));
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  await page.locator(view === "board" ? '#canvas [data-node="n-sticky"]' : ".topbar .new-menu > summary:visible").first().waitFor();
  await connected;
}
// Heartbeats on a board never overlap, and each one brings the page up to date before it ends. One sent
// before the change can answer first, so the refresh for the change is over once a third has answered.
async function boardSettled(page) {
  for (let i = 0; i < 3; i++) await page.waitForResponse((r) => r.url().endsWith("/presence") && r.request().method() === "POST");
}
const markPage = (page) => page.evaluate(() => { document.querySelector(".shell").dataset.before = "yes"; });
const rebuilt = (page) => page.evaluate(() => !document.querySelector(".shell")?.dataset.before);

// A change from elsewhere in this project refreshes and rebuilds the page.
async function refreshFromElsewhere(page) {
  await markPage(page);
  await app.store.createTask(app.project.id, { title: `Elsewhere ${Date.now()}`, status: "todo" });
  await expect.poll(() => rebuilt(page), { timeout: 8000 }).toBe(true);
}

test("a change from elsewhere in this project appears without reloading", async ({ page }) => {
  await open(page, "list");
  const task = await app.store.createTask(app.project.id, { title: "Arrived from elsewhere", status: "todo" });
  await expect(page.locator(`#view-content [data-action="task-open"][data-id="${task.id}"]`).first()).toBeAttached({ timeout: 8000 });
});

test("moving a sticky saves without rebuilding the page", async ({ page }) => {
  await open(page);
  await markPage(page);
  const sticky = page.locator('#canvas [data-node="n-sticky"]');
  const box = await sticky.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 90, { steps: 8 });
  await page.mouse.up();
  const x = async () => (await app.store.snapshot(app.project.id)).boards[0].nodes.find((n) => n.id === "n-sticky").x;
  await expect.poll(x).not.toBe(120);
  // The refresh that follows this browser's own save finds nothing new.
  await boardSettled(page);
  expect(await rebuilt(page), "the page was not rebuilt").toBe(false);
  // Selecting on the board focuses the board, so keyboard shortcuts act on the selection.
  await expect(page.locator("#canvas")).toBeFocused();
  // Put the sticky back for the other tests.
  const board = (await app.store.snapshot(app.project.id)).boards[0];
  await app.store.updateBoard(app.project.id, board.id, { revision: board.revision, nodes: board.nodes.map((n) => (n.id === "n-sticky" ? { ...n, x: 120, y: 120 } : n)) });
});

test("the 30-second check after this browser's own save does not rebuild the page either", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await markPage(page);
  const sticky = page.locator('#canvas [data-node="n-sticky"]');
  const box = await sticky.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 70, { steps: 6 });
  await page.mouse.up();
  const x = async () => (await app.store.snapshot(app.project.id)).boards[0].nodes.find((n) => n.id === "n-sticky").x;
  await expect.poll(x).not.toBe(120);
  await page.clock.runFor(2500);
  // The 30-second check fetches the project; its answer must not rebuild the page.
  const checked = page.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname === `/api/projects/${app.project.id}`);
  await page.clock.runFor(31000);
  await checked;
  expect(await rebuilt(page), "the page was not rebuilt").toBe(false);
  const board = (await app.store.snapshot(app.project.id)).boards[0];
  await app.store.updateBoard(app.project.id, board.id, { revision: board.revision, nodes: board.nodes.map((n) => (n.id === "n-sticky" ? { ...n, x: 120, y: 120 } : n)) });
});

// F0.23-100: the check tested a shorter list after it loaded the project, without the focused field.
test("the 30-second check leaves the page alone when a person starts to type while it loads the project", async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "Typed in", status: "todo" });
  // Only the check brings the change from elsewhere: the event stream stays closed.
  await page.route("**/api/events**", (route) => route.abort());
  await page.clock.install();
  await open(page, "list", false);
  const title = page.locator(`.task-row [data-row-field="title"][data-id="${card.id}"]`);
  await title.waitFor();
  await markPage(page);
  await app.store.createTask(app.project.id, { title: `Elsewhere ${Date.now()}`, status: "todo" });
  // Hold the project's answer, and type while the check waits for it.
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const project = (url) => url.pathname === `/api/projects/${app.project.id}`;
  await page.route(project, async (route) => { await held; await route.continue(); });
  const asked = page.waitForRequest((request) => request.method() === "GET" && project(new URL(request.url())));
  await page.clock.runFor(31000);
  await asked;
  await title.focus();
  await page.keyboard.type(" and more");
  const answered = page.waitForResponse((response) => project(new URL(response.url())));
  release();
  await (await answered).finished();
  // Nothing should change, so there is no state to wait for.
  await page.waitForTimeout(300);
  expect(await rebuilt(page), "the page was not rebuilt").toBe(false);
  await expect(title).toBeFocused();
  await expect(title).toHaveValue(/ and more/);
});

// F0.24-10: every 30 seconds each open page loaded its whole project, also when nothing had changed.
test("the 30-second check loads the whole project only after a change, and after 5 minutes", async ({ page }) => {
  await page.clock.install();
  const asked = { project: 0, delta: 0 };
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === `/api/projects/${app.project.id}`) asked.project++;
    if (pathname === `/api/projects/${app.project.id}/delta`) asked.delta++;
  });
  await open(page, "list");
  const listed = (title) => page.locator("#view-content .task-row").filter({ hasText: title });
  // One check, over when its last answer is here.
  async function check(last) {
    asked.project = asked.delta = 0;
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/projects/${app.project.id}${last}`);
    await page.clock.runFor(30000);
    await (await answered).finished();
    return { ...asked };
  }
  await check("");
  expect(await check("/delta"), "nothing changed").toEqual({ project: 0, delta: 1 });
  // The event stream puts this card on the page. The check loads the project all the same: the
  // offline copy is the last whole answer.
  await app.store.createTask(app.project.id, { title: "Came by the event stream", status: "todo" });
  await page.clock.runFor(200);
  await expect(listed("Came by the event stream")).toHaveCount(1);
  await markPage(page);
  expect((await check("")).project, "after a change").toBe(1);
  expect(await rebuilt(page), "the page showed the change already").toBe(false);
  for (let i = 1; i < 10; i++) expect(await check("/delta"), `check ${i} without a change`).toEqual({ project: 0, delta: 1 });
  expect(await check(""), "after 5 minutes").toEqual({ project: 1, delta: 0 });
  // Checks that a focused field holds back do not put that load off.
  await page.locator('#view-content .task-row [data-row-field="title"]').first().focus();
  await page.clock.runFor(270000);
  await page.evaluate(() => document.activeElement.blur());
  expect(await check(""), "5 minutes with a caret in a field").toEqual({ project: 1, delta: 0 });
});

// The offline copy is the last whole answer, and holds in full only the board that was open then.
test("the 30-second check loads the project again after another board opened", async ({ page }) => {
  const second = await app.store.createBoard(app.project.id, { title: "Second board" });
  const first = (await app.store.snapshot(app.project.id)).boards.find((b) => b.id !== second.id);
  await page.clock.install();
  await page.goto(`${app.base}/#project/${app.project.id}/board/${first.id}`);
  await expect(page.locator('#canvas [data-node="n-sticky"]')).toHaveCount(1);
  const show = (id) => page.evaluate((hash) => { location.hash = hash; }, `project/${app.project.id}/board/${id}`);
  const whole = (id) => page.waitForResponse((r) => { const url = new URL(r.url()); return url.pathname === `/api/projects/${app.project.id}` && url.searchParams.get("board") === id; });
  await show(second.id);
  await expect(page.locator('#canvas [data-node="n-sticky"]')).toHaveCount(0);
  const checked = whole(second.id);
  await page.clock.runFor(30000);
  await (await checked).finished();
  // This page has the first board already, so nothing but the check asks for it.
  await show(first.id);
  await expect(page.locator('#canvas [data-node="n-sticky"]')).toHaveCount(1);
  const again = whole(first.id);
  await page.clock.runFor(30000);
  await again;
  await app.store.removeRecord(app.project.id, "boards", second.id, second.revision);
});

test("the 30-second check shows a change that the event stream did not bring", async ({ page }) => {
  await page.route("**/api/events**", (route) => route.abort());
  await page.clock.install();
  await open(page, "list", false);
  const project = (r) => new URL(r.url()).pathname === `/api/projects/${app.project.id}`;
  const first = page.waitForResponse(project);
  await page.clock.runFor(30000);
  await (await first).finished();
  await app.store.createTask(app.project.id, { title: "Came by the check", status: "todo" });
  await page.clock.runFor(30000);
  await expect(page.locator("#view-content .task-row").filter({ hasText: "Came by the check" })).toHaveCount(1);
});

// F0.24-10: the check kept the new lists before it loaded the project. A person who began to type
// meanwhile stopped the redraw, and the next check found the lists the same as before.
test("a project renamed elsewhere shows after a person stops typing", async ({ page }) => {
  const card = await app.store.createTask(app.project.id, { title: "Holds the caret", status: "todo" });
  const other = await app.store.createProject({ title: "Old name", key: "ON" });
  await page.route("**/api/events**", (route) => route.abort());
  await page.clock.install();
  await open(page, "list", false);
  const title = page.locator(`.task-row [data-row-field="title"][data-id="${card.id}"]`);
  await title.waitFor();
  await expect(page.locator(".sidebar")).toContainText("Old name");
  await app.store.updateProject(other.id, { title: "New name", revision: other.revision });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const project = (url) => url.pathname === `/api/projects/${app.project.id}`;
  await page.route(project, async (route) => { await held; await route.continue(); });
  const asked = page.waitForRequest((request) => project(new URL(request.url())));
  await page.clock.runFor(31000);
  await asked;
  await title.focus();
  const answered = page.waitForResponse((response) => project(new URL(response.url())));
  release();
  await (await answered).finished();
  await page.waitForTimeout(300); // nothing is drawn, so there is no state to wait for
  await title.blur();
  await page.clock.runFor(30000);
  await expect(page.locator(".sidebar")).toContainText("New name");
});

test("a change in another project does not rebuild this project's page", async ({ page }) => {
  await open(page, "list");
  await markPage(page);
  await app.store.createTask(app.other.id, { title: `Other project ${Date.now()}`, status: "todo" });
  // Nothing should change, so there is no state to wait for: allow a refresh its 100ms delay and request.
  await page.waitForTimeout(500);
  expect(await rebuilt(page)).toBe(false);
});

test("the selected board object keeps focus when the board refreshes", async ({ page }) => {
  await open(page);
  await page.locator('#canvas [data-node="n-sticky"]').click();
  await page.locator('#canvas [data-node="n-sticky"]').focus();
  await refreshFromElsewhere(page);
  await expect(page.locator('#canvas [data-node="n-sticky"]'), "focus is back on the sticky after the rebuild").toBeFocused();
});

test("the board keeps focus when it refreshes with nothing selected", async ({ page }) => {
  await open(page);
  await page.locator("#canvas").focus();
  await refreshFromElsewhere(page);
  await expect(page.locator("#canvas")).toBeFocused();
});

test("a focused task opener keeps focus when the list refreshes", async ({ page }) => {
  const task = await app.store.createTask(app.project.id, { title: "Keep my row focused", status: "todo" });
  await open(page, "list");
  await page.locator(`#view-content [data-action="task-open"][data-id="${task.id}"]:visible`).first().focus();
  await refreshFromElsewhere(page);
  expect(await page.evaluate(() => [document.activeElement?.dataset.action, document.activeElement?.dataset.id])).toEqual(["task-open", task.id]);
});

test("closing the card editor before its save finishes keeps focus on the task", async ({ page }) => {
  const task = await app.store.createTask(app.project.id, { title: "Slow save", status: "todo" });
  await open(page, "list");
  // Hold the save response so the row is redrawn after the editor has closed.
  await page.route("**/api/projects/**", async (route) => {
    if (route.request().method() !== "GET") await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.locator(`#view-content [data-action="task-open"][data-id="${task.id}"]:visible`).first().click();
  // Close once autosave has sent the change, while its response is held.
  const sent = page.waitForRequest((r) => r.method() === "PATCH" && new URL(r.url()).pathname.endsWith(`/tasks/${task.id}`) && r.postData()?.includes("Slow save, renamed"));
  await page.locator("#task-form [name=title]").fill("Slow save, renamed");
  await sent;
  await page.keyboard.press("Escape");
  await page.waitForFunction((id) => document.activeElement?.dataset.id === id, task.id);
  await page.evaluate(() => { document.querySelector("#view-content").dataset.before = "yes"; });
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === task.id).title).toBe("Slow save, renamed");
  await page.waitForFunction(() => !document.querySelector("#view-content")?.dataset.before, null, { timeout: 4000 }).catch(() => {});
  expect(await page.evaluate(() => [document.activeElement?.dataset.action, document.activeElement?.dataset.id])).toEqual(["task-open", task.id]);
});

for (const view of ["list", "board"])
  onDevices(["desktop"], () => {
    test(`an open New menu stays open when the ${view} refreshes`, async ({ page }) => {
      await open(page, view);
      await page.locator(".topbar .new-menu > summary:visible").first().click();
      const item = page.locator('.topbar .new-menu-panel:visible [data-action="task-new"]');
      await item.waitFor();
      await app.store.createTask(app.project.id, { title: `Elsewhere ${Date.now()}`, status: "todo" });
      // The refresh either waits until the menu closes or rebuilds with the menu still open.
      if (view === "board") await boardSettled(page);
      else await page.waitForTimeout(500); // a refresh that waits leaves no state to wait for
      await expect(item, "the New menu is still open").toBeVisible();
    });
  });
