// Owner request, 29 October 2026: themes adapted from Obsidian (Minimal, Paper, Catppuccin,
// Typewriter) beside Light, Dark and System. Each sets the shared tokens for light and dark, Style
// settings still apply on top, and Typewriter brings the bundled iA Writer fonts.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSettingsPage } from "../helpers/menu-controls.mjs";
import { cardSection, chooseCardSection } from "../helpers/card-panes.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Themed", key: "TH" });
  const doc = await store.createDocument(project.id, { title: "Draft", body: "# Title\n\nSome **bold** words." });
  const card = await store.createTask(project.id, { title: "Note colours" });
  return { project, doc, card };
});
// The colour the words themselves are drawn in (CodeMirror wraps them in highlight spans).
const textColor = (locator) => locator.evaluate((el) => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.textContent.trim()) return getComputedStyle(node.parentElement).color;
});
const token = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

onDevices(["desktop", "phone"], () => test("a theme is chosen beside Light, Dark and System and kept", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.main[data-layout-view="list"]').waitFor();
  await openSettingsPage(page, "personal");
  const themes = page.getByRole("combobox", { name: "Theme", exact: true });
  await expect(themes.locator("option")).toHaveCount(6);
  await expect(themes.locator("option").last()).toHaveText("Monokai Pro");
  await themes.selectOption("paper");
  await expect(page.locator("html")).toHaveAttribute("data-look", "paper");
  expect(await token(page, "--green")).toBe("#85600f");
  await page.getByText("Dark", { exact: true }).click();
  expect(await token(page, "--green")).toBe("#e0b45c");
  // Style settings still win over the theme.
  await page.evaluate(() => window.PencilsAppearance.write({ style: { accent: "#123456" } }));
  expect(await token(page, "--green")).toBe("#123456");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-look", "paper");
}));

test("Typewriter brings its fonts and Catppuccin can colour each heading level", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/documents/${app.doc.id}`);
  await page.locator(".cm-content").waitFor();
  await page.evaluate(() => window.PencilsAppearance.write({ look: "typewriter", theme: "light", style: {} }));
  const content = page.locator(".document-codemirror .cm-content");
  expect(await content.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("iA Writer Quattro S");
  await expect.poll(() => page.evaluate(() => document.fonts.load('16px "iA Writer Quattro S"').then((faces) => faces.length))).toBeGreaterThan(0);
  const font = await page.request.get(`${app.base}/fonts/ia-writer-quattro/iAWriterQuattroS-Regular.woff2`);
  expect(font.headers()["content-type"]).toBe("font/woff2");
  expect((await page.request.get(`${app.base}/fonts/ia-writer-quattro/LICENSE.md`)).ok(), "the licence ships with the font").toBe(true);
  // Choosing the workspace font in Style settings wins over the theme's.
  await page.evaluate(() => window.PencilsAppearance.write({ style: { documentFont: "workspace", codeFont: "system" } }));
  expect(await content.evaluate((el) => getComputedStyle(el).fontFamily)).not.toContain("iA Writer");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim())).toBe("monospace");
  await page.evaluate(() => window.PencilsAppearance.write({ look: "catppuccin", rainbow: true }));
  expect(await textColor(page.locator(".cm-content .document-heading-1").first())).toBe("rgb(210, 15, 57)");
});

// Owner request, 29 December 2026: Monokai Pro in light and dark. Its dark primary button is the
// palette's yellow, so the label is dark (--button-primary-text). An open New button keeps the
// theme's colours: before, it took the Pencils theme's green in every theme.
test("the New button wears its theme's colours, closed and open", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.main[data-layout-view="list"]').waitFor();
  const button = page.locator(".topbar .new-menu:not(.phone-new-task) > summary:visible").first();
  const worn = () => button.evaluate((el) => { const style = getComputedStyle(el); return [style.backgroundColor, style.color, style.borderTopColor]; });
  const choose = (settings) => page.evaluate((value) => window.PencilsAppearance.write({ style: {}, ...value }), settings);
  await choose({ look: "monokai", theme: "light" });
  await expect.poll(worn).toEqual(["rgb(141, 84, 7)", "rgb(255, 255, 255)", "rgb(141, 84, 7)"]);
  await choose({ look: "monokai", theme: "dark" });
  await expect.poll(worn).toEqual(["rgb(255, 216, 102)", "rgb(25, 24, 26)", "rgb(255, 216, 102)"]);
  await button.click();
  await expect(page.locator(".topbar .new-menu[open]").first()).toBeVisible();
  await expect.poll(worn).toEqual(["rgb(255, 216, 102)", "rgb(25, 24, 26)", "rgb(255, 216, 102)"]);
  await choose({ look: "paper", theme: "dark" });
  await expect.poll(worn).toEqual(["rgb(138, 100, 22)", "rgb(242, 248, 237)", "rgb(176, 138, 58)"]);
  await choose({ look: "paper", theme: "light" });
  await expect.poll(worn).toEqual(["rgb(122, 85, 18)", "rgb(255, 255, 255)", "rgb(122, 85, 18)"]);
  await choose({ look: "default", theme: "dark" });
  await expect.poll(worn).toEqual(["rgb(67, 106, 80)", "rgb(242, 248, 237)", "rgb(106, 150, 116)"]);
  await expect(page.locator(".topbar .new-menu[open]").first(), "the menu stayed open through the themes").toBeVisible();
});

// A card's New note button draws its fill as a ::before, so the dark themes' hover rule changes
// only its label: to the pale accent, which Monokai Pro's yellow fill would hide.
test("the New note button keeps a readable label under the pointer in dark", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${app.card.id}"]:visible`).first().click();
  await expect(page.locator("#task-form")).toBeVisible();
  await chooseCardSection(page, "Notes");
  const button = cardSection(page, "Notes").getByRole("button", { name: "New note", exact: true });
  const label = () => button.evaluate((el) => getComputedStyle(el).color);
  await page.evaluate(() => window.PencilsAppearance.write({ look: "monokai", theme: "dark", style: {} }));
  await expect.poll(label).toBe("rgb(25, 24, 26)");
  await button.hover();
  await expect.poll(() => button.evaluate((el) => el.matches(":hover"))).toBe(true);
  await expect.poll(label).toBe("rgb(25, 24, 26)");
  // The other dark themes keep the pale accent there, as before.
  await page.evaluate(() => window.PencilsAppearance.write({ look: "default" }));
  await expect.poll(label).toBe("rgb(189, 217, 144)");
});
