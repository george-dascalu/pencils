// Owner request F0.23-60: in the desktop app, a card's right-click menu, Document tools, a document's
// ⋯ in the list and Board tools open the item in a new window that shows only it, like a full-screen
// version of it: no sidebar, view tabs, Search or New, and the card's window closes with the card.
// Browsers keep their own tabs, so they don't offer it. desktop/main.js gives the window the
// workspace's guards (e2e/desktop/app.spec.mjs).
import { test, expect, useApp } from "../fixtures.mjs";
import { openList } from "../helpers/menu-controls.mjs";
import { chooseCardSection } from "../helpers/card-panes.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Windows", key: "WI" });
  const card = await store.createTask(project.id, { title: "Haircut" });
  const child = await store.createTask(project.id, { title: "Wash", parent: card.id });
  const doc = await store.createDocument(project.id, { title: "Weekly notes", body: "# Notes\n\nAgenda." });
  const other = await store.createDocument(project.id, { title: "Other note", body: "More" });
  const sheet = await store.mutate(() => store.createDocument(project.id, { title: "Budget", document_type: "table" }));
  const board = (await store.snapshot(project.id)).boards[0];
  return { project, card, child, doc, other, sheet, board };
});
// The desktop build's user agent (desktop/main.js); older builds and browsers don't offer new windows.
const electron = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Pencils/0.23.60 Chrome/140.0.0.0 Electron/45.4.1 Safari/537.36 PencilsItemWindows/1";
const menuItem = (page, menu) => page.getByRole("dialog", { name: menu, exact: true }).getByRole("button", { name: "Open in new window", exact: true });
async function rightClickCard(page) {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const box = await page.locator(`[data-action="task-open"][data-id="${app.card.id}"]:visible`).first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
}
// The new window is a page of its own (opened without an opener), so the context reports it.
async function opened(page, press) {
  const [win] = await Promise.all([page.context().waitForEvent("page"), press()]);
  await win.waitForLoadState();
  return win;
}
// The app's navigation stays hidden; the item's own controls stay.
async function navigationHidden(win) {
  await expect(win.locator(".topbar .mobile-menu")).toBeHidden();
  await expect(win.locator("#board-project-tools")).toBeHidden();
  await expect(win.locator(".topbar").getByRole("button", { name: "Search", exact: true })).toBeHidden();
}

