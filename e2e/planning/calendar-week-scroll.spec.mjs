// Owner request, 1 January 2027: "In this view I want to be able to scroll the week left to right." Week
// scrolls sideways through the days and does not stop at Sunday. The hours stay on the left, the day names
// and the all-day strip move with the days, and the period, the arrows and Today follow the days in view.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp();
const grid = (page) => page.locator(".calendar-hours-scroll");
const heading = (page) => page.locator(".planning-period h2");
const LIVE = ".calendar-hours-day:not([inert])";
const shown = (page) => page.locator(LIVE).evaluateAll((els) => els.map((el) => el.dataset.calendarDate));
const day = (page, date) => page.locator(`.calendar-hours-day[data-calendar-date="${date}"]`);
// From the hours to a day. A day with the focus stays live out of view, so there `aligned` can't tell.
const gap = (page, date) => day(page, date).evaluate((el) => Math.round(Math.abs(el.getBoundingClientRect().left - document.querySelector(".calendar-hour-labels").getBoundingClientRect().right)));
const closeOptions = async (page) => { if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click(); };
async function open(page, seed = async () => ({}), count = 7) {
  const project = await app.store.createProject({ title: "Sideways" });
  const cards = await seed((title, more) => app.store.createTask(project.id, { title, ...more }));
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  await (await reveal(page.locator("#calendar-days"))).selectOption(String(count));
  await closeOptions(page);
  await expect.poll(() => grid(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const saved = async (card) => (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id);
  return { project, cards, saved };
}
// One step for the whole way, as one swipe.
async function swipe(page, days) {
  const box = await grid(page).boundingBox(), width = (await page.locator(LIVE).first().boundingBox()).width;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(days * width, 0);
}
// The days in view stand under their names, right of the hours, and the first one starts at the hours' edge.
const aligned = (page) => page.evaluate((live) => {
  const box = (el) => el.getBoundingClientRect(), days = [...document.querySelectorAll(live)], names = [...document.querySelectorAll(".calendar-all-day .calendar-day:not([inert])")];
  const hours = box(document.querySelector(".calendar-hour-labels")), frame = box(document.querySelector(".calendar-hours-scroll"));
  return Math.abs(hours.left - frame.left) < 1 && Math.abs(box(days[0]).left - hours.right) < 1.5 && names.length === days.length
    && names.every((el, i) => el.dataset.calendarDate === days[i].dataset.calendarDate && Math.abs(box(el).left - box(days[i]).left) < 1);
}, LIVE);

test("a sideways swipe goes past Sunday, and the hours, the day names and the period stay right", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  const top = await grid(page).evaluate((el) => el.scrollTop);
  await swipe(page, 3);
  await expect(heading(page)).toHaveText("5 Nov – 11 Nov 2026");
  await expect.poll(() => shown(page)).toEqual(["2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11"]);
  await expect.poll(() => aligned(page)).toBe(true);
  await expect(day(page, "2026-11-08")).toHaveClass(/weekend/);
  expect(await grid(page).evaluate((el) => el.scrollTop), "the hours do not move").toBe(top);
  await swipe(page, -5);
  await expect(heading(page)).toHaveText("31 Oct – 6 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

test("the days go on for weeks in both directions, with their cards", async ({ page }) => {
  await open(page, async (add) => ({
    late: await add("Bulb planting", { start: "2026-12-09", due: "2026-12-09", start_time: "09:00", due_time: "10:00" }),
    early: await add("Roof check", { start: "2026-09-30", due: "2026-09-30", start_time: "09:00", due_time: "10:00" }),
  }));
  for (const week of ["9 Nov – 15 Nov", "16 Nov – 22 Nov", "23 Nov – 29 Nov", "30 Nov – 6 Dec", "7 Dec – 13 Dec"]) {
    await swipe(page, 7);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => aligned(page)).toBe(true);
  }
  await expect(page.locator(".calendar-timed-card", { hasText: "Bulb planting" })).toBeInViewport();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  for (const week of ["26 Oct – 1 Nov", "19 Oct – 25 Oct", "12 Oct – 18 Oct", "5 Oct – 11 Oct", "28 Sept – 4 Oct"]) {
    await swipe(page, -7);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => aligned(page)).toBe(true);
  }
  await expect(page.locator(".calendar-timed-card", { hasText: "Roof check" })).toBeInViewport();
  await expect.poll(() => aligned(page)).toBe(true);
});

test("the arrows go on from the days in view, Today goes back, and the line of the present time is on today", async ({ page }) => {
  await open(page);
  const now = page.locator(`${LIVE} [data-calendar-now]`);
  await expect(now).toHaveCount(1);
  await swipe(page, 2);
  await expect(heading(page)).toHaveText("4 Nov – 10 Nov 2026");
  await expect(now).toHaveCount(1);
  await page.getByRole("button", { name: "Next period", exact: true }).click();
  await expect(heading(page)).toHaveText("11 Nov – 17 Nov 2026");
  await expect(now).toHaveCount(0);
  await expect.poll(() => aligned(page)).toBe(true);
  await page.getByRole("button", { name: "Previous period", exact: true }).click();
  await expect(heading(page)).toHaveText("4 Nov – 10 Nov 2026");
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await expect(now).toHaveCount(1);
  await expect(now.locator("..")).toHaveAttribute("data-calendar-date", "2026-11-04");
});

test("the days in view stay after a new card draws the week again", async ({ page }) => {
  const { project } = await open(page);
  await swipe(page, 5);
  await expect(heading(page)).toHaveText("7 Nov – 13 Nov 2026");
  await day(page, "2026-11-12").locator('[data-hour="9"]').click();
  await page.getByLabel("Event name").fill("Compost talk");
  await page.getByLabel("Event name").press("Enter");
  await expect(page.locator(".calendar-timed-card", { hasText: "Compost talk" })).toBeVisible();
  await expect(page.locator(".calendar-week-draft")).toHaveCount(0);
  await expect(heading(page)).toHaveText("7 Nov – 13 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  expect((await app.store.snapshot(project.id)).tasks[0].due).toBe("2026-11-12");
});

test("1, 3 and 5 days scroll too, and Monday to Friday leaves out the weekend", async ({ page }) => {
  await open(page, undefined, 3);
  await expect.poll(() => shown(page)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06"]);
  await swipe(page, 2);
  await expect.poll(() => shown(page)).toEqual(["2026-11-06", "2026-11-07", "2026-11-08"]);
  await page.locator("#calendar-days").selectOption("1");
  await expect.poll(() => shown(page)).toEqual(["2026-11-06"]);
  await swipe(page, 1);
  await expect(heading(page)).toHaveText("7 Nov 2026");
  await page.locator("#calendar-days").selectOption("5");
  await expect.poll(() => shown(page), "the work week of that day").toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]);
  await swipe(page, 2);
  await expect.poll(() => shown(page)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09", "2026-11-10"]);
  await expect(heading(page)).toHaveText("4 Nov – 10 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

for (const motion of ["reduce", "no-preference"]) test(`Shift and a notch of the wheel go one day on, also with one wide day (motion: ${motion})`, { tag: "@gate" }, async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: motion });
  const notch = async (times, by) => {
    const box = await grid(page).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down("Shift");
    for (let i = 0; i < times; i++) await page.mouse.wheel(0, by);
    await page.keyboard.up("Shift");
  };
  const hour = () => page.locator(LIVE).first().evaluate((el) => el.getBoundingClientRect().height);
  const before = await hour(), top = await grid(page).evaluate((el) => el.scrollTop);
  await notch(1, 120);
  await expect(heading(page)).toHaveText("3 Nov – 9 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await notch(3, 120);
  await expect(heading(page), "three quick notches are three days").toHaveText("6 Nov – 12 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  expect(await hour(), "the hours keep their height").toBe(before);
  expect(await grid(page).evaluate((el) => el.scrollTop)).toBe(top);
  await page.locator("#calendar-days").selectOption("1");
  await expect(heading(page)).toHaveText("6 Nov 2026");
  await notch(1, -120);
  await expect(heading(page)).toHaveText("5 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await notch(1, 80); // a notch on a page at 150% zoom
  await expect(heading(page)).toHaveText("6 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await notch(8, 15); // a notch of a wheel that sends it in small parts
  await expect(heading(page)).toHaveText("7 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await expect(heading(page), "one day, not two").toHaveText("7 Nov 2026");
});

test("the arrow keys go on through the days from a card of the strip, and from an hour that left the grid", async ({ page }) => {
  const { cards } = await open(page, async (add) => {
    await add("Long project", { start: "2026-11-03", due: "2026-11-20" });
    for (const title of ["Seed tray", "Water tank"]) await add(title, { due: "2026-11-03" });
    return { last: await add("Tool shed", { due: "2026-11-03" }) };
  });
  const first = async () => (await shown(page))[0], right = async (date) => { await page.keyboard.press("ArrowRight"); await expect.poll(first).toBe(date); await expect.poll(() => gap(page, date)).toBeLessThan(2); };
  await page.locator(`.calendar-all-day .calendar-task[data-id="${cards.last.id}"] .calendar-card-title`).focus();
  for (const date of ["03", "04", "05", "06", "07"]) await right(`2026-11-${date}`);
  await day(page, "2026-11-09").locator('[data-hour="9"]').focus();
  for (const [week, date, end] of [["21 Nov – 27 Nov", "2026-11-21", "2026-12-18"], ["5 Dec – 11 Dec", "2026-12-05", "2027-01-01"]]) {
    await swipe(page, 14);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => page.locator(".calendar-hours-day").last().getAttribute("data-calendar-date"), "more days came").toBe(end);
    await expect.poll(() => gap(page, date)).toBeLessThan(2);
  }
  await expect(day(page, "2026-11-09"), "the hour with the focus is no longer there").toHaveCount(0);
  await right("2026-12-06");
});

test("more days do not move the focus from Cancel to Save of a new all-day event", async ({ page }) => {
  await open(page);
  await page.locator('.calendar-all-day .calendar-day[data-calendar-date="2026-11-03"] > button').first().click();
  await page.getByLabel("Event name").fill("Compost talk");
  const cancel = page.locator("[data-calendar-create-cancel]");
  await cancel.focus();
  await swipe(page, 8);
  await expect.poll(() => page.locator(".calendar-hours-day").last().getAttribute("data-calendar-date"), "more days came").toBe("2026-12-07");
  await expect(cancel).toBeFocused();
});

// The place of the days, in days from the first one drawn.
const place = (page) => grid(page).evaluate((el) => el.scrollLeft / el.querySelector(".calendar-hours-day").getBoundingClientRect().width);

test("turns of the wheel that follow each other are one movement, which does not stop between them", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => aligned(page)).toBe(true);
  await page.clock.pauseAt(new Date("2026-11-04T12:00:01"));
  const places = [await place(page)];
  for (let turn = 0; turn < 5; turn++) {
    await grid(page).evaluate((el) => el.dispatchEvent(new WheelEvent("wheel", { shiftKey: true, deltaY: 120, bubbles: true, cancelable: true })));
    for (let frame = 0; frame < 9; frame++) { await page.clock.runFor(16); places.push(await place(page)); }
  }
  const steps = places.slice(1).map((at, i) => at - places[i]);
  expect(Math.min(...steps), "no step back").toBeGreaterThanOrEqual(0);
  expect(Math.min(...steps.slice(6)), "after the start, the slowest frame and the fastest").toBeGreaterThan(Math.max(...steps) * .35);
  await page.clock.resume();
  await expect(heading(page)).toHaveText("7 Nov – 13 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

test("a swipe that ends between two days goes on to the next one, and never back", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => aligned(page)).toBe(true);
  await grid(page).evaluate((el) => { window.places = [el.scrollLeft]; el.addEventListener("scroll", () => window.places.push(el.scrollLeft)); });
  const back = () => page.evaluate(() => { const steps = window.places.slice(1).map((at, i) => at - window.places[i]); window.places = window.places.slice(-1); return [Math.max(0, -Math.min(...steps)), Math.max(0, ...steps)]; });
  await swipe(page, 2.4);
  await expect(heading(page)).toHaveText("5 Nov – 11 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  expect((await back())[0], "pixels to the left").toBeLessThan(1.5);
  await swipe(page, -1.3);
  await expect(heading(page)).toHaveText("3 Nov – 9 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  expect((await back())[1], "pixels to the right").toBeLessThan(1.5);
  // A scroll down that goes a little aside is not a swipe.
  const width = (await page.locator(LIVE).first().boundingBox()).width, top = await grid(page).evaluate((el) => el.scrollTop);
  await page.mouse.wheel(.3 * width, 300);
  await expect.poll(() => grid(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(top + 200);
  await expect.poll(() => aligned(page)).toBe(true);
  await expect(heading(page)).toHaveText("3 Nov – 9 Nov 2026");
});

test("with reduced motion no turn of the wheel is lost at the last day drawn", async ({ page }) => {
  await open(page);
  const turn = (by) => grid(page).evaluate((el, by) => { for (let i = 0; i < 30; i++) el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, shiftKey: true, deltaY: by })); }, by); // all before the next picture
  await turn(120);
  await expect(heading(page)).toHaveText("2 Dec – 8 Dec 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await turn(-120);
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

test("a scroll down at the end of the hours does not move the days", async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const box = await grid(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (const [end, down] of [["bottom", 40], ["top", -40]]) {
    await grid(page).evaluate((el, down) => { el.scrollTop = down > 0 ? el.scrollHeight : 0; }, down);
    for (let i = 0; i < 10; i++) await page.mouse.wheel(4, down);
    await expect.poll(async () => await place(page) % 1, `some way aside at the ${end}`).toBeGreaterThan(.1);
    await expect.poll(() => aligned(page)).toBe(true);
    await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  }
});

// Each step: a turn of the wheel in days aside and pixels down (Shift goes a day for each notch), how far the page
// scrolls for it, and the wait before it.
for (const [name, steps, days] of [
  ["a swipe keeps its direction when a busy browser starts its scroll late", [{ x: 1 }, { wait: 130, scroll: 1.3 }], "4 Nov – 10 Nov 2026"],
  ["a swipe soon after a scroll down goes on in its direction", [{ y: 400 }, { wait: 180, x: 1.34, scroll: 1.34 }], "4 Nov – 10 Nov 2026"],
  ["a swipe that turns back goes on in its last direction", [...Array(10).fill({ wait: 16, x: .3, scroll: .3 }), ...Array(10).fill({ wait: 16, x: -.13, scroll: -.13 })], "3 Nov – 9 Nov 2026"],
  ["an old swipe does not turn a later scroll", [{ x: -.01 }, { wait: 1100, scroll: .67 }], "3 Nov – 9 Nov 2026"],
  ["a scroll down that stops a movement does not lose its days", [{ shift: 3 }, { wait: 60, y: 40 }], "5 Nov – 11 Nov 2026"],
  ["a scroll down that stops a movement past the days drawn does not lose its days", [{ shift: 30 }, { wait: 40, y: 40 }], "2 Dec – 8 Dec 2026"],
  ["a scroll down and aside in a movement does not go back", [{ x: 1.34, scroll: 1.34 }, { wait: 110, x: 2, y: 700, scroll: 2 }], "6 Nov – 12 Nov 2026"],
]) test(name, async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await grid(page).evaluate(async (el, steps) => {
    const width = document.querySelector(".calendar-hours-day").getBoundingClientRect().width;
    const wheel = (more) => el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ...more }));
    for (const { wait = 0, x = 0, y = 0, shift = 0, scroll = 0 } of steps) {
      if (wait) await new Promise((done) => setTimeout(done, wait));
      for (let i = 0; i < shift; i++) wheel({ shiftKey: true, deltaY: 120 });
      if (x || y) wheel({ deltaX: x * width, deltaY: y });
      el.scrollTop += y; el.scrollLeft += scroll * width;
    }
  }, steps);
  await expect(heading(page)).toHaveText(days);
  await expect.poll(() => aligned(page)).toBe(true);
  await expect(heading(page)).toHaveText(days);
});

const turn = (page) => grid(page).evaluate((el) => el.dispatchEvent(new WheelEvent("wheel", { shiftKey: true, deltaY: 120, bubbles: true, cancelable: true })));
const pause = async (page) => { await page.emulateMedia({ reducedMotion: "no-preference" }); await page.clock.install({ time: new Date("2026-11-04T12:00:00") }); await page.clock.pauseAt(new Date("2026-11-04T12:00:05")); };
test("a slow frame in the movement loses no day, also when the all-day rows change", async ({ page }) => {
  await open(page, async (add) => { for (const title of ["Rent due", "Key handover", "Lamp oil"]) await add(title, { due: "2026-11-03" }); return {}; });
  await pause(page);
  const from = await place(page);
  for (let i = 0; i < 5; i++) await turn(page);
  for (let frame = 0; frame < 8; frame++) { await page.clock.runFor(16); await place(page); }
  expect(await place(page), "in the movement").toBeLessThan(from + 4.5);
  await page.clock.fastForward(120);
  await page.clock.resume();
  await expect(heading(page)).toHaveText("7 Nov – 13 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

test("a press on a day that goes out of view makes the event there, in view", async ({ page }) => {
  await open(page);
  await pause(page);
  const from = await place(page);
  await turn(page);
  for (let frame = 0; frame < 60 && await place(page) < from + .6; frame++) await page.clock.runFor(16);
  const slot = await day(page, "2026-11-02").locator('[data-hour="10"]').boundingBox(), hours = await page.locator(".calendar-hour-labels").boundingBox();
  await page.mouse.click((slot.x + slot.width + hours.x + hours.width) / 2, slot.y + 4);
  await page.clock.resume();
  await expect(page.getByLabel("Event name")).toBeFocused();
  await expect(page.locator('.calendar-hours-day[data-calendar-date="2026-11-02"] .calendar-week-draft')).toBeVisible();
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

test.describe("a narrow window", () => {
  const narrow = async (page) => { await page.setViewportSize({ width: 560, height: 800 }); await open(page); expect((await grid(page).boundingBox()).width).toBeLessThan(560); };
  test("the arrow keys go past the days drawn, also with reduced motion", async ({ page }) => {
    await narrow(page);
    await day(page, "2026-11-03").locator('[data-hour="9"]').focus();
    // Two frames for each press: a held key is slower than that.
    for (let i = 0; i < 40; i++) { await page.keyboard.press("ArrowRight"); await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
    await expect(heading(page)).toHaveText("12 Dec – 18 Dec 2026");
    await expect.poll(() => place(page).then((at) => Math.abs(at - Math.round(at)))).toBeLessThan(.02);
  });

  test("a press near the right edge in a movement opens the event in view", async ({ page }) => {
    await narrow(page);
    await pause(page);
    const slot = await day(page, "2026-11-06").locator('[data-hour="10"]').boundingBox();
    for (let i = 0; i < 3; i++) await grid(page).evaluate((el) => el.dispatchEvent(new WheelEvent("wheel", { shiftKey: true, deltaY: -120, bubbles: true, cancelable: true })));
    await page.clock.runFor(16);
    await page.mouse.click(slot.x + 20, slot.y + 4);
    await page.clock.resume();
    const name = page.getByLabel("Event name");
    await expect(name).toBeFocused();
    await expect.poll(() => page.locator(".calendar-week-draft").evaluate((el) => document.querySelector(".calendar-hours-scroll").getBoundingClientRect().right - el.getBoundingClientRect().left), "its day is in view").toBeGreaterThan(20);
    await expect.poll(async () => { const a = await name.boundingBox(), b = await grid(page).boundingBox(); return a.x + a.width <= b.x + b.width; }, "all of the name is in view").toBe(true);
  });
});

test("many quick turns of the wheel, and many presses of an arrow key, each go a day, past the days drawn", async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const box = await grid(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Shift");
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 120);
  await page.keyboard.up("Shift");
  await expect(heading(page)).toHaveText("2 Dec – 8 Dec 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await day(page, "2026-12-03").locator('[data-hour="9"]').focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowLeft");
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await page.locator("#calendar-days").selectOption("1");
  await expect(heading(page)).toHaveText("4 Nov 2026");
  await day(page, "2026-11-04").locator('[data-hour="9"]').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(heading(page)).toHaveText("7 Nov 2026");
});

test("the all-day strip is as high as the days in view need", { tag: "@gate" }, async ({ page }) => {
  await open(page, async (add) => { for (const title of ["Rent due", "Key handover", "Lamp oil"]) await add(title, { due: "2026-11-11" }); return {}; });
  const strip = () => page.locator(".calendar-all-day").evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).getPropertyValue("--control-height"))));
  await expect.poll(strip, "one row of names, no cards").toBe(1);
  await swipe(page, 4);
  await expect(heading(page)).toHaveText("6 Nov – 12 Nov 2026");
  await expect.poll(strip, "and the three cards of Wednesday").toBe(4);
  await expect(page.locator(".calendar-all-day .calendar-task", { hasText: "Lamp oil" })).toBeInViewport({ ratio: 0.9 });
  await swipe(page, -4);
  await expect.poll(strip).toBe(1);
});

test("the title of a long all-day card stays beside the hours while its start is out of view", { tag: "@gate" }, async ({ page }) => {
  await open(page, async (add) => { await add("Open garden", { start: "2026-11-05", due: "2026-11-13" }); return {}; });
  // Where the text of the title starts, from the edge of the hours, and the same for the card.
  const place = () => page.evaluate(() => {
    const card = document.querySelector(".calendar-all-day .calendar-task"), range = document.createRange(), edge = document.querySelector(".calendar-hour-labels").getBoundingClientRect().right;
    range.selectNodeContents(card.querySelector(".calendar-card-title"));
    return { card: Math.round(card.getBoundingClientRect().left - edge), text: Math.round(range.getBoundingClientRect().left - edge) };
  });
  const whole = await place(), inset = whole.text - whole.card; // and a card stands 2 or 3 px inside its day
  await page.getByRole("button", { name: "Next period", exact: true }).click();
  await expect(heading(page)).toHaveText("9 Nov – 15 Nov 2026");
  await expect.poll(async () => (await place()).text).toBeGreaterThanOrEqual(0);
  expect((await place()).text, "as near to the hours as to its own start").toBeLessThanOrEqual(inset + 4);
  await swipe(page, 2);
  await expect(heading(page)).toHaveText("11 Nov – 17 Nov 2026");
  await expect.poll(async () => { const { text } = await place(); return text >= 0 && text <= inset + 4; }).toBe(true);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect.poll(place, "and goes back with its start").toEqual(whole);
});

test("the days out of view take no focus, and an arrow key goes one day on", async ({ page }) => {
  await open(page);
  await page.locator(".calendar-scroll").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute("data-date", "2026-11-02");
  await page.locator(`${LIVE} [data-hour="9"]`).first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(heading(page)).toHaveText("3 Nov – 9 Nov 2026");
});

test("a card held at the right edge goes to the next week, and a grip at that edge stays there", async ({ page }) => {
  const { cards, saved } = await open(page, async (add) => ({
    move: await add("Hedge plan", { start: "2026-11-06", due: "2026-11-06", start_time: "09:00", due_time: "10:00" }),
    edge: await add("Lamp check", { start: "2026-11-08", due: "2026-11-08", start_time: "09:00", due_time: "10:00" }),
  }));
  const card = (one) => page.locator(`.calendar-timed-card[data-id="${one.id}"]`), frame = await grid(page).boundingBox();
  await card(cards.edge).hover();
  const grip = await card(cards.edge).locator('[data-calendar-time-end="due"]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 64, { steps: 8 });
  await expect(page.locator(".calendar-drag-preview")).toContainText("09:00 – 11:00");
  await page.mouse.up();
  await expect.poll(async () => (await saved(cards.edge)).due_time).toBe("11:00");
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  const b = await card(cards.move).boundingBox();
  await page.mouse.move(b.x + 40, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width - 10, b.y + 20, { steps: 8 });
  await expect(day(page, "2026-11-11")).toBeInViewport({ timeout: 8000 });
  const target = await day(page, "2026-11-11").boundingBox();
  await page.mouse.move(target.x + 20, b.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await saved(cards.move)).start > "2026-11-09").toBe(true);
  await expect.poll(() => aligned(page), "the week settles on a day after the drop").toBe(true);
});

// The strip's height in rows, the names included.
const rows = (page) => page.locator(".calendar-all-day").evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).getPropertyValue("--control-height"))));

test("after a swipe, a card dragged onto the day names shows its place on the day under the pointer", async ({ page }) => {
  const { cards, saved } = await open(page, async (add) => ({ card: await add("Gate paint", {}) }));
  await swipe(page, 5);
  await expect(heading(page)).toHaveText("7 Nov – 13 Nov 2026");
  await page.locator("[data-calendar-unscheduled]").click();
  const grip = await page.locator(".calendar-unscheduled:popover-open .calendar-move").boundingBox(), name = await page.locator('.calendar-all-day .calendar-day[data-calendar-date="2026-11-10"]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 12, grip.y + grip.height / 2);
  await page.mouse.move(name.x + name.width / 2, name.y + name.height / 2, { steps: 6 });
  const place = await page.locator(".calendar-all-day .calendar-placement").boundingBox();
  expect(Math.abs(place.x - name.x)).toBeLessThan(6);
  await page.mouse.up();
  await expect.poll(async () => (await saved(cards.card)).due).toBe("2026-11-10");
});

test("cards of other weeks leave no empty rows in the all-day strip, after a swipe too", async ({ page }) => {
  await open(page, async (add) => {
    for (let i = 1; i <= 6; i++) await add(`Seed tray ${i}`, { due: "2026-11-14" });
    await add("Long project", { start: "2026-11-03", due: "2026-11-20" });
    return {};
  });
  const long = page.locator(".calendar-all-day .calendar-task", { hasText: "Long project" });
  await expect.poll(() => rows(page), "the names and one card").toBe(2);
  await expect(long).toBeInViewport({ ratio: 0.3 });
  await page.getByRole("button", { name: "Next period", exact: true }).click();
  await expect(heading(page)).toHaveText("9 Nov – 15 Nov 2026");
  await expect.poll(() => rows(page)).toBe(8);
  await swipe(page, -5);
  await expect(heading(page)).toHaveText("4 Nov – 10 Nov 2026");
  await expect.poll(() => rows(page)).toBe(2);
  await expect(long, "7 of its 18 days, at full height").toBeInViewport({ ratio: 0.38 });
});

test("a card that began before the days in view keeps the focus through a redraw and its date editor", async ({ page }) => {
  const { project, cards } = await open(page, async (add) => ({ night: await add("Frost watch", { start: "2026-11-01", due: "2026-11-02", start_time: "22:00", due_time: "11:00" }) }));
  const part = page.locator(`${LIVE} .calendar-timed-card[data-id="${cards.night.id}"]`), title = part.locator(".calendar-card-title");
  await expect(part).toHaveCount(1);
  await title.focus();
  await app.store.createTask(project.id, { title: "From another person", start: "2026-11-05", due: "2026-11-05", start_time: "09:00", due_time: "10:00" });
  await expect(page.locator(".calendar-timed-card", { hasText: "From another person" })).toBeVisible();
  await expect(title).toBeFocused();
  await part.hover();
  await part.locator('[data-calendar-time-end="due"]').click();
  const editor = page.locator(":popover-open").filter({ has: page.locator('input[type="date"], .date-picker, form') }).last(), card = await part.boundingBox();
  await expect(editor).toBeVisible();
  const box = await editor.boundingBox();
  expect(box.x, "beside the card").toBeLessThan(card.x + card.width + 20);
  expect(box.x + box.width, "beside the card").toBeGreaterThan(card.x);
  expect(box.y).toBeLessThan(card.y + card.height + 20);
  await page.keyboard.press("Escape");
  await expect(title).toBeFocused();
});

test("a new event whose day is out of view keeps its name, does not stop the swipe, and leaves the focus on the calendar", async ({ page }) => {
  const { project } = await open(page);
  await day(page, "2026-11-03").locator('[data-hour="9"]').click();
  await page.getByLabel("Event name").fill("Compost talk");
  for (const [week, first] of [["9 Nov – 15 Nov", "2026-11-09"], ["16 Nov – 22 Nov", "2026-11-16"]]) {
    await swipe(page, 7);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => gap(page, first)).toBeLessThan(2);
  }
  await expect.poll(() => page.locator(".calendar-hours-day").last().getAttribute("data-calendar-date"), "more days came").toBe("2026-12-13");
  await expect(page.getByLabel("Event name")).toHaveValue("Compost talk");
  await page.getByLabel("Event name").press("Enter");
  await expect.poll(async () => (await app.store.snapshot(project.id)).tasks[0]?.due).toBe("2026-11-03");
  await expect(page.locator(".calendar-scroll")).toBeFocused();
  await expect(heading(page)).toHaveText("16 Nov – 22 Nov 2026");
});

test("a press on an all-day card right after a swipe keeps hold of that card", async ({ page }) => {
  const { cards } = await open(page, async (add) => ({ card: await add("Rent due", { due: "2026-11-12" }) }));
  await expect.poll(() => aligned(page)).toBe(true);
  await page.clock.pauseAt(new Date("2026-11-04T12:00:01"));
  await swipe(page, 8);
  await expect.poll(() => grid(page).evaluate((el) => el.scrollLeft / el.querySelector(".calendar-hours-day").getBoundingClientRect().width)).toBeCloseTo(29, 1);
  await page.clock.runFor(40);
  await expect(heading(page)).toHaveText("10 Nov – 16 Nov 2026");
  // The press comes before the swipe counts as settled, which draws the strip again.
  const bar = page.locator(`.calendar-all-day .calendar-task[data-id="${cards.card.id}"]`), name = await page.locator('.calendar-all-day .calendar-day[data-calendar-date="2026-11-12"]').boundingBox();
  await bar.locator(".calendar-card-title").dispatchEvent("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientX: name.x + 40, clientY: name.y + 40, bubbles: true, isPrimary: true });
  await page.clock.runFor(400);
  expect(await bar.evaluate((el) => el.classList.contains("calendar-armed")), "the pressed card is still on the page").toBe(true);
});

// The strip shows a part of many cards. Its full height counted, so the hours went to the top (found 2 January 2027).
test("the hours stay where they are when a day with many all-day cards leaves the view", async ({ page }) => {
  await open(page, async (add) => { for (let i = 0; i < 24; i++) await add(`Bed ${i}`, { due: "2026-11-02" }); });
  const ten = page.locator(".calendar-hour-labels > :nth-child(13)"), strip = page.locator(".calendar-all-day-scroll");
  const [{ y }, { height }] = await Promise.all([ten.boundingBox(), strip.boundingBox()]);
  await swipe(page, 3);
  await expect.poll(async () => (await strip.boundingBox()).height).toBeLessThan(height - 40);
  await expect.poll(async () => Math.abs((await ten.boundingBox()).y - y)).toBeLessThan(2);
});

onDevices(["ipad", "phone"], () => test("a finger swipes through the days, also from a card, and the card stays where it is", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
  const { cards, saved } = await open(page, async (add) => ({ card: await add("Pond survey", { start: "2026-11-04", due: "2026-11-04", start_time: "09:00", due_time: "11:00" }) }));
  const cdp = await page.context().newCDPSession(page);
  const from = await page.locator(`.calendar-timed-card[data-id="${cards.card.id}"]`).boundingBox(), x = from.x + from.width / 2, y = from.y + from.height / 2;
  const width = (await page.locator(LIVE).first().boundingBox()).width;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - (width + 20) * i / 10, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(heading(page)).not.toHaveText("2 Nov – 8 Nov 2026");
  await expect.poll(() => aligned(page), "it settles on a day").toBe(true);
  await expect(page.locator(".calendar-drag-preview, #task-form, .calendar-week-draft")).toHaveCount(0);
  expect((await saved(cards.card)).start).toBe("2026-11-04");
}));
