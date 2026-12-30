// F0.24-29: on phones New is a button with its name at the bottom right, above the bottom bar and
// above what a view docks there, so a thumb reaches it and the header's row has room for the search.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { openList, reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HB" });
  for (let i = 1; i <= 24; i++) await store.createTask(project.id, { title: `Call the supplier ${i}`, status: "todo" });
  const doc = await store.createDocument(project.id, { title: "Programme", body: "Two days on three stages." });
  for (let i = 1; i <= 16; i++) await store.createDocument(project.id, { title: `Notes ${i}`, body: "" });
  const sheet = await store.createDocument(project.id, { title: "Budget", document_type: "table" });
  return { project, doc, sheet };
});
const pill = (page) => page.locator(".topbar .phone-new-task > summary");
const open = async (page, view) => {
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  await expect(page.locator(".main.project-main")).toBeVisible();
};
const planner = async (page) => {
  await open(page, "calendar");
  await (await reveal(page.locator("#calendar-mode"))).selectOption("board");
  await page.locator(".mobile-view-options[open]").getByRole("button", { name: "Close view options", exact: true }).click();
  await expect(page.locator(".week-board-backlog")).toBeVisible();
};
const box = (locator) => locator.evaluate((el) => el.getBoundingClientRect().toJSON());

onDevices(["phone", "small"], () => {
  test("New floats at the bottom right, above the bottom bar and what a view docks there @gate", async ({ page }) => {
    for (const view of ["list", "table", "kanban", "timeline", "overview", `documents/${app.doc.id}`, "board"]) {
      await open(page, view);
      await expect(pill(page), view).toBeVisible();
      if (view === "board") await expect(page.locator(".phone-board-dock")).toBeVisible();
      const [b, bar, width] = [await box(pill(page)), await box(page.locator(".topbar .tabs")), await page.evaluate(() => innerWidth)];
      expect(b.height, `${view}: high enough for a thumb`).toBe(44);
      expect(width - b.right, `${view}: at the right edge`).toBe(12);
      const dock = page.locator(".phone-board-dock"), floor = view === "board" ? (await box(dock)).top : bar.top;
      expect(floor - b.bottom, `${view}: 8px above what is below it`).toBeCloseTo(8, 0);
      expect(await pill(page).evaluate((el) => [getComputedStyle(el).backgroundColor, el.scrollWidth - el.clientWidth]), `${view}: filled, its name whole`).toEqual([await page.evaluate(() => { const i = document.body.appendChild(document.createElement("i")); i.style.color = "var(--button-primary)"; const c = getComputedStyle(i).color; i.remove(); return c; }), 0]);
    }
    await expect(pill(page)).toHaveText("New");
    await expect(pill(page), "in the size of the page's text").toHaveCSS("font-size", await page.evaluate(() => { const i = document.body.appendChild(document.createElement("i")); i.style.fontSize = "var(--type-body)"; const size = getComputedStyle(i).fontSize; i.remove(); return size; }));
  });

  test("in the Planner it stays above the Unscheduled dock, open, dragged higher or closed", async ({ page }) => {
    await planner(page);
    const dock = page.locator(".week-board-backlog");
    const gap = async () => Math.round((await box(dock)).top - (await box(pill(page))).bottom);
    await expect.poll(gap, "above the open dock").toBe(8);
    await page.locator(".week-board-backlog-resize").focus();
    const before = (await box(dock)).height;
    await page.keyboard.press("ArrowUp");
    await expect.poll(async () => (await box(dock)).height).toBeGreaterThan(before);
    await expect.poll(gap, "above the higher dock").toBe(8);
    await page.getByRole("button", { name: "Hide Unscheduled", exact: true }).click();
    await expect.poll(async () => Math.round((await box(page.locator(".topbar .tabs"))).top - (await box(pill(page))).bottom), "closed, above the bar").toBe(8);
  });

  test("its menu opens above it and makes a card", async ({ page }) => {
    await open(page, "list");
    await pill(page).tap();
    const menu = page.locator(".phone-new-task .new-menu-panel");
    await expect(menu).toBeVisible();
    const [m, b] = [await box(menu), await box(pill(page))];
    expect(m.bottom).toBeLessThanOrEqual(b.top);
    expect(m.top).toBeGreaterThanOrEqual(0);
    expect(m.right).toBeLessThanOrEqual(await page.evaluate(() => innerWidth) - 8);
    await menu.getByRole("button", { name: "Card", exact: true }).tap();
    await expect(page.locator(".task-dialog")).toBeVisible();
  });

  test("the last card scrolls clear of it, and the search has the room up to the edge", async ({ page }) => {
    await open(page, "list");
    const last = page.locator(".task-row").last();
    await last.scrollIntoViewIfNeeded();
    await page.locator("#view-content").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect.poll(async () => (await box(pill(page))).top - (await box(last)).bottom).toBeGreaterThanOrEqual(0);
    const width = await page.evaluate(() => innerWidth);
    expect(width - (await box(page.locator("#view-toolbar"))).right, "the row ends at the edge").toBeLessThanOrEqual(8);
  });

  test("the last row of a spreadsheet scrolls clear of it", async ({ page }) => {
    await open(page, `documents/${app.sheet.id}`);
    const scroll = page.locator(".document-sheet-scroll");
    await expect(page.locator(".sheet-footer")).toBeVisible();
    await expect.poll(async () => {
      await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      return (await box(pill(page))).top - (await box(page.locator(".document-sheet-grid tbody tr:not(.sheet-spacer)").last())).bottom;
    }).toBeGreaterThanOrEqual(0);
  });

  test("it steps aside for the lists of documents and boards, and for a drag", async ({ page }) => {
    await open(page, `documents/${app.doc.id}`);
    await openList(page);
    await expect(page.locator("#list-panel")).toBeVisible();
    await expect(pill(page)).toBeHidden();
    // The copy that follows the pointer is in the view's page (Kanban, List), beside the app, or in the Calendar's own holder.
    await open(page, "kanban");
    await expect(pill(page)).toBeVisible();
    for (const [holder, name] of [[".kanban", "drag-ghost"], ["body", "drag-ghost"], ["body", "calendar-drag-preview"]]) {
      await page.evaluate(([holder, name]) => document.querySelector(holder).append(Object.assign(document.createElement("div"), { className: name, id: "ghost" })), [holder, name]);
      await expect(pill(page), `${name} in ${holder}`).toBeHidden();
      await page.evaluate(() => document.querySelector("#ghost").remove());
      await expect(pill(page)).toBeVisible();
    }
  });

  test("a message with Undo shows above it", async ({ page }) => {
    for (const view of ["list", "board"]) {
      await open(page, view);
      await expect(pill(page)).toBeVisible();
      if (view === "board") await expect(page.locator(".phone-board-dock")).toBeVisible();
      await page.evaluate(() => document.querySelector("#toasts").append(Object.assign(document.createElement("div"), { className: "toast", textContent: "Card deleted from the project" })));
      expect((await box(page.locator("#toasts .toast").last())).bottom, view).toBeLessThanOrEqual((await box(pill(page))).top);
    }
  });

  test("it steps aside while you type and in Settings", async ({ page }) => {
    await open(page, "list");
    await page.locator("#view-toolbar .search input").tap();
    await expect(pill(page)).toBeHidden();
    await page.locator("#view-toolbar .search input").blur();
    await expect(pill(page)).toBeVisible();
    await open(page, "settings");
    await expect(page.locator(".topbar .settings-back")).toBeVisible();
    await expect(pill(page)).toBeHidden();
  });
});

onDevices(["ipad"], () => test("iPad keeps New in the top bar", async ({ page }) => {
  await open(page, "list");
  await expect(pill(page)).toBeHidden();
  expect((await box(page.locator(".topbar .new-menu:not(.phone-new-task) > summary"))).top).toBeLessThan(56);
}));
