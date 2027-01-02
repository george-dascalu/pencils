// The description of a card is only its text until a person writes in it (owner decision, F0.24-99). Then the text and its tools
// are one soft fill, with the tools at the bottom, so that the text does not move.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { richTool } from "../helpers/rich-tools.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Quiet", key: "QT" });
  const card = await store.createTask(project.id, { title: "Plan the pond", body: "## Shape\n\nA round pond with a shelf for the plants, and a low wall at the side of the path.\n\n- [ ] Dig\n- [ ] Line" });
  const empty = await store.createTask(project.id, { title: "Order the liner" });
  const long = await store.createTask(project.id, { title: "Write the guide", body: Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the guide.`).join("\n\n") });
  return { project, card, empty, long };
});
const part = (page) => page.locator("#task-form .task-description");
const text = (page) => part(page).locator(".inline-rich"), tools = (page) => part(page).locator(".task-rich-tools"), expand = (page) => page.getByRole("button", { name: "Expand description" });
const open = async (page, card) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await expect(text(page)).toBeVisible();
};
// The place of the first line, and where the text box begins and ends.
const places = (page) => text(page).evaluate((el) => { const line = el.firstElementChild.getBoundingClientRect(), box = el.getBoundingClientRect(); return [line.left, line.top, line.width, box.top, box.height].map(Math.round); });
const fill = (page, selector) => part(page).locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
const softFill = (page) => page.evaluate(() => { const probe = document.body.appendChild(document.createElement("i")); probe.style.background = "color-mix(in srgb, var(--green) 6%, var(--surface))"; const value = getComputedStyle(probe).backgroundColor; probe.remove(); return value; });
const atRest = async (page) => {
  await expect(part(page).locator(".rich-toolbar")).toBeHidden();
  await expect(expand(page)).toBeVisible();
  expect([await fill(page, ".inline-rich"), await fill(page, ".task-rich-tools")]).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
};

onDevices(["desktop", "ipad", "phone"], () => {
  test("at rest the description is its text and a small Expand button, and in edit its tools show below it while the text stays in its place @gate", async ({ page, device }) => {
    await open(page, app.card);
    await atRest(page);
    const label = await page.locator("#task-form .task-metadata .field-name").first().boundingBox(), before = await places(page);
    expect(Math.abs(before[0] - label.x), "the text begins where the names of the fields begin").toBeLessThanOrEqual(1);
    const corner = await expand(page).boundingBox(), box = await text(page).boundingBox();
    expect(corner.y - box.y, "Expand is at the top").toBeLessThanOrEqual(8);
    expect(before[0] + before[2], "and the lines end before its icon").toBeLessThanOrEqual(corner.x + corner.width / 2 - 7);

    await text(page).locator("p").first()[device === "desktop" ? "click" : "tap"]();
    await expect(part(page).locator(".rich-toolbar")).toBeVisible();
    expect(await places(page), "nothing moves").toEqual(before);
    const soft = await softFill(page);
    expect([await fill(page, ".inline-rich"), await fill(page, ".task-rich-tools")]).toEqual([soft, soft]);
    await expect(text(page)).toHaveCSS("outline-style", "none");
    await expect(text(page)).toHaveCSS("caret-color", await page.evaluate(() => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = "var(--green)"; const value = getComputedStyle(probe).color; probe.remove(); return value; }));
    const bar = await tools(page).boundingBox(), words = await text(page).boundingBox(), end = await expand(page).boundingBox();
    expect(Math.abs(bar.y - words.y - words.height), "the tools are directly below the text").toBeLessThanOrEqual(1);
    expect([Math.round(bar.x), Math.round(bar.width)]).toEqual([Math.round(words.x), Math.round(words.width)]);
    expect(end.y, "Expand is at the end of the tools").toBeGreaterThanOrEqual(bar.y);
    expect(end.x, "after the last tool, in the row or its menu").toBeGreaterThan(await part(page).locator(".rich-toolbar").evaluate((el) => Math.max(...[...el.querySelectorAll("button, summary")].filter((tool) => tool.getClientRects().length).map((tool) => tool.getBoundingClientRect().x))));

    await page.locator("#task-form .task-metadata .field-name").first()[device === "desktop" ? "click" : "tap"]();
    await atRest(page);
    expect(await places(page)).toEqual(before);
  });
});

test("an empty description is only its words, which are not in italics", async ({ page }) => {
  await open(page, app.empty);
  await atRest(page);
  expect(await text(page).evaluate((el) => { const css = getComputedStyle(el, "::before"); return [css.content, css.fontStyle]; })).toEqual(['"Add a description…"', "normal"]);
});

test("the tools stay while a person uses them, and the keyboard reaches them after the text", async ({ page }) => {
  await open(page, app.empty);
  await text(page).click();
  await page.keyboard.type("liner");
  await page.keyboard.press("ControlOrMeta+a");
  await part(page).getByRole("button", { name: "Bold", exact: true }).click();
  await expect(text(page).locator("b, strong")).toHaveText("liner");
  await richTool(part(page), "Markdown");
  await expect(part(page).locator('textarea[name="body"]')).toHaveValue("**liner**");
  await expect(part(page).getByRole("button", { name: "Rich text", exact: true })).toBeVisible();
  await part(page).getByRole("button", { name: "Rich text", exact: true }).click();
  await expect(text(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(part(page).locator(".rich-format-menu > summary")).toBeFocused();
  await page.keyboard.press("End");
  await expect(expand(page), "the last tool").toBeFocused();
  await expect(part(page).locator(".rich-toolbar")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("separator", { name: "Resize description" })).toBeFocused();
  await page.keyboard.press("Tab");
  await atRest(page);
});

test("the tools stay as long as the caret is in the text, also when a person scrolls the card", async ({ page }) => {
  await open(page, app.card);
  await text(page).click();
  await expect(part(page).locator(".rich-toolbar")).toBeVisible();
  await page.locator("#task-form .task-metadata").dispatchEvent("pointerdown"); // a swipe or a scrollbar: a press with no click and no new focus
  await page.evaluate(() => new Promise((done) => setTimeout(done, 50)));
  await expect(text(page)).toBeFocused();
  await expect(part(page).locator(".rich-toolbar")).toBeVisible();
  const head = await page.locator("#task-form .task-editor-head").boundingBox();
  await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2); // an empty place takes the focus away
  await atRest(page);
});

test("Expand works at rest and in edit, and keeps the edit and its caret", async ({ page }) => {
  await open(page, app.card);
  await expand(page).click();
  await expect(expand(page)).toHaveAttribute("aria-pressed", "true");
  await expect(part(page).locator(".rich-toolbar"), "a person can read it there too").toBeHidden();
  await expand(page).click();
  await expect(expand(page)).toHaveAttribute("aria-pressed", "false");
  await text(page).locator("p").first().click();
  await page.keyboard.press("End");
  await expand(page).click();
  await expect(expand(page)).toHaveAttribute("aria-pressed", "true");
  await expect(part(page).locator(".rich-toolbar")).toBeVisible();
  await page.keyboard.type(" Yes.");
  await expect(text(page).locator("p").first()).toContainText("Yes.");
});

// With the keyboard of a phone open, the page is low: the card ends above the keyboard (board-task-editor.js).
onDevices(["phone"], () => test("the tools stay in view above the keyboard of a phone", async ({ page }) => {
  await open(page, app.long);
  await page.setViewportSize({ width: page.viewportSize().width, height: 400 });
  await text(page).locator("p").nth(2).tap();
  await expect(part(page).locator(".rich-toolbar")).toBeVisible();
  await expect(part(page).locator(".rich-more-menu > summary")).toBeInViewport({ ratio: 1 });
  await expect(text(page).locator("p").nth(2)).toBeInViewport();
}));
