// UX review, 29 December 2026: on a phone a sideways swipe across a Timeline bar moved the card
// and saved new dates, and the chart did not scroll. A finger now lifts a bar with a long press, as
// in Planner and Month: a swipe scrolls the chart and a tap still opens the date editor.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Timeline touch", key: "TT" });
  const design = await store.createTask(project.id, { title: "Design", start: "2026-10-05", due: "2026-10-07" });
  await store.createTask(project.id, { title: "Launch", start: "2026-11-23", due: "2026-11-27" });
  return { project, design };
});
const bar = (page) => page.locator(`[data-timeline-task="${app.design.id}"]`);
const dates = async () => { const t = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === app.design.id); return [t.start, t.due]; };
const centre = async (locator) => { const r = await locator.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
async function open(page) {
  await page.goto(`${app.base}/#project/${app.project.id}/timeline`);
  await bar(page).waitFor();
  await bar(page).scrollIntoViewIfNeeded();
}

onDevices(["phone"], () => {
  test("a swipe across a Timeline bar scrolls the chart and changes no dates", async ({ page, browserName }) => {
    await open(page);
    await expect(bar(page), "the browser may pan from the bar").toHaveCSS("touch-action", "auto");
    test.skip(browserName !== "chromium", "Raw touch needs Chromium DevTools");
    const cdp = await page.context().newCDPSession(page), scroll = page.locator(".timeline-scroll").first();
    const before = await scroll.evaluate((el) => el.scrollLeft), { x, y } = await centre(bar(page));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - i * 15, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before + 20);
    await expect(bar(page)).toHaveAttribute("aria-valuetext", "2026-10-05 to 2026-10-07");
    expect(await dates()).toEqual(["2026-10-05", "2026-10-07"]);
  });

  test("a tap on a Timeline bar still opens its date editor", async ({ page }) => {
    await open(page);
    const { x, y } = await centre(bar(page));
    await page.touchscreen.tap(x, y);
    await expect(page.locator(".task-dates-popover")).toBeVisible();
    expect(await dates()).toEqual(["2026-10-05", "2026-10-07"]);
  });

  test("a long press lifts a Timeline bar, and a drag then moves it", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Raw touch needs Chromium DevTools");
    await open(page);
    const cdp = await page.context().newCDPSession(page), { x, y } = await centre(bar(page));
    const unit = await page.locator("[data-timeline]").first().evaluate((el) => +el.dataset.unit);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await expect(bar(page), "the press is long enough").toHaveClass(/timeline-armed/);
    await expect(bar(page)).toHaveCSS("outline-style", "solid");
    for (let i = 1; i <= 4; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (unit * 2 * i) / 4, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(dates).toEqual(["2026-10-07", "2026-10-09"]);
    await expect(bar(page)).not.toHaveClass(/timeline-armed/);
  });
});
