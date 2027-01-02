// A fast swipe with one finger (Chromium), for a page that has the clock of the test (page.clock). The page measures the speed of
// a finger from the time of each event. That clock stops between the steps here, so a slow computer cannot make the finger slow,
// or make it rest before it lifts, which would end the swipe with no momentum.
export async function flick(page, cdp, from, dx, dy, { steps = 8, interval = 16 } = {}) {
  const touch = (type, step) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: from.x + (dx * step) / steps, y: from.y + (dy * step) / steps }] });
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await touch("touchStart", 0);
  for (let step = 1; step <= steps; step++) {
    await page.clock.runFor(interval);
    await touch("touchMove", step);
  }
  await touch("touchEnd");
  await page.clock.resume();
}
