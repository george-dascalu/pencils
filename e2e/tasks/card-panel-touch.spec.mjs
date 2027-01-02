// Owner request, 2 January 2027 (F0.25-17): "I want to be able to resize the card modal on ipad". The edge of the card panel has a
// handle for a finger there. Nothing in the card moves up or down at any width (F0.24-74), and the width stays for the next card.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { chooseCardSection } from "../helpers/card-panes.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour Festival", key: "FESTIVAL" });
  const card = { assignee: "Mara Lind", status: "in-progress", priority: "high", start: "2026-11-15", due: "2026-11-15", start_time: "09:00", due_time: "17:30", tags: ["Stage", "Crew"], body: "The crew builds the stage on the morning of the first day.\n\n".repeat(30) };
  const first = await store.createTask(project.id, { title: "Build the main stage", ...card });
  const second = await store.createTask(project.id, { title: "Order the lights", ...card });
  const parent = await store.createTask(project.id, { title: "Open the gates" });
  const child = await store.createTask(project.id, { title: "Print the tickets", parent: parent.id });
  return { project, first, second, parent, child };
});
const panel = (page) => page.locator("dialog.task-dialog"), grip = (page) => page.getByRole("separator", { name: "Resize card panel", exact: true });
const width = async (page) => Math.round((await panel(page).boundingBox()).width);
async function open(page, card = app.first) {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().tap();
  await expect(page.locator("#task-form .task-description .inline-rich")).toBeVisible();
}
const middle = async (page) => { const b = await grip(page).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
// A drag by `dx` from the middle of the handle. Playwright's mouse works in each engine; the finger needs Chromium.
async function drag(page, dx) {
  const [x, y] = await middle(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 6 });
  await page.mouse.up();
}
async function finger(page, [x, y], ...to) {
  const cdp = await page.context().newCDPSession(page), send = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  await send("touchStart", [x, y]);
  for (const [dx, dy] of to) for (let i = 1; i <= 8; i++) await send("touchMove", [x + dx * i / 8, y + dy * i / 8]);
  await send("touchEnd");
}
// The distance of each part from the top of the card, and what is cut at its sides.
const parts = (page) => panel(page).evaluate((dialog) => {
  const top = dialog.getBoundingClientRect().top, at = (selector) => Math.round(dialog.querySelector(selector).getBoundingClientRect().top - top);
  return { tops: [".task-key", ".task-pane-switcher", ".title-input", 'select[name="status"]', "[data-task-dates-open]", ".tag-combo", ".task-description .inline-rich", ".task-rich-tools", ".task-section-tabs"].map(at), cut: [...dialog.querySelectorAll(".task-editor-header-row, .dialog-body")].map((el) => el.scrollWidth - el.clientWidth) };
});

