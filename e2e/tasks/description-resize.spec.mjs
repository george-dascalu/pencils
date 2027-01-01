// Owner request (F0.21-99, 4 November 2026): the card editor's description can be resized by
// dragging a grip at its bottom edge or with Arrow Up/Down; the place is kept for the next card. Since
// F0.24-74 the grip divides the card between the text and the sections, and the text takes the rest.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { newCard } from "../helpers/new-card.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Resize", key: "RS" });
  const a = await store.createTask(project.id, { title: "First", body: "Line\n\n".repeat(40) });
  const b = await store.createTask(project.id, { title: "Second", body: "Short" });
  return { project, a, b };
});
const open = async (page, card) => {
  await page.locator(`[data-action=task-open][data-id="${card.id}"]:visible`).first().click();
  await expect(page.locator("#task-form [name=title]")).toHaveValue(card.title);
};
const editor = (page) => page.locator(".task-dialog .task-description .inline-rich");
const grip = (page) => page.getByRole("separator", { name: "Resize description" });
const height = async (page) => (await editor(page).boundingBox()).height;
const sections = async (page) => (await page.locator("#task-form .task-sections").boundingBox()).height;
const part = async (page) => Math.round((await page.locator("#task-form .task-description").boundingBox()).height);

test("dragging the grip gives the sections more or less height, and the next card keeps it", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await open(page, app.a);
  const before = await height(page), low = await sections(page);
  const g = await grip(page).boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 - 120, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => height(page)).toBeCloseTo(before - 120, 0);
  expect(await sections(page)).toBeCloseTo(low + 120, 0);
  await expect(grip(page)).toHaveAttribute("aria-valuenow", String(await part(page)));
  const after = await height(page);
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-form")).toHaveCount(0);
  await open(page, app.b);
  expect(Math.abs((await height(page)) - after)).toBeLessThanOrEqual(1);
});

test("Arrow Up and Down on the grip change the height, down to a minimum", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await open(page, app.b);
  const before = await height(page), low = await sections(page);
  await grip(page).focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => height(page)).toBeCloseTo(before - 24, 0);
  await page.keyboard.press("Shift+ArrowUp");
  await expect.poll(() => height(page)).toBeCloseTo(before - 120, 0);
  for (let i = 0; i < 15; i++) await page.keyboard.press("Shift+ArrowUp");
  expect(await part(page), "the text keeps room for a few lines").toBe(180);
  await expect(grip(page)).toHaveAttribute("aria-valuenow", "180");
  for (let i = 0; i < 15; i++) await page.keyboard.press("Shift+ArrowDown");
  expect(await sections(page), "the sections keep their tabs and a line").toBe(72);
  await expect(grip(page)).toHaveAttribute("aria-valuenow", String(await part(page)));
  expect(low).toBeGreaterThanOrEqual(72);
  // The whole card still fits, and only the parts scroll.
  expect(await page.locator("#task-form .dialog-body").first().evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
});

test("the card board's fixed description panel has no grip", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await open(page, app.b);
  await expect(grip(page)).toBeVisible();
  await page.locator('.task-dialog [data-feature="task-board"]').click();
  await expect(page.locator(".task-dialog.card-board")).toBeVisible();
  await expect(grip(page)).toBeHidden();
});

test("a large stored height leaves the text its room in a low window", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 620 });
  await page.addInitScript(() => localStorage.setItem("pencils:card-sections-height", "1200"));
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await open(page, app.a);
  await expect(grip(page)).toBeInViewport();
  expect(await part(page)).toBeGreaterThanOrEqual(180);
  expect(await sections(page)).toBeGreaterThanOrEqual(72);
});

onDevices(["phone"], () => test("a phone page has no grip, and a long text scrolls in its place", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await open(page, app.a);
  await expect(editor(page)).toBeVisible();
  await expect(grip(page)).toBeHidden();
  expect(await height(page)).toBeLessThanOrEqual(page.viewportSize().height / 2);
  expect(await editor(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(50);
}));

// Owner request (F0.22-95): a toolbar button expands the description to the editor's full height.
onDevices(["desktop", "phone"], () => {
  test("the Expand description button fills the editor, keeps typed text and Escape restores it first", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await open(page, app.b);
    const button = page.getByRole("button", { name: "Expand description" });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    const box = await button.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--control-height"))));
    await editor(page).click();
    await page.keyboard.type(" typed");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#task-form [name=title]")).toBeHidden();
    const viewport = page.viewportSize().height;
    await expect.poll(async () => (await editor(page).boundingBox()).height).toBeGreaterThan(viewport * 0.6);
    expect(await editor(page).evaluate((el) => getComputedStyle(el).overscrollBehaviorY)).toBe("none");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(editor(page)).toContainText("Short typed");
    await page.keyboard.press("Escape");
    await expect(page.locator("#task-form")).toHaveCount(1);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#task-form [name=title]")).toBeVisible();
    await expect(editor(page)).toContainText("Short typed");
    await page.keyboard.press("Escape");
    await expect(page.locator("#task-form")).toHaveCount(0);
  });

  test("while expanded the way back and Create card stay in view, with one accessible name", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await newCard(page);
    const button = page.locator("#task-form [data-description-expand]");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Restore description" }), "one name, not a name and a state").toHaveCount(0);
    await expect(button).toHaveAttribute("title", "Restore description");
    // Scroll the toolbar to its start: the toggle must still be on screen.
    await page.locator("#task-form .rich-toolbar").evaluate((el) => (el.scrollLeft = 0));
    const inView = async (locator) => { const b = await locator.boundingBox(); const v = page.viewportSize(); return b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height; };
    await expect.poll(() => inView(button)).toBe(true);
    await expect.poll(() => inView(page.locator("#task-form button[type=submit]"))).toBe(true);
  });
});
