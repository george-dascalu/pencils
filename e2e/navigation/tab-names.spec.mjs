// UX review, 29 December 2026: on desktop the view tabs, the layouts in the open tab's tray and
// Search were icons with no text, and nothing showed that the open tab holds layouts. A window
// 1200px wide or more names them; narrower windows and the bottom bar of phones and iPad keep icons.
// Beside the open documents' tabs, which share the bar, the names wait for 1700px.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Named tabs", key: "NT" });
  const document = await store.createDocument(project.id, { title: "Stage plan and timings", body: "Text" });
  const board = await store.createBoard(project.id, { title: "Hall layout" });
  return { project, document, board };
});
const open = async (page) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.tabs [data-view="tasks"]').waitFor();
};
const tab = (page, view) => page.locator(`.tabs [data-view="${view}"]`);
const fits = (locator) => locator.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);

test("on a wide desktop window each view tab shows its name, and Search its shortcut", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  for (const [view, name] of [["overview", "Overview"], ["documents", "Documents"], ["planning", "Planning"], ["tasks", "Tasks"], ["board", "Boards"]]) {
    await expect(tab(page, view).locator(".tab-name"), view).toBeVisible();
    await expect(tab(page, view).locator(".tab-name")).toHaveText(name);
    expect(await fits(tab(page, view)), `${name} fits inside its tab`).toBe(true);
  }
  const search = page.locator(".tabs .tab-search");
  await expect(search.locator(".tab-name")).toHaveText("Search");
  await expect(search.locator("kbd")).toHaveText(/^(Ctrl|⌘) ?K$/);
  // The label "Search" replaces the button's text for a screen reader, so the shortcut has its own attribute.
  await expect(search).toHaveAttribute("aria-keyshortcuts", /^(Control|Meta)\+K$/);
  expect(await fits(search)).toBe(true);
  // One line, inside the top bar.
  const [bar, nav] = await Promise.all([page.locator(".topbar").boundingBox(), page.locator(".topbar .tabs").boundingBox()]);
  expect(nav.height).toBeLessThanOrEqual(bar.height);
  expect(nav.x + nav.width).toBeLessThanOrEqual(bar.x + bar.width);
});

test("the open tab shows that it holds layouts, and its tray names them in one row", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  const tasks = tab(page, "tasks");
  await expect(tasks).toHaveAttribute("aria-controls", "layout-tray");
  expect(await tasks.evaluate((el) => getComputedStyle(el, "::after").content), "a chevron after the open tab's name").not.toBe("none");
  expect(await tab(page, "overview").evaluate((el) => getComputedStyle(el, "::after").content), "and none on a tab without layouts").toBe("none");
  // Planning holds layouts too. Its closed tab keeps the chevron's room, hidden: without it the centred tabs move from view to view.
  expect(await tasks.evaluate((el) => getComputedStyle(el, "::after").visibility)).toBe("visible");
  expect(await tab(page, "planning").evaluate((el) => [getComputedStyle(el, "::after").content, getComputedStyle(el, "::after").visibility])).toEqual(['""', "hidden"]);
  const turn = () => tasks.evaluate((el) => getComputedStyle(el, "::after").rotate);
  expect(await turn()).toBe("45deg");
  await tasks.click();
  const tray = page.locator(".layout-tray");
  await expect(tray).toHaveAttribute("data-open", "");
  expect(await turn(), "the chevron turns while the tray is open").toBe("225deg");
  for (const name of ["List", "Tree", "Table", "Kanban"]) await expect(tray.getByRole("button", { name, exact: true }).locator("span")).toBeVisible();
  const tops = await tray.getByRole("button").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size, "one row").toBe(1);
  for (const button of await tray.getByRole("button").all()) expect(await fits(button)).toBe(true);
});

test("beside the open documents' tabs the names wait for a wider window", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/documents/${app.document.id}`);
  await page.locator(".topbar .document-tabs").waitFor();
  await expect(tab(page, "documents").locator(".tab-name")).toBeHidden();
  expect(Math.round((await tab(page, "documents").boundingBox()).width), "an icon tab at the control size").toBe(Math.round((await tab(page, "documents").boundingBox()).height));
  await page.setViewportSize({ width: 1720, height: 900 });
  await expect(tab(page, "documents").locator(".tab-name")).toBeVisible();
  const [tabs, nav] = await Promise.all([page.locator(".topbar .document-tabs").boundingBox(), page.locator(".topbar .tabs").boundingBox()]);
  expect(tabs.x + tabs.width, "the document tabs end before the view tabs").toBeLessThanOrEqual(nav.x);
});

// An open document gives the Documents tab a tray (the document list and the document's views), so
// that tab keeps the chevron's room too.
test("from 1700px the tabs keep their places when a document opens", async ({ page }) => {
  await page.setViewportSize({ width: 1720, height: 900 });
  const places = () => page.locator(".topbar .tabs .tab:visible").evaluateAll((els) => els.map((el) => [el.getAttribute("aria-label"), el.getBoundingClientRect().left, el.getBoundingClientRect().width]));
  await page.goto(`${app.base}/#project/${app.project.id}/overview`);
  await page.locator(".project-overview").waitFor();
  const before = await places();
  await page.goto(`${app.base}/#project/${app.project.id}/documents/${app.document.id}`);
  await page.locator(".topbar .document-tabs").waitFor();
  await expect(tab(page, "documents")).toHaveAttribute("aria-controls", "layout-tray");
  expect(await tab(page, "documents").evaluate((el) => getComputedStyle(el, "::after").visibility), "the open Documents tab shows its chevron").toBe("visible");
  expect(await places()).toEqual(before);
});

test("the names start at 1200px, and the top bar holds them beside a board's tools", async ({ page }) => {
  await page.setViewportSize({ width: 1199, height: 900 });
  await open(page);
  await expect(tab(page, "tasks").locator(".tab-name")).toBeHidden();
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(tab(page, "tasks").locator(".tab-name")).toBeVisible();
  await page.goto(`${app.base}/#project/${app.project.id}/board/${app.board.id}`);
  await page.locator(".topbar > .top-actions .board-toolbar").waitFor();
  const boxes = await page.locator(".topbar > .breadcrumb, .topbar > .board-project-tools, .topbar > .top-actions").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(boxes).toHaveLength(3);
  for (let i = 1; i < boxes.length; i++) expect(boxes[i - 1].right, "the top bar's three parts do not overlap").toBeLessThanOrEqual(boxes[i].left + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

onDevices(["narrow", "ipad", "phone"], () => {
  test("a narrow window and the bottom bar keep icons without names", async ({ page, device }) => {
    await open(page);
    for (const view of ["overview", "documents", "planning", "tasks", "board"]) await expect(tab(page, view).locator(".tab-name")).toBeHidden();
    await expect(page.locator(".tabs .tab-search .tab-name")).toBeHidden();
    await expect(page.locator(".tabs .tab-search kbd")).toBeHidden();
    const box = await tab(page, "overview").boundingBox();
    expect(Math.round(box.height), "the tab keeps the shared control height").toBeLessThanOrEqual(44);
    // A touch screen as wide as a desktop window (an iPad Pro in landscape) keeps the bottom bar of icons.
    if (device !== "ipad") return;
    await page.setViewportSize({ width: 1366, height: 1024 });
    await expect(tab(page, "tasks").locator(".tab-name")).toBeHidden();
  });
});