onDevices(["ipad", "ipad-portrait"], () => {
  test("the edge of the card has a handle that a finger can see and press, and it covers nothing of the card", async ({ page }) => {
    await open(page);
    const handle = await grip(page).boundingBox(), card = await panel(page).boundingBox(), name = await page.locator("#task-form .task-metadata .field-name").first().boundingBox();
    expect(Math.min(handle.width, handle.height)).toBeGreaterThanOrEqual(44);
    expect(handle.x, "all of it is on the page").toBeGreaterThanOrEqual(0);
    expect(handle.x + handle.width, "it ends where the text of the card begins").toBeLessThanOrEqual(name.x);
    expect(Math.abs(handle.y + handle.height / 2 - card.y - card.height / 2), "it is at the middle of the edge").toBeLessThanOrEqual(2);
    const hit = await grip(page).evaluate((el) => { const r = el.getBoundingClientRect(); return [[1, 1], [r.width - 1, 1], [1, r.height - 1], [r.width - 1, r.height - 1]].every(([x, y]) => document.elementFromPoint(r.left + x, r.top + y) === el); });
    expect(hit, "each part of it takes the press").toBe(true);
    await expect(grip(page)).toHaveCSS("touch-action", "none");
    const mark = await grip(page).evaluate((el) => { const s = getComputedStyle(el, "::after"); return { width: parseFloat(s.width), height: parseFloat(s.height), fill: s.backgroundColor }; });
    expect(mark.width).toBeGreaterThanOrEqual(4);
    expect(mark.height).toBeGreaterThanOrEqual(36);
    expect(mark.fill).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("a drag changes the width and nothing else, inside its limits, and the next card keeps it", async ({ page }) => {
    await open(page);
    const first = await width(page), before = await parts(page), view = page.viewportSize();
    expect(before.cut).toEqual([0, 0]);
    await drag(page, 120);
    await expect.poll(() => width(page), "the edge goes with the finger, without a jump").toBe(first - 120);
    expect(await parts(page)).toEqual(before);
    await drag(page, view.width);
    const least = await width(page);
    expect(least, "a narrow card still has its header on one line").toBeGreaterThanOrEqual(360);
    expect(least).toBeLessThan(first - 120);
    expect(await parts(page), "also at its smallest width").toEqual(before);
    await expect(grip(page)).toHaveAttribute("aria-valuenow", String(least));
    await expect(grip(page)).toHaveAttribute("aria-valuemin", String(least));
    await drag(page, -view.width);
    const wide = await panel(page).boundingBox(), handle = await grip(page).boundingBox();
    expect(wide.x + wide.width).toBeLessThanOrEqual(view.width);
    expect(handle.x, "the handle stays on the page").toBeGreaterThanOrEqual(0);
    expect(await parts(page)).toEqual(before);

    await drag(page, 100);
    const chosen = await width(page);
    await page.getByRole("button", { name: "Close card", exact: true }).tap();
    await expect(panel(page)).toHaveCount(0);
    await page.locator(`[data-action="task-open"][data-id="${app.second.id}"]:visible`).first().tap();
    await expect(page.locator("#task-form .title-input")).toHaveValue("Order the lights");
    expect(await width(page)).toBe(chosen);
    await open(page);
    await page.reload(); // the app starts again
    await open(page);
    expect(await width(page), "the device keeps it (F0.25-34)").toBe(chosen);
  });

  test("the arrow keys change the width, inside its limits", async ({ page }) => {
    await open(page);
    const first = await width(page);
    await grip(page).focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => width(page)).toBe(first - 20);
    for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight");
    await expect(grip(page)).toHaveAttribute("aria-valuenow", await grip(page).getAttribute("aria-valuemin"));
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => width(page)).toBe(Number(await grip(page).getAttribute("aria-valuemin")) + 20);
  });

  test("a finger drags the handle, and a swipe or a scroll does not", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "raw touches need Chromium's DevTools");
    await open(page);
    const first = await width(page), at = await middle(page);
    await finger(page, at, [6, 60], [30, 200]);
    expect(await width(page), "a swipe down on the handle").toBe(first);
    const text = page.locator("#task-form .task-description .inline-rich"), b = await text.boundingBox();
    await finger(page, [b.x + 60, b.y + b.height - 20], [0, -b.height / 2]);
    await expect.poll(() => text.evaluate((el) => el.scrollTop), "the text scrolls").toBeGreaterThan(20);
    await finger(page, [b.x + 20, b.y + 40], [200, 4]);
    expect(await width(page), "a swipe in the card").toBe(first);
    await finger(page, at, [90, 10]);
    const now = await width(page);
    expect(first - now, "less the first 8px, which choose the direction").toBeGreaterThanOrEqual(74);
    expect(first - now).toBeLessThanOrEqual(90);
    await expect(panel(page), "the card stays open").toBeVisible();
  });
});

// In a small window of iPadOS the header with a Back button can need more room than the page has beside the handle.
onDevices(["ipad"], () => test("a window with no room for a choice keeps the width chosen before", async ({ page }) => {
  await open(page, app.parent);
  const first = await width(page);
  await chooseCardSection(page, "Relationships");
  await page.locator(`[data-relationship-open="${app.child.id}"]`).tap();
  await expect(page.locator("#task-form .title-input")).toHaveValue("Print the tickets");
  await page.setViewportSize({ width: 610, height: 768 });
  await expect.poll(() => width(page), "all of the page beside the handle").toBe(566);
  const [now, least] = await grip(page).evaluate((el) => ["aria-valuenow", "aria-valuemin"].map((name) => Number(el.getAttribute(name))));
  expect(least, "the smallest width is one that the card can have").toBeLessThanOrEqual(now);
  await drag(page, 40);
  expect(await width(page)).toBe(566);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect.poll(() => width(page), "the card has its width again").toBe(first);
}));
