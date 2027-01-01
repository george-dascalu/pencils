// A new event of Week is one thing from the line to the card (F0.24-78): one colour, one place for the time, and it
// opens downwards from the line. Before, a green line became a green box, and that became a blue form.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async () => ({}));

const line = (page) => page.locator(".calendar-quarter-line"), range = (page) => page.locator(".calendar-time-selection"), draft = (page) => page.locator(".calendar-week-draft"), form = (page) => draft(page).locator("form");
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
  expect(pressed.look).toEqual(await look(form(page)));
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

// The new event was two boxes until F0.24-93: a form with its own line lay on the range, and the name and the time
// jumped to other places at the save.
const box = (el) => el.evaluate((node) => { const b = node.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); });
// Where the text of a field or an element starts, and the middle of its line.
const starts = (el) => el.evaluate((node) => {
  const css = getComputedStyle(node), b = node.getBoundingClientRect(), edge = (name) => parseFloat(css[`padding${name}`]) + parseFloat(css[`border${name}Width`]);
  if (node.matches("input")) return { x: b.left + edge("Left"), y: (b.top + edge("Top") + b.bottom - edge("Bottom")) / 2, size: css.fontSize, weight: css.fontWeight };
  const r = document.createRange(); r.selectNodeContents(node); const t = r.getBoundingClientRect();
  return { x: t.left, y: t.top + t.height / 2, size: css.fontSize, weight: css.fontWeight };
});
async function drag(page, hours) {
  const day = '.calendar-hours-day[data-calendar-date="2026-11-05"]', from = await page.locator(`${day} [data-hour="10"]`).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height * hours - 2, { steps: 6 });
  await page.mouse.up();
  await expect(draft(page)).toBeVisible();
}
for (const [name, hours] of [["an hour", 1], ["three hours", 3]]) test(`a new event of ${name} is one box, and its name and time stay in their places at the save`, { tag: "@gate" }, async ({ page }) => {
  await open(page);
  await drag(page, hours);
  expect(await box(form(page)), "the form fills the event").toEqual(await box(draft(page)));
  await expect(draft(page), "only the form is drawn").toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(draft(page)).toHaveCSS("box-shadow", "none");
  await expect(page.getByLabel("Event name"), "no band behind the name").toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const save = page.getByRole("button", { name: "Save event" }), cancel = page.getByRole("button", { name: "Cancel event" });
  const [edge, last] = [await box(form(page)), await box(cancel)];
  expect(Math.max(edge[2] - last[2], edge[3] - last[3]), "the buttons are at the bottom right").toBeLessThanOrEqual(4);
  await page.keyboard.type("Compost talk");
  await expect(save, "a quiet tick, not a filled square").toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const before = { name: await starts(page.getByLabel("Event name")), time: await starts(draft(page).locator(".calendar-event-time")), fill: await form(page).evaluate((el) => getComputedStyle(el).backgroundColor) };
  await page.keyboard.press("Enter");
  const card = page.locator(".calendar-timed-card", { hasText: "Compost talk" });
  await expect(card).toBeVisible();
  if (hours === 3) await expect(card.locator(".calendar-event-fields"), "a tall event shows its fields").toBeVisible();
  await page.evaluate(() => document.activeElement.blur());
  await page.mouse.move(4, 4);
  const after = { name: await starts(card.locator("strong")), time: await starts(card.locator(".calendar-event-time")), fill: await card.locator(".calendar-card-title").evaluate((el) => getComputedStyle(el).backgroundColor) };
  for (const part of ["name", "time"]) {
    expect(Math.abs(before[part].x - after[part].x), `the ${part}, from the left`).toBeLessThan(1.5);
    expect(Math.abs(before[part].y - after[part].y), `the ${part}, from the top`).toBeLessThan(1.5);
    expect([before[part].size, before[part].weight], `the letters of the ${part}`).toEqual([after[part].size, after[part].weight]);
  }
  expect(before.fill, "one fill before and after").toBe(after.fill);
});

test("a new event of half an hour covers its range and has room for its time and its buttons", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  const slot = await page.locator('.calendar-hours-day[data-calendar-date="2026-11-05"] [data-hour="10"]').boundingBox();
  await page.mouse.move(slot.x + slot.width / 2, slot.y + 1);
  await page.mouse.down();
  await page.mouse.move(slot.x + slot.width / 2, slot.y + slot.height / 2 - 4, { steps: 4 });
  await page.mouse.up();
  await expect(draft(page)).toContainText("10:00 – 10:30");
  const [range, shown, time, save] = [await box(draft(page)), await box(form(page)), await box(draft(page).locator(".calendar-event-time")), await box(page.getByRole("button", { name: "Save event" }))];
  expect(shown.slice(0, 3)).toEqual(range.slice(0, 3));
  expect(shown[3]).toBeGreaterThan(range[3]);
  expect(time[2], "the time does not go under the buttons").toBeLessThanOrEqual(save[0]);
  expect(save[3]).toBeLessThanOrEqual(shown[3]);
});

test("the buttons of a long new event stay in view while the hours scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await open(page);
  await drag(page, 4);
  const scroll = page.locator(".calendar-hours-scroll"), save = page.getByRole("button", { name: "Save event" });
  await scroll.evaluate((el) => { el.scrollTop -= el.getBoundingClientRect().bottom - 120 - document.querySelector(".calendar-week-draft").getBoundingClientRect().top; });
  const end = await scroll.evaluate((el) => el.getBoundingClientRect().bottom);
  expect((await box(draft(page)))[3], "the end of the event is out of view").toBeGreaterThan(end);
  await expect(save).toBeInViewport({ ratio: 1 });
  expect((await box(save))[3]).toBeLessThanOrEqual(Math.round(end));
});

onDevices(["phone"], () => test("a held finger shows the whole time of the range in a narrow day", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the touches come from Chromium's DevTools");
  const project = await app.store.createProject({ title: "New event by touch" });
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  await expect.poll(() => page.locator(".calendar-hours-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const slot = await page.locator('.calendar-hours-day[data-calendar-date="2026-11-03"] [data-hour="9"]').boundingBox(), touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: slot.x + slot.width / 2, y: slot.y + 4 }] });
  await expect(range(page)).toHaveText("09:00 – 10:00");
  const room = await range(page).evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const t = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return [b.right - t.right, b.bottom - t.bottom]; });
  expect(Math.min(...room), "nothing of the time is cut").toBeGreaterThan(-1);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(draft(page)).toBeVisible();
}));