test.describe("in the desktop app", () => {
  test.use({ userAgent: electron });

  test("a card's menu opens the card alone in a new window, which closes with it", async ({ page }) => {
    await rightClickCard(page);
    const win = await opened(page, () => menuItem(page, "Card actions").click());
    expect(win.url()).toBe(`${app.base}/?window=card&card=${app.card.id}#project/${app.project.id}/overview`);
    const editor = win.locator("dialog.task-dialog");
    await expect(win.locator("#task-form [name=title]")).toHaveValue("Haircut");
    await expect(win.locator("html")).toHaveAttribute("data-item-window", "card");
    // The card fills the window.
    const size = win.viewportSize(), box = await editor.boundingBox();
    expect([box.x, box.y, Math.round(box.width), Math.round(box.height)]).toEqual([0, 0, size.width, size.height]);
    await expect(win.locator(".task-panel-resizer")).toBeHidden();
    await expect(win).toHaveTitle("WI-1 Haircut · Pencils");
    // Closing the card closes its window.
    await Promise.all([win.waitForEvent("close"), win.locator('#task-form [data-action="dialog-close"]').click()]);
  });

  test("a card's window comes back to its card after a card followed from it closes", async ({ page }) => {
    await rightClickCard(page);
    const win = await opened(page, () => menuItem(page, "Card actions").click());
    const title = win.locator("#task-form [name=title]");
    await expect(title).toHaveValue("Haircut");
    await chooseCardSection(win, "Relationships");
    await win.locator(`[data-relationship-open="${app.child.id}"]`).click();
    await expect(title).toHaveValue("Wash");
    await win.locator('#task-form [data-action="dialog-close"]').click();
    await expect(title).toHaveValue("Haircut");
    expect(win.isClosed()).toBe(false);
    await Promise.all([win.waitForEvent("close"), win.locator('#task-form [data-action="dialog-close"]').click()]);
  });

  test.describe(() => {
    test.use({ allowErrors: [/503|Service Unavailable/i] });
    test("a card's window stays open with its card while a change can't be saved", async ({ page }) => {
      await rightClickCard(page);
      const win = await opened(page, () => menuItem(page, "Card actions").click());
      await win.route("**/api/projects/*/tasks/*", (route) => route.request().method() === "PATCH" ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"Service Unavailable"}' }) : route.continue());
      const title = win.locator("#task-form [name=title]");
      await title.fill("Haircut today");
      await win.locator('#task-form [data-action="dialog-close"]').click();
      await expect(win.locator("dialog.task-dialog")).toHaveCount(0);
      // After waiting for the save, the card comes back rather than the window closing; the change
      // stays queued in this browser (sync.js) for its retry.
      await expect(win.locator(`#task-form[data-id="${app.card.id}"]`)).toBeVisible({ timeout: 9000 });
      expect(win.isClosed()).toBe(false);
      await win.unroute("**/api/projects/*/tasks/*");
      await win.close({ runBeforeUnload: false });
    });
  });

  test("a card's window whose card is gone becomes the whole app", async ({ page }) => {
    await page.goto(`${app.base}/?window=card&card=t-missing#project/${app.project.id}/overview`);
    await expect(page.getByText("This card is no longer available.")).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-item-window", /./);
    await expect(page.locator("#board-project-tools")).toBeVisible();
    expect(page.url()).toBe(`${app.base}/#project/${app.project.id}/overview`);
  });

  test("Document tools and a document's ⋯ open the document alone in a new window", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/documents/${app.doc.id}`);
    await page.locator('#document-form .document-heading [data-document-action="tools"]').click();
    const win = await opened(page, () => menuItem(page, "Document tools").click());
    expect(win.url()).toBe(`${app.base}/?window=document#project/${app.project.id}/documents/${app.doc.id}`);
    await expect(win.locator("#document-form .cm-content")).toContainText("Agenda.");
    await navigationHidden(win);
    // Its own bar and only its own tab stay, without a close button.
    await expect(win.locator("#document-form .document-heading [data-document-action=tools]")).toBeVisible();
    await expect(win.locator(".document-tab:visible")).toHaveCount(1);
    await expect(win.locator(".document-tab:visible")).toHaveText("Weekly notes");
    await expect(win.locator(".document-tab:visible .icon-button")).toHaveCount(0);
    await expect(win).toHaveTitle("Weekly notes · Pencils");
    await win.close();
    await openList(page);
    await page.locator("#list-panel").getByRole("button", { name: "Actions for Other note", exact: true }).click();
    const other = await opened(page, () => menuItem(page, "Document actions").click());
    expect(other.url()).toBe(`${app.base}/?window=document#project/${app.project.id}/documents/${app.other.id}`);
    await expect(other.locator("#document-form .cm-content")).toContainText("More");
    await other.close();
  });

  test("a spreadsheet's Document tools open it alone in a new window", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/documents/${app.sheet.id}`);
    await expect(page.locator(".document-sheet")).toHaveAttribute("data-ready", "true");
    await page.locator('[data-sheet-action="tools"]').click();
    const win = await opened(page, () => menuItem(page, "Document tools").click());
    expect(win.url()).toBe(`${app.base}/?window=document#project/${app.project.id}/documents/${app.sheet.id}`);
    await expect(win.locator(".document-sheet")).toHaveAttribute("data-ready", "true");
    await navigationHidden(win);
    await win.close();
  });

  test("Board tools open the board alone in a new window", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/board/${app.board.id}`);
    await page.locator(".board-toolbar #board-menu-tools").click();
    const win = await opened(page, () => page.locator(".board-toolbar .board-menu-panel").getByRole("button", { name: "Open in new window", exact: true }).click());
    expect(win.url()).toBe(`${app.base}/?window=board#project/${app.project.id}/board/${app.board.id}`);
    await expect(win.locator("#canvas")).toBeVisible();
    await navigationHidden(win);
    await expect(win.locator(".board-toolbar #board-menu-tools")).toBeVisible();
    // F0.23-61: who is here, Board appearance and Board tools stay at the bar's right end.
    const bar = await win.locator(".topbar").boundingBox(), tools = await win.locator(".board-toolbar #board-menu-tools").boundingBox();
    expect(bar.x + bar.width - (tools.x + tools.width), "Board tools end the bar").toBeLessThanOrEqual(24);
    await expect(win).toHaveTitle(`${app.board.title} · Pencils`);
    await win.close();
  });
});

test("browsers don't offer new windows", async ({ page }) => {
  await rightClickCard(page);
  await expect(page.getByRole("dialog", { name: "Card actions", exact: true })).toBeVisible();
  await expect(menuItem(page, "Card actions")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.goto(`${app.base}/#project/${app.project.id}/documents/${app.doc.id}`);
  await page.locator('#document-form .document-heading [data-document-action="tools"]').click();
  await expect(page.getByRole("dialog", { name: "Document tools", exact: true })).toBeVisible();
  await expect(menuItem(page, "Document tools")).toHaveCount(0);
  await page.goto(`${app.base}/#project/${app.project.id}/board/${app.board.id}`);
  await page.locator(".board-toolbar #board-menu-tools").click();
  await expect(page.locator(".board-toolbar .board-menu-panel")).toBeVisible();
  await expect(page.locator(".board-toolbar .board-menu-panel").getByRole("button", { name: "Open in new window", exact: true })).toHaveCount(0);
});
