// A new event of Week is one thing from the line to the card (F0.24-78): one colour, one place for the time, and it
// opens downwards from the line. Before, a green line became a green box, and that became a blue form.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async () => ({}));

const line = (page) => page.locator(".calendar-quarter-line"), range = (page) => page.locator(".calendar-time-selection"), draft = (page) => page.locator(".calendar-week-draft");
async function open(page, motion = "reduce") {
  const project = await app.store.createProject({ title: "New event" });
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await page.locator("#calendar-mode").selectOption("week");
  await expect.poll(() => page.locator(".calendar-hours-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: motion });
  const slot = await page.locator('.calendar-hours-day[data-calendar-date="2026-11-05"] [data-hour="10"]').boundingBox();
  await page.mouse.move(slot.x + slot.width / 2, slot.y + 17);
  await expect(line(page)).toHaveText("10:15");
}
const color = (el) => el.evaluate((node) => getComputedStyle(node).getPropertyValue("--task-field-color").trim());
// Where the text of an element is, without the room around it.
const text = (el) => el.evaluate((node) => { const r = document.createRange(); r.selectNodeContents(node); const b = r.getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2 }; });
// The movements of an element and how much of it shows at their start: a new event opens from the line down.
const moves = (el) => el.evaluate((node) => node.getAnimations({ subtree: true }).filter((a) => a.id === "unroll").map((a) => ({
  on: a.effect.target.className || a.effect.target.tagName, hidden: parseFloat(a.effect.getKeyframes()[0].clipPath?.split(" ")[2]), height: a.effect.target.offsetHeight })));

test("the line, the pressed range and the new event have one colour, and the time stays in its place", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  const hue = await color(line(page));
  expect(hue).not.toBe("");
  await page.mouse.down();
  await expect(range(page)).toHaveText("10:15 – 11:15");
  const look = (el) => el.evaluate((node) => { const css = getComputedStyle(node), r = node.getBoundingClientRect(); return { fill: css.backgroundColor, radius: css.borderRadius, top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) }; });
  const pressed = { hue: await color(range(page)), look: await look(range(page)), time: await text(range(page)) };
  await page.mouse.up();
  await expect(draft(page)).toBeVisible();
  const time = await text(draft(page).locator(".calendar-event-time"));
  expect(pressed.hue).toBe(hue);
  expect(await color(draft(page))).toBe(hue);
  expect(pressed.look).toEqual(await look(draft(page)));
  expect(Math.abs(pressed.time.x - time.x), "the time, from the left").toBeLessThan(1.5);
  expect(Math.abs(pressed.time.y - time.y), "the time, from the top").toBeLessThan(1.5);
  expect(await moves(draft(page)), "no movement with reduced motion").toEqual([]);
});

test("a new event opens from the line down, and goes on from there when the button comes up", { tag: "@gate" }, async ({ page }) => {
  await open(page, "no-preference");
  await page.mouse.down();
  await expect(range(page)).toHaveText("10:15 – 11:15");
  const [press] = await moves(range(page));
  expect(await page.locator('.calendar-hours-day[data-calendar-date="2026-11-05"] [data-hour="10"]').evaluate((el) => getComputedStyle(el).backgroundImage), "no circle of a button over the whole hour").toBe("none");
  expect(press.hidden, "at first only the line shows").toBeCloseTo(press.height, 0);
  // A press that is held has opened all of it: then only the name and the buttons come in.
  await expect.poll(() => moves(range(page))).toEqual([]);
  await page.mouse.up();
  await expect(page.getByLabel("Event name")).toBeFocused();
  expect((await moves(draft(page))).map((move) => move.on)).toEqual(["INPUT", "week-board-create-actions"]);
  await expect.poll(() => moves(draft(page))).toEqual([]);
  await page.keyboard.press("Escape");
  // A quick click goes on from the part that shows, and a short event opens as far as its form goes.
  const at = await page.locator('.calendar-hours-day[data-calendar-date="2026-11-06"] [data-hour="10"]').boundingBox();
  await page.mouse.click(at.x + at.width / 2, at.y + 1);
  const [click] = await moves(draft(page));
  expect(click.on).toBe("calendar-week-draft");
  expect(click.hidden).toBeGreaterThan(0);
  await expect(page.getByLabel("Event name")).toBeFocused();
  await page.keyboard.type("Compost talk");
  await page.keyboard.press("Enter");
  await expect(page.locator(".calendar-timed-card", { hasText: "Compost talk" })).toBeVisible();
});

onDevices(["phone"], () => test("a held finger shows the whole time of the range in a narrow day", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the touches come from Chromium's DevTools");
  const project = await app.store.createProject({ title: "New event by touch" });
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await expect.poll(() => page.locator(".calendar-hours-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const slot = await page.locator('.calendar-hours-day[data-calendar-date="2026-11-03"] [data-hour="9"]').boundingBox(), touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: slot.x + slot.width / 2, y: slot.y + 4 }] });
  await expect(range(page)).toHaveText("09:00 – 10:00");
  const room = await range(page).evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const t = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return [b.right - t.right, b.bottom - t.bottom]; });
  expect(Math.min(...room), "nothing of the time is cut").toBeGreaterThan(-1);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(draft(page)).toBeVisible();
}));
