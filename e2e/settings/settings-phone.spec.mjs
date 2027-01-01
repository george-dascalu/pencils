// On a phone, Settings opens on the list of its sections (F0.24-18). A section has the whole
// screen, and Back goes to the list, then to the project. A wide window has both side by side.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSettingsPage } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const studio = await store.createOrganisation({ title: "Harbour Studio", people: [{ id: "ada", name: "Ada" }, { id: "ben", name: "Ben" }] });
  return { studio, project: await store.createProject({ title: "Lamp tour", key: "LT", organisation: studio.id, people: ["ada"] }) };
});
const url = (section) => `${app.base}/#project/${app.project.id}/settings/${section}`;
const links = (page) => page.locator(".settings-navigation nav a");
const title = (page) => page.locator("#settings-page-title");
const back = (page, name) => page.getByRole("button", { name, exact: true });

onDevices(["phone"], () => {
  // Owner request (31 December 2026): the menu took half the width from the help of Organisation.
  test("Organisation's menu goes below its help text at full width, and short controls stay at the right", async ({ page }) => {
    await page.goto(url("general"));
    const row = page.locator(".setting-row", { has: page.locator('select[name="organisation"]') });
    const [name, control, whole] = await Promise.all([row.locator(".setting-name"), row.locator(".setting-control"), row].map((l) => l.boundingBox()));
    expect(control.y, "below the text").toBeGreaterThanOrEqual(name.y + name.height);
    expect(Math.abs(control.width - whole.width), "full width").toBeLessThanOrEqual(1);
    expect(Math.abs(name.width - whole.width), "the help has the width").toBeLessThanOrEqual(1);
    const colour = page.locator(".setting-row", { hasText: "Project colour" });
    const [label, swatch] = await Promise.all([colour.locator(".setting-name"), colour.locator(".setting-control")].map((l) => l.boundingBox()));
    expect(swatch.x, "a short control stays at the right").toBeGreaterThan(label.x + label.width - 1);
  });

  test("Settings opens on the list, a section has the screen, and Back goes to the list, then to the project", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await openSettingsPage(page);
    await expect(links(page)).toHaveCount(20);
    await expect(title(page)).toHaveCount(0);
    const boxes = await links(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ left, right, height }) => ({ left, right, height })));
    for (const box of boxes) {
      expect(box.height).toBeGreaterThanOrEqual(48);
      expect(box.right).toBeLessThanOrEqual(390);
    }
    // Each line says what is set now, where that is known.
    const line = (name) => links(page).filter({ hasText: name });
    await expect(line("Appearance")).toContainText("Pencils");
    await expect(line("General")).toContainText("LT");
    await expect(line("Card types")).toContainText(/\d+ types/);
    await expect(line("Details & people")).toContainText("2 people");
    await line("Tags").scrollIntoViewIfNeeded();
    const at = await page.locator("#view-content").evaluate((el) => (el.scrollTop = 260));
    await line("Tags").tap();
    await expect(title(page)).toHaveText("Tags");
    await expect(links(page).first(), "the section has the screen").toBeHidden();
    await back(page, "All settings").tap();
    await expect(title(page)).toHaveCount(0);
    await expect(line("Tags")).toBeInViewport();
    expect(await page.locator("#view-content").evaluate((el) => el.scrollTop), "the list is where it was").toBe(at);
    await back(page, "Back to project").tap();
    await expect(page.locator(".settings-navigation")).toHaveCount(0);
    await expect(page.locator('.main[data-layout-view="list"]')).toBeVisible();
  });

  test("the browser's Back and a direct link work with the list", async ({ page }) => {
    await page.goto(url("views"));
    await expect(title(page)).toHaveText("Layouts");
    await back(page, "All settings").tap();
    await links(page).filter({ hasText: "Hotkeys" }).tap();
    await expect(title(page)).toHaveText("Hotkeys");
    await page.goBack();
    await expect(links(page)).toHaveCount(20);
    await page.reload();
    await expect(links(page)).toHaveCount(20);
    // A page of a section goes back to its section.
    await page.goto(url("sources/new"));
    await expect(page.locator("#source-config")).toBeVisible();
    await back(page, "Back to Connections").tap();
    await expect(title(page)).toHaveText("Connections");
  });

  test("a phone that turns to a wide screen shows the list and a section", async ({ page }) => {
    await page.goto(url("all"));
    await expect(links(page)).toHaveCount(20);
    await page.setViewportSize({ width: 900, height: 420 });
    await expect(title(page)).toHaveText("General");
    await expect(links(page).first()).toBeVisible();
  });

  test("without a project, the list has the sections that are there", async ({ page }) => {
    await page.goto(`${app.base}/#home`);
    await openSettingsPage(page);
    await expect(links(page)).toHaveCount(8);
    await links(page).filter({ hasText: "Debug" }).tap();
    await expect(title(page)).toHaveText("Debug");
    await back(page, "All settings").tap();
    await expect(links(page)).toHaveCount(8);
  });
});

test("a wide window has no page for the list alone", async ({ page }) => {
  await page.goto(url("all"));
  await expect(title(page)).toHaveText("General");
  await expect(page.locator('.settings-navigation [aria-current="page"]')).toHaveText("General");
  await expect(back(page, "Back to project")).toBeVisible();
});
