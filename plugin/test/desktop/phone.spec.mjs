// The phone and the iPad, in the emulation of Obsidian. A real device is the owner's check (task D2).
import { test, expect } from "@playwright/test";
import { active, inTab, noFaults, openPlace, page, phone, rows, shot, useObsidian } from "./obsidian.mjs";

useObsidian();
const box = async (one) => { const { x, y, width, height } = await one.boundingBox(); return { x, y, width, height, bottom: y + height }; };
async function fingers() {
  const session = await page.context().newCDPSession(page), send = (type, points) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return async (from, to) => { // each finger goes from its first place to its last in 8 steps
    await send("touchStart", from);
    for (let n = 1; n <= 8; n++) await send("touchMove", from.map(([x, y], i) => [x + (to[i][0] - x) * n / 8, y + (to[i][1] - y) * n / 8]));
    await send("touchEnd", []);
  };
}

test("on a phone a board has the full screen, one finger moves the view and two fingers zoom it", async () => {
  await phone();
  await openPlace("Project canvas");
  const sticky = inTab().locator('[data-node="n-note"]'), nodes = inTab().locator(".canvas [data-node]"), places = () => nodes.evaluateAll((all) => all.map((one) => one.style.cssText));
  await expect(nodes).toHaveCount(4, { timeout: 8000 });
  await expect(inTab().locator('[data-tool="hand"]')).toHaveClass(/active/);
  const frame = await box(page.locator(`${active} iframe[data-page]`));
  expect([frame.y, frame.bottom]).toEqual([0, 844]);
  await shot(page, "phone-board");
  const touch = await fingers(), first = await box(sticky), at = await places(), middle = [first.x + first.width / 2, first.y + first.height / 2];
  await touch([middle], [[middle[0] - 40, middle[1] + 70]]);
  await expect.poll(async () => Math.round((await box(sticky)).y - first.y), "the view follows the finger").toBeGreaterThan(40);
  const moved = await box(sticky);
  await touch([[150, 400], [240, 400]], [[90, 400], [300, 400]]);
  await expect.poll(async () => (await box(sticky)).width / moved.width, "the board is larger").toBeGreaterThan(1.5);
  expect(await places(), "no object has a new place").toEqual(at);
  noFaults();
});

test("on an iPad a card opens beside the List, and the last row is above the home indicator", async () => {
  await phone("is-tablet", 1180, 820);
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await page.evaluate(() => document.body.style.setProperty("--safe-area-inset-bottom", "20px"));
  await page.setViewportSize({ width: 1180, height: 620 }); // a new size sends the insets again, and the List must scroll. Below 600 it is a phone.
  await expect(page.locator("body")).toHaveClass(/is-tablet/);
  await inTab().locator("#view-content").evaluate((one) => { one.scrollTop = 9999; });
  await expect.poll(async () => (await box(rows().last())).bottom).toBeLessThanOrEqual(600);
  expect(await inTab().locator("#view-content").evaluate((one) => one.scrollTop)).toBeGreaterThan(0);
  const list = page.locator(`.workspace-leaf:has(iframe[data-page])`);
  await inTab().locator('.task-row [data-action="task-open"]:visible').last().click();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toBeVisible();
  const [left, right] = [await box(list), await box(page.locator(".workspace-leaf:has(.pencils-card)"))];
  expect(right.x, "the List stays, and the card is at its side").toBeGreaterThanOrEqual(left.x + left.width - 2);
  await shot(page, "ipad-card");
  noFaults();
});
