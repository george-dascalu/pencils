// Owner request, 31 December 2026 (review on a real iPhone and iPads): Table shows its next column on
// a phone and names a parent below the title; Tree never cuts a card ID and keeps its button in the
// bar; Kanban cards leave out the status that their column names.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HARBOR" });
  // Numbers with three digits.
  for (let i = 0; i < 99; i++) {
    const filler = await store.createTask(project.id, { title: `Old card ${i}` });
    await store.updateTask(project.id, filler.id, { revision: filler.revision, archived: true });
  }
  let parent = null;
  const chain = [];
  for (let depth = 0; depth < 4; depth++) chain.push(parent = await store.createTask(project.id, { title: `Confirm the headline acts ${depth}`, status: "in-progress", assignee: "Mara", priority: "high", due: "2028-05-28", ...(parent ? { parent: parent.id } : {}) }));
  const flat = await store.createProject({ title: "Flat", key: "FLATKY" });
  for (const title of ["One", "Two"]) await store.createTask(flat.id, { title, status: "todo" });
  const short = await store.createProject({ title: "Short", key: "AB" });
  const top = await store.createTask(short.id, { title: "Parent", status: "todo" });
  await store.createTask(short.id, { title: "Child", status: "todo", parent: top.id });
  return { project, chain, flat, short };
});
const open = (page, view, project = app.project) => page.goto(`${app.base}/#project/${project.id}/${view}`);
const rect = (locator) => locator.evaluate((el) => el.getBoundingClientRect().toJSON());

onDevices(["phone"], () => test("a phone Table has no handle column, and its next column is in view @gate", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await open(page, "table");
  await page.locator(".spreadsheet tbody tr").first().waitFor();
  await expect(page.locator(".spreadsheet .task-reorder-handle")).toHaveCount(0);
  const facts = await page.locator(".table-scroll").evaluate((el) => {
    const heads = [...el.querySelectorAll("thead th")].map((th) => th.getBoundingClientRect());
    return { view: el.clientWidth, left: el.getBoundingClientRect().left, title: heads[0], next: heads[1], cols: el.querySelectorAll("col").length, heads: heads.length };
  });
  expect(facts.cols, "a col for each heading").toBe(facts.heads);
  expect(facts.title.left - facts.left, "the title is first").toBeLessThanOrEqual(1);
  expect(facts.title.width / facts.view).toBeGreaterThan(0.55);
  expect(facts.title.width / facts.view).toBeLessThan(0.65);
  expect(facts.next.left + 60, "the next column is in view").toBeLessThan(facts.left + facts.view);
}));

onDevices(["desktop", "ipad", "phone"], () => test("a Table names the parent below the title @gate", async ({ page }) => {
  await open(page, "table");
  const row = page.locator(`tr[data-card="${app.chain[1].id}"]`), parent = row.locator(".table-parent-context");
  expect(await parent.evaluate((el) => getComputedStyle(el).paddingBottom), "space above the line of the row").toBe("6px");
  await expect(parent).toContainText(app.chain[0].key);
  const [name, title, cell] = [await rect(parent), await rect(row.locator('[data-column-key="title"] input')), await rect(row.locator('[data-column-key="title"]'))];
  expect(name.top, "below the title").toBeGreaterThanOrEqual(title.bottom - 1);
  expect(name.bottom, "inside its row").toBeLessThanOrEqual(cell.bottom);
  expect(await parent.evaluate((el) => getComputedStyle(el).fontSize)).not.toBe(await row.locator("input").first().evaluate((el) => getComputedStyle(el).fontSize));
}));

// What a person sees of each ID: nothing, or all of it.
const ids = (page) => page.locator(".tree-row .phone-task-meta > span:not([class])").evaluateAll((els) => els.map((el) => ({
  text: el.textContent, hidden: getComputedStyle(el).opacity === "0" || el.clientWidth === 0, cut: el.scrollWidth > el.clientWidth,
})));
onDevices(["phone", "small"], () => test("a phone Tree shows a whole card ID or none", async ({ page, device }) => {
  await page.setViewportSize({ width: device === "phone" ? 393 : 320, height: 700 });
  await open(page, "tree");
  await expect(page.locator(".tree-row")).toHaveCount(4);
  await expect.poll(async () => (await ids(page)).filter((id) => !id.hidden && (id.cut || !/^HARBOR-\d{3}$/.test(id.text)))).toEqual([]);
  // With no toggle column there is space, as in List.
  await open(page, "tree", app.flat);
  await expect(page.locator(".tree-row")).toHaveCount(2);
  if (device === "phone") await expect.poll(() => ids(page)).toMatchObject([{ text: "FLATKY-1", hidden: false, cut: false }, { text: "FLATKY-2", hidden: false, cut: false }]);
  // A redraw keeps a hidden ID hidden.
  await open(page, "tree");
  await expect.poll(async () => (await ids(page))[3]?.hidden).toBe(true);
  expect(await page.locator(".tree-row").nth(3).ariaSnapshot(), "a screen reader still reads it").toMatch(/HARBOR-\d{3}/);
  await page.locator(`.tree-toggle[data-id="${app.chain[2].id}"]`).click();
  await expect(page.locator(".tree-row")).toHaveCount(3);
  expect((await ids(page)).filter((id) => !id.hidden && id.cut)).toEqual([]);
}));

const cycle = (page) => page.locator('[data-action="tree-cycle"]');
onDevices(["desktop", "ipad", "ipad-portrait", "phone"], () => test("the Tree branch button is a control of the bar, with no row above the tree @gate", async ({ page, device }) => {
  await open(page, "tree", app.short);
  await expect(page.locator(".tree-row")).toHaveCount(2);
  await expect(page.locator("#view-content > .section-title")).toHaveCount(0);
  if (device === "phone") await page.locator(".mobile-view-options > summary").click();
  const host = device === "phone" ? ".mobile-view-options-panel" : device === "desktop" ? "#view-toolbar .view-controls" : ".topbar-view-tools";
  await expect(page.locator(`${host} [data-action="tree-cycle"]`)).toBeVisible();
  if (device.startsWith("ipad")) await expect(page.locator("#view-toolbar")).toHaveAttribute("data-empty", "");
  for (const name of ["all collapsed", "normal"]) {
    await cycle(page).click();
    await expect(cycle(page)).toHaveAttribute("aria-label", `Subtasks: ${name}`);
    await expect(cycle(page)).toBeFocused();
  }
}));

onDevices(["desktop", "ipad", "phone"], () => test("Kanban cards leave out the status, and the card menu changes it by keyboard @gate", async ({ page }) => {
  await open(page, "kanban");
  const card = page.locator(`.kanban-card[data-drag-task="${app.chain[0].id}"]`);
  await expect(card.locator(".kanban-fields")).toBeVisible();
  await expect(page.locator(".kanban-card .row-status")).toHaveCount(0);
  await card.locator(".task-title").focus();
  await page.keyboard.press("Shift+F10");
  const status = page.locator('[data-card-field="status"]');
  await status.focus();
  await page.keyboard.press("Enter");
  const review = page.locator('[data-card-set="status"][data-value="review"], [data-card-set="review"]').first();
  await expect(review).toBeVisible();
  await review.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(`[data-drop-status="review"] [data-drag-task="${app.chain[0].id}"]`)).toHaveCount(1);
}));
