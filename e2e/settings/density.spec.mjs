// Owner request, 31 October 2026: the app is as compact as Obsidian. On desktop and iPad a
// setting is one row (name and help on the left, control on the right, a divider between rows), and
// phones put a text field below its name (F0.24-14). Menus of rows use 4px padding with their rows edge to edge; popovers that
// hold text or fields keep 8px.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSettingsPage } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Density", key: "DN" });
  await store.createTask(project.id, { title: "A card" });
  return { project };
});
const open = async (page, view = "list") => {
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  await page.locator(".task-row").first().waitFor();
};
// A setting's row, by the form name of its control.
const geometry = (page, name) => page.locator(`#settings-panel [name="${name}"]`).evaluate((control) => {
  const row = control.closest(".setting-row"), box = (el) => el.getBoundingClientRect().toJSON();
  return { row: box(row), name: box(row.querySelector("label")), control: box(control), divider: getComputedStyle(row).borderBottomWidth };
});

onDevices(["desktop", "ipad"], () => test("a setting is one row: name left, control right, divided", async ({ page }) => {
  await open(page);
  await openSettingsPage(page, "general");
  for (const name of ["title", "key", "body"]) {
    const g = await geometry(page, name);
    expect(g.control.x, `${name}: the control sits on the right`).toBeGreaterThan(g.row.x + g.row.width / 2);
    expect(Math.abs(g.control.x + g.control.width - g.row.x - g.row.width), `${name}: up to the end of the row`).toBeLessThan(1);
    expect(g.divider, `${name}: rows are divided`).toBe("1px");
    if (name !== "body") expect(g.row.height, `${name}: one row`).toBeLessThanOrEqual(g.control.height + 20);
  }
  // The key's help is in its row, below the name.
  await expect(page.locator("#setting-project-key-hint")).toContainText("Card IDs start with it");
  await expect(page.locator('#settings-panel [name="key"]')).toHaveAttribute("aria-describedby", "setting-project-key-hint");
}));

onDevices(["phone"], () => test("phones put a text field below its name", async ({ page }) => {
  await open(page);
  await openSettingsPage(page, "general");
  const g = await geometry(page, "title");
  expect(g.name.width, "the name shows").toBeGreaterThan(0);
  expect(g.name.y + g.name.height, "the name sits above its control").toBeLessThanOrEqual(g.control.y);
  expect(Math.abs(g.control.x - g.row.x), "the control starts at the row's edge").toBeLessThan(2);
  expect(g.control.width, "and is as wide as the row").toBeGreaterThan(g.row.width * 0.95);
}));

test("menus of rows use 4px padding with rows edge to edge; popovers with fields keep 8px", async ({ page }) => {
  await open(page);
  await page.locator(".topbar [data-new-menu]:not(.phone-new-task) > summary").click();
  const panel = page.locator(".topbar [data-new-menu]:not(.phone-new-task) .board-menu-panel");
  await panel.waitFor();
  expect(await panel.evaluate((el) => {
    const style = getComputedStyle(el), panel = el.getBoundingClientRect(), row = el.querySelector(":scope > button").getBoundingClientRect();
    return { padding: style.padding, gap: style.rowGap, inset: row.left - panel.left - el.clientLeft };
  })).toEqual({ padding: "4px", gap: "0px", inset: 4 });
  await page.keyboard.press("Escape");
  await page.locator("[data-sort-menu]").click();
  await expect(page.locator("#shared-select-menu")).toHaveCSS("padding", "4px");
  await page.keyboard.press("Escape");
  await page.goto(`${app.base}/#project/${app.project.id}/table`);
  await page.locator('[data-board-menu="table-columns"] > summary').click();
  await expect(page.locator('[data-board-menu="table-columns"] .board-menu-panel'), "the Columns panel holds text and keeps its inset").toHaveCSS("padding", "8px");
});
