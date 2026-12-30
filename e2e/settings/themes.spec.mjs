// Owner request, 29 October 2026: themes adapted from Obsidian (Minimal, Paper, Catppuccin,
// Typewriter) beside Light, Dark and System. Each sets the shared tokens for light and dark, Style
// settings still apply on top, and Typewriter brings the bundled iA Writer fonts.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSettingsPage } from "../helpers/menu-controls.mjs";
import { cardSection, chooseCardSection } from "../helpers/card-panes.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Themed", key: "TH" });
  const doc = await store.createDocument(project.id, { title: "Draft", body: "# Title\n\nSome **bold** words." });
  const card = await store.createTask(project.id, { title: "Note colours", body: "See [[No such page]].\n", due: "2026-12-09" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "note", type: "sticky", text: "See [[No such page]] here", x: 80, y: 150, w: 300, h: 200, color: "#f5e7a2" }] });
  return { project, doc, card, board };
});
// The colour the words themselves are drawn in (CodeMirror wraps them in highlight spans).
const textColor = (locator) => locator.evaluate((el) => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.textContent.trim()) return getComputedStyle(node.parentElement).color;
});
const token = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
// A computed colour as [r, g, b]: Chromium reports a color-mix() as "color(srgb 0.3 0.3 0.2)". An
// element that a redraw took away has no colour (WebKit gives ""): that is NaN here, which no
// check accepts, so a poll reads it again.
const rgb = (value) => {
  const parts = (value.match(/[\d.]+/g) || [NaN, NaN, NaN]).map(Number);
  return value.startsWith("color(") ? parts.slice(0, 3).map((part) => Math.round(part * 255)) : parts.slice(0, 3);
};
const contrast = (a, b) => {
  const light = (value) => rgb(value).map((part) => part / 255).map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};
const LOOKS = ["default", "minimal", "paper", "catppuccin", "typewriter", "monokai"];
const fill = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const ink = (locator) => locator.evaluate((el) => getComputedStyle(el).color);

