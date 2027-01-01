// UX review, 29 December 2026: on a phone a scroll gesture that began on a Month bar changed the
// card's saved dates, and a one-day card could not be opened, because its two date grips covered
// it. A finger now lifts a bar with a long press, as in Planner: a swipe scrolls, a tap opens the
// card, and the date grips take a finger only on the lifted bar.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Month touch", key: "MT" });
  const long = await store.createTask(project.id, { title: "Three days", start: "2026-10-06", due: "2026-10-08" });
  const day = await store.createTask(project.id, { title: "One day", due: "2026-10-14" });
  return { project, long, day };
});
const card = (page, id) => page.locator(`.calendar-task[data-id="${id}"]`);
const dates = async (id) => { const t = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id); return [t.start, t.due]; };
async function open(page) {
  await page.clock.setFixedTime(new Date("2026-10-12T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("month");
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await card(page, app.long.id).scrollIntoViewIfNeeded();
}
const centre = async (locator) => { const r = await locator.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };

onDevices(["phone"], () => {
  test("a swipe that starts on a Month bar scrolls and changes no dates", async ({ page, browserName }) => {
    await open(page);
    const title = card(page, app.long.id).locator(".calendar-card-title");
    await expect(title, "the browser may pan from the bar").toHaveCSS("touch-action", "auto");
    test.skip(browserName !== "chromium", "Raw touch needs Chromium DevTools");
    const cdp = await page.context().newCDPSession(page), scroll = page.locator(".calendar-scroll");
    const before = await scroll.evaluate((el) => el.scrollTop), { x, y } = await centre(title);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - i * 15 }] });
    await expect(page.locator(".calendar-drag-preview"), "no card is lifted").toHaveCount(0);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 20);
    expect(await dates(app.long.id)).toEqual(["2026-10-06", "2026-10-08"]);
  });

  test("a tap opens a one-day card, also on the ends that hold its date grips", async ({ page }) => {
    await open(page);
    const bar = card(page, app.day.id);
    for (const end of ["start", "due"]) {
      await bar.scrollIntoViewIfNeeded();
      const { x, y } = await centre(bar.locator(`[data-calendar-end="${end}"]`));
      await page.touchscreen.tap(x, y);
      await expect(page.locator("dialog[open] [name=title]"), `a tap on the ${end} end opens the card`).toHaveValue("One day");
      await expect(page.locator(".task-dates-popover").filter({ visible: true }), "and not the date editor").toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }
    expect(await dates(app.day.id)).toEqual([undefined, "2026-10-14"]);
  });

  test("a long press lifts a Month bar: a drag then moves it, and its grips take a finger", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Raw touch needs Chromium DevTools");
    await open(page);
    const bar = card(page, app.long.id), cdp = await page.context().newCDPSession(page);
    const { x, y } = await centre(bar.locator(".calendar-card-title"));
    const to = await page.locator('.calendar-day[data-calendar-date="2026-10-14"]').boundingBox();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await expect(bar, "the press is long enough").toHaveAttribute("data-calendar-lifted", "");
    await expect(bar).toHaveCSS("outline-style", "solid");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 10, y: y + 10 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: to.x + to.width / 2, y: to.y + 30 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // Grabbed on its middle day (7 October) and dropped on 14 October.
    await expect.poll(() => dates(app.long.id)).toEqual(["2026-10-13", "2026-10-15"]);
    // The bar stays lifted after the redraw, so its end grip now takes a drag.
    await expect(bar).toHaveAttribute("data-calendar-lifted", "");
    const grip = await centre(bar.locator('[data-calendar-end="due"]')), next = await page.locator('.calendar-day[data-calendar-date="2026-10-14"]').boundingBox();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [grip] });
    for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: grip.x + ((next.x + next.width / 2 - grip.x) * i) / 6, y: grip.y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => dates(app.long.id)).toEqual(["2026-10-13", "2026-10-14"]);
    // A touch outside the bar puts it down.
    const empty = await page.locator('.calendar-day[data-calendar-date="2026-10-21"]').boundingBox();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: empty.x + empty.width / 2, y: empty.y + empty.height - 6 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(bar).not.toHaveAttribute("data-calendar-lifted");
  });
});
