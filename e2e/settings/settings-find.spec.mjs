// Find a setting (F0.24-17): a field above the sections finds a setting by its name, its help or
// one of its choices, in each group. A result opens its section with the setting marked. Search
// (Ctrl K) finds the settings too.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const studio = await store.createOrganisation({ title: "Harbour Studio", people: [{ id: "ada", name: "Ada" }] });
  return { studio, project: await store.createProject({ title: "Lamp tour", key: "LT", organisation: studio.id }) };
});
const url = (section) => `${app.base}/#project/${app.project.id}/settings/${section}`;
const field = (page) => page.getByRole("searchbox", { name: "Find a setting" });
const results = (page) => page.getByRole("region", { name: "Settings found" });

onDevices(["desktop", "ipad", "phone"], () => test("a word finds settings in each group, and a result opens the setting", async ({ page, device }) => {
  // On a phone the field is above the list of the sections.
  await page.goto(url(device === "phone" ? "all" : "general"));
  await field(page).fill("colour");
  await expect(results(page).getByRole("status")).toHaveText(/^\d+ settings for “colour”$/);
  await expect(page.locator(device === "phone" ? ".settings-navigation nav" : "#settings-panel"), "it makes room").toBeHidden();
  const project = results(page).getByRole("link", { name: /Project colour/ });
  await expect(project).toContainText("Lamp tour → General");
  await expect(project.locator("mark")).toHaveText("colour");
  await results(page).getByRole("link", { name: /Priority colours/ }).click();
  await expect(page.locator("#settings-page-title")).toHaveText("Card fields");
  await expect(results(page)).toHaveCount(0);
  const found = page.locator("[data-settings-found-here]");
  await expect(found).toHaveText("Priority colours");
  await expect(found).toBeInViewport();
  // A choice of a setting finds it. Its control has the focus, except that a phone keeps its keyboard down.
  await page.goto(url(device === "phone" ? "all" : "trash"));
  await field(page).fill("monokai");
  await results(page).getByRole("link", { name: /Theme/ }).click();
  await expect(page.locator(".setting-row[data-settings-found-here]")).toContainText("Theme");
  if (device === "desktop") await expect(page.getByRole("combobox", { name: "Theme", exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}));

test("the keyboard finds, opens and clears", async ({ page }) => {
  await page.goto(url("general"));
  await expect(page.locator("#settings-page-title")).toBeVisible();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("zebra");
  await expect(results(page)).toContainText("No setting has this word. Try a shorter word.");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(page.locator("#settings-panel")).toBeVisible();
  await page.keyboard.type("restrict");
  await expect(results(page).getByRole("link")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.locator("#settings-page-title")).toHaveText("Statuses");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("/");
  await page.keyboard.type("archive");
  await page.keyboard.press("ArrowDown");
  await expect(results(page).getByRole("link").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(results(page).getByRole("link").nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(field(page)).toBeFocused();
});

test("a change that is still being typed is saved when the find field gets the focus", async ({ page }) => {
  await page.goto(url("general"));
  await page.getByRole("textbox", { name: "Description" }).fill("A walk with lamps.");
  await field(page).fill("theme");
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).project.body).toBe("A walk with lamps.");
  await expect(field(page), "the save does not clear the word").toHaveValue("theme");
  await expect(results(page).getByRole("link", { name: /Theme/ }).first()).toBeVisible();
});

test("without a project, only the settings that are there are found", async ({ page }) => {
  await page.goto(`${app.base}/#organisation/${app.studio.id}/settings/personal`);
  await field(page).fill("colour");
  await expect(results(page).getByRole("link", { name: /Colour mode/ })).toBeVisible();
  await expect(results(page).getByRole("link", { name: /Project colour/ })).toHaveCount(0);
});

test("Search finds a setting and opens it", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.main[data-layout-view="list"]').waitFor();
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#global-search-input").fill("line height");
  await page.locator("#command-results").getByRole("button", { name: /Line height/ }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator("#settings-page-title")).toHaveText("Appearance");
  await expect(page.locator(".setting-row[data-settings-found-here]")).toContainText("Line height");
});