onDevices(["desktop", "phone"], () => test("a theme is chosen beside Light, Dark and System and kept", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.main[data-layout-view="list"]').waitFor();
  await openSettingsPage(page, "personal");
  const themes = page.getByRole("combobox", { name: "Theme", exact: true });
  await expect(themes.locator("option")).toHaveCount(6);
  await expect(themes.locator("option").last()).toHaveText("Monokai Pro");
  await themes.selectOption("paper");
  await expect(page.locator("html")).toHaveAttribute("data-look", "paper");
  expect(await token(page, "--green")).toBe("#825e0e");
  await page.getByRole("radio", { name: "Dark", exact: true }).check();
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
  await expect.poll(worn).toEqual(["rgb(130, 76, 3)", "rgb(255, 255, 255)", "rgb(130, 76, 3)"]);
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


// Owner request, 29 December 2026: four colours were fixed to colours of the Pencils theme in
// every theme. Three come from the theme's tokens: a button under the pointer and today's cell in
// light, and a card's landing place in the month in dark. An unresolved link takes the colour of
// the text around it.
test("buttons under the pointer and today's cell wear their theme's colours in light", { tag: "@gate" }, async ({ page }) => {
  // December: the month view shades every second month, and that shade covers today's fill.
  await page.clock.setFixedTime(new Date("2026-12-09T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  const today = page.locator(".calendar-day.today"), button = page.locator('[data-feature="calendar-today"]'), bookmark = page.locator(".icon-button.bookmark-button:visible").first();
  await today.waitFor();
  await page.evaluate(() => window.PencilsAppearance.write({ look: "monokai", theme: "light", style: {} }));
  // The highlighter's wash on the theme's page (F0.24-24): before, a pale mix of the theme's accent.
  await expect.poll(async () => rgb(await fill(today))).toEqual([251, 240, 222]);
  await button.hover();
  await expect.poll(() => fill(button)).toBe("rgb(229, 223, 222)");
  await bookmark.hover();
  await expect.poll(async () => [await fill(bookmark), await ink(bookmark)]).toEqual(["rgb(229, 223, 222)", "rgb(41, 36, 42)"]);
  // The Pencils theme has its own page under the wash, and its buttons take its own soft fill.
  await page.evaluate(() => window.PencilsAppearance.write({ look: "default" }));
  await expect.poll(async () => rgb(await fill(today))).toEqual([250, 244, 225]);
  await expect.poll(() => fill(bookmark)).toBe("rgb(241, 244, 236)");
  const number = today.locator(".calendar-date");
  for (const theme of ["light", "dark"]) for (const look of LOOKS) {
    await page.evaluate((choice) => window.PencilsAppearance.write(choice), { look, theme });
    await expect.poll(async () => contrast(await ink(number), await fill(number)), `today's number in ${look} ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
});

// Owner request, 30 December 2026: the live app did not look like the drawings of the theme. The bar,
// the rows, the counts and the card IDs of the list kept fixed colours of the Pencils theme in light.
// Monokai Pro has the editor's background as its page, and bars and panels one step darker.
test("the list, its bar and an open card wear the theme's colours", { tag: "@gate" }, async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const row = page.locator(`.task-row[data-task-row="${app.card.id}"], .task-row`).first(), bar = page.locator(".topbar"), count = page.locator(".section-title .count").first(), id = row.locator(".task-id");
  await row.waitFor();
  const worn = async () => [await page.evaluate(() => getComputedStyle(document.body.parentElement).backgroundColor), await fill(bar), await ink(count), await ink(id)];
  for (const [theme, colours] of [["light", ["rgb(250, 244, 242)", "rgb(237, 231, 229)", "rgb(102, 97, 100)", "rgb(102, 97, 100)"]], ["dark", ["rgb(45, 42, 46)", "rgb(34, 31, 34)", "rgb(193, 192, 192)", "rgb(193, 192, 192)"]]]) {
    await page.evaluate((theme) => window.PencilsAppearance.write({ look: "monokai", theme, style: {} }), theme);
    await expect.poll(worn, theme).toEqual(colours);
    await expect(row, "a row has no fill of another theme").not.toHaveCSS("background-color", "rgb(255, 255, 255)");
  }
  await row.locator('[data-action="task-open"]').first().click();
  await expect(page.locator(".task-dialog")).toHaveCSS("background-color", "rgb(34, 31, 34)");
});

test("a card's landing place in the month wears its theme's colours in dark", { tag: "@gate" }, async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-09T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await page.evaluate(() => window.PencilsAppearance.write({ look: "monokai", theme: "dark", style: {} }));
  const from = await page.locator(`[data-calendar-card="${app.card.id}"]`).boundingBox(), to = await page.locator('.calendar-day[data-calendar-date="2026-12-11"]').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + 30, { steps: 8 });
  const place = page.locator(".calendar-task.calendar-placement");
  // A pale mix of the theme's accent under the theme's text colour: before, the Pencils green.
  await expect.poll(async () => rgb(await fill(place))).toEqual([74, 64, 46]);
  await expect(place).toHaveCSS("color", "rgb(252, 252, 250)");
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("an unresolved link is readable in every theme, in a card and on a board note", async ({ page }) => {
  // Its own colour, the fill under it and the colour of the text around it.
  const worn = (link) => link.evaluate((el) => {
    let under = el;
    while (/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(under).backgroundColor)) under = under.parentElement;
    return [getComputedStyle(el).color, getComputedStyle(under).backgroundColor, getComputedStyle(el.parentElement).color];
  });
  const readable = async (link, place) => {
    for (const look of LOOKS) for (const theme of ["light", "dark"]) {
      await page.evaluate((choice) => window.PencilsAppearance.write(choice), { look, theme });
      await expect.poll(async () => contrast(...(await worn(link)).slice(0, 2)), `${place} in ${look} ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  };
  // A sticky note keeps its pale fill and dark text in dark themes.
  await page.goto(`${app.base}/#project/${app.project.id}/board/${app.board.id}`);
  const onNote = page.locator('[data-node="note"] .unresolved-link');
  await expect(onNote).toHaveText("No such page");
  await readable(onNote, "a board note");
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${app.card.id}"]:visible`).first().click();
  const inCard = page.locator("#task-form .unresolved-link");
  await expect(inCard).toHaveText("No such page");
  // The colour of the text around it: before, one purple grey in every theme and mode.
  await page.evaluate(() => window.PencilsAppearance.write({ look: "monokai", theme: "dark", style: {} }));
  await expect.poll(() => worn(inCard)).toEqual(["rgb(252, 252, 250)", "rgb(34, 31, 34)", "rgb(252, 252, 250)"]);
  await readable(inCard, "a card");
});
