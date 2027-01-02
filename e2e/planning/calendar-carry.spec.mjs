// Owner choice, 2 January 2027 (F0.25-29): "Dragging & dropping a card feels unintuitive in the Week view". The card itself
// moves, in steps: one picture of it, an outline at its old place, and its new time above it and at the left. Its day is the
// one under its middle. At an edge the days wait and then move slowly. After the release nothing jumps, and there is Undo.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp();
const DAY = (date) => `.calendar-hours-day[data-calendar-date="${date}"]`;
async function open(page, seed) {
  const project = await app.store.createProject({ title: "Carry" }), cards = {};
  for (const [name, title, start, from, to, due = start] of seed) cards[name] = await app.store.createTask(project.id, { title, start, due, start_time: from ?? null, due_time: to ?? null });
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await expect.poll(() => page.locator(".calendar-hours-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const at = (card) => page.locator(`:is(.calendar-timed-card, .calendar-task)[data-id="${card.id}"]`);
  const saved = async (card) => { const t = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id); return [t.start, t.start_time, t.due, t.due_time]; };
  return { cards, at, saved, project };
}
const SURVEY = ["long", "Pond survey", "2026-11-03", "09:00", "11:00"];
const carried = (page) => page.locator(".calendar-carried"), label = (page) => page.locator(".calendar-drag-hint"), mark = (page) => page.locator(".calendar-hour-mark");
const copy = (page) => page.locator(".calendar-drag-preview .drag-ghost");
// Presses the card at this place of it, and moves from there.
async function press(page, card, x = 40, y = 30) {
  const b = await card.boundingBox();
  await page.mouse.move(b.x + x, b.y + y);
  await page.mouse.down();
  return { b, to: (dx, dy, steps = 6) => page.mouse.move(b.x + x + dx, b.y + y + dy, { steps }) };
}
test.afterEach(({ page }) => page.mouse.up().catch(() => {}));

test("the card itself goes from place to place, and its old place is an outline", { tag: "@gate" }, async ({ page }) => {
  const { cards, at, saved } = await open(page, [SURVEY]);
  const fill = await at(cards.long).locator(".calendar-card-title").evaluate((el) => getComputedStyle(el).backgroundColor);
  const { to } = await press(page, at(cards.long));
  const column = await page.locator(DAY("2026-11-04")).boundingBox();
  await to(column.width, 37);
  await expect(carried(page)).toHaveCount(1);
  const own = await carried(page).boundingBox();
  expect(Math.abs(own.x - column.x), "in its day").toBeLessThan(3);
  expect(Math.abs(own.width - column.width), "as wide as the day").toBeLessThan(5);
  expect(own.y - column.y, "at 09:30, not between two places").toBeCloseTo(column.height * 570 / 1440, 0);
  await expect(carried(page).locator(".calendar-card-title")).toHaveCSS("background-color", fill);
  await expect(carried(page)).toHaveCSS("opacity", "1");
  await expect(carried(page).locator(".calendar-event-time")).toHaveText("09:30 – 11:30");
  await expect(copy(page), "no second picture of the card").toBeHidden();
  await expect(page.locator(".calendar-placement")).toHaveCount(0);
  // The old place.
  const title = at(cards.long).locator(".calendar-card-title");
  await expect(title).toHaveCSS("border-top-style", "dashed");
  await expect(title.locator("strong")).toHaveCSS("opacity", "0");
  await expect(title).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // The time, above the card and at the left.
  await expect(label(page)).toHaveText(/Wed.* · 09:30 – 11:30$/);
  const tip = await label(page).boundingBox();
  expect(own.y - tip.y - tip.height).toBeGreaterThanOrEqual(0);
  expect(own.y - tip.y - tip.height).toBeLessThan(12);
  await expect(mark(page)).toHaveText("09:30");
  const left = await mark(page).boundingBox(), hours = await page.locator(".calendar-hour-labels").boundingBox();
  expect(left.y - own.y, "at the line of the start, as the hours").toBeCloseTo(2, 0);
  expect(left.x + left.width).toBeLessThanOrEqual(hours.x + hours.width + 1);
  await page.mouse.up();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-04", "09:30", "2026-11-04", "11:30"]);
  await expect(page.locator(".calendar-carried, .calendar-origin, .calendar-hour-mark, .calendar-drag-preview")).toHaveCount(0);
});

test("the day is the one under the middle of the card, wherever a person holds it", async ({ page }) => {
  const { cards, at } = await open(page, [SURVEY]);
  const width = (await page.locator(DAY("2026-11-04")).boundingBox()).width, day = () => carried(page).evaluate((el) => el.closest("[data-calendar-date]").dataset.calendarDate);
  for (const hold of [6, width - 14]) {
    const { to } = await press(page, at(cards.long), hold, 60);
    for (const [part, want] of [[.42, "2026-11-03"], [.58, "2026-11-04"], [-.42, "2026-11-03"], [-.58, "2026-11-02"]]) {
      await to(width * part, 0);
      await expect.poll(day, `held at ${Math.round(hold)}, moved ${part} of a day`).toBe(want);
    }
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(carried(page)).toHaveCount(0);
  }
});

test("a small slip opens the card, and a move to the side keeps the minutes", async ({ page }) => {
  const { cards, at, saved } = await open(page, [["odd", "Ten past", "2026-11-03", "09:10", "10:10"]]);
  const first = await press(page, at(cards.odd));
  await first.to(0, 9, 3);
  await expect(carried(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator("#task-form [name=title]")).toHaveValue("Ten past");
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-form")).toHaveCount(0);
  expect(await saved(cards.odd)).toEqual(["2026-11-03", "09:10", "2026-11-03", "10:10"]);
  const { to } = await press(page, at(cards.odd));
  await to((await page.locator(DAY("2026-11-04")).boundingBox()).width, 5);
  await expect(label(page)).toHaveText(/09:10 – 10:10$/);
  await page.mouse.up();
  await expect.poll(() => saved(cards.odd)).toEqual(["2026-11-04", "09:10", "2026-11-04", "10:10"]);
});

test("after the release the card is at its new place at once, also while the save is on its way, and Undo takes it back", async ({ page }) => {
  const { cards, at, saved } = await open(page, [SURVEY]);
  let answer;
  await page.route("**/tasks/**", async (route) => { if (route.request().method() === "PATCH") await new Promise((done) => { answer = done; }); await route.continue(); });
  // Each place that the page shows the card at from now on.
  const { to } = await press(page, at(cards.long));
  await to((await page.locator(DAY("2026-11-04")).boundingBox()).width, 64);
  await expect(label(page)).toHaveText(/10:00 – 12:00$/);
  await page.evaluate((id) => {
    window.places = new Set();
    requestAnimationFrame(function look() {
      for (const el of document.querySelectorAll(`.calendar-timed-card[data-id="${id}"]:not(.calendar-origin)`)) window.places.add(`${el.closest("[data-calendar-date]").dataset.calendarDate} ${el.querySelector(".calendar-event-time").textContent}`);
      requestAnimationFrame(look);
    });
  }, cards.long.id);
  await page.mouse.up();
  await expect(at(cards.long)).toContainText("10:00 – 12:00");
  await expect.poll(() => !!answer).toBe(true);
  answer();
  const message = page.locator(".toast", { hasText: "Pond survey" });
  await expect(message).toContainText("10:00 – 12:00");
  expect(await page.evaluate(() => [...window.places])).toEqual(["2026-11-04 10:00 – 12:00"]);
  await page.unroute("**/tasks/**");
  await message.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(at(cards.long)).toContainText("09:00 – 11:00");
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-03", "09:00", "2026-11-03", "11:00"]);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("the all-day row makes the card all-day, the hours give it a time, and each message has one Undo", { tag: "@gate" }, async ({ page }) => {
  const { cards, at, saved } = await open(page, [SURVEY, ["bar", "Open day", "2026-11-04"], ["other", "Rent", "2026-11-03"]]);
  const strip = await page.locator(".calendar-all-day").boundingBox();
  const first = await press(page, at(cards.long));
  await page.mouse.move(first.b.x + 40, strip.y + 10, { steps: 8 });
  await expect(page.locator(".calendar-all-day > .calendar-carried")).toHaveCount(1);
  await expect(label(page)).toHaveText(/Tue.* · All day$/);
  await expect(mark(page)).toBeHidden();
  // A free line, so it covers no other card.
  const own = await carried(page).boundingBox(), rent = await at(cards.other).boundingBox();
  expect(own.y).toBeGreaterThanOrEqual(rent.y + rent.height);
  await page.mouse.up();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-03", null, "2026-11-03", null]);
  await expect(page.locator(".toast")).toContainText("All day");
  const bar = await at(cards.bar).boundingBox(), ten = await page.locator(`${DAY("2026-11-04")} [data-hour="10"]`).boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, ten.y + 20, { steps: 8 });
  await expect(page.locator(`${DAY("2026-11-04")} > .calendar-carried`)).toContainText("10:15 – 11:15");
  await page.mouse.up();
  await expect.poll(() => saved(cards.bar)).toEqual(["2026-11-04", "10:15", "2026-11-04", "11:15"]);
  await expect(page.locator(".toast")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => saved(cards.bar)).toEqual(["2026-11-04", null, "2026-11-04", null]);
});

test("a card over midnight moves in both of its parts, and a card held low does not go to the day before", async ({ page }) => {
  const { cards, at, saved } = await open(page, [["night", "Night train", "2026-11-03", "22:00", "01:00", "2026-11-04"], ["early", "Early shift", "2026-11-04", "01:00", "04:00"]]);
  const grid = page.locator(".calendar-hours-scroll");
  await grid.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const night = at(cards.night).first(), width = (await page.locator(DAY("2026-11-04")).boundingBox()).width;
  const first = await press(page, night);
  await first.to(width, 0);
  await expect(carried(page)).toHaveCount(2);
  expect(await carried(page).evaluateAll((all) => all.map((el) => el.closest("[data-calendar-date]").dataset.calendarDate))).toEqual(["2026-11-04", "2026-11-05"]);
  await expect(page.locator(".calendar-origin")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".calendar-origin, .calendar-carried")).toHaveCount(0);
  await grid.evaluate((el) => { el.scrollTop = 0; });
  const early = await at(cards.early).boundingBox();
  await page.mouse.move(early.x + 40, early.y + 170);
  await page.mouse.down();
  await page.mouse.move(early.x + 40, early.y - 40, { steps: 8 });
  await expect(carried(page)).toContainText("00:00 – 03:00");
  await page.mouse.up();
  await expect.poll(() => saved(cards.early)).toEqual(["2026-11-04", "00:00", "2026-11-04", "03:00"]);
});

test("with its morning part in the hand, a card over midnight still shows its new time", async ({ page }) => {
  const { cards, at } = await open(page, [["night", "Night train", "2026-11-03", "22:00", "06:00", "2026-11-04"]]);
  await page.locator(".calendar-hours-scroll").evaluate((el) => { el.scrollTop = 0; });
  const { to } = await press(page, at(cards.night).last(), 40, 100);
  await to(0, 64);
  await expect(label(page)).toHaveText(/23:00 – 07:00$/);
  const tip = await label(page).boundingBox(), day = await page.locator(DAY("2026-11-04")).boundingBox();
  expect(tip.y).toBeGreaterThan(0);
  expect(tip.y + tip.height).toBeLessThan(page.viewportSize().height);
  expect(Math.abs(tip.x - day.x), "on the day under the pointer").toBeLessThan(8);
});

onDevices(["phone"], () => test("below the end of the hours the card stops at the last quarter of its day", async ({ page }) => {
  const { cards, at, saved } = await open(page, [["late", "Night shift", "2026-11-02", "18:00", "21:00"]]);
  const grid = page.locator(".calendar-hours-scroll");
  await grid.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const day = await page.locator(DAY("2026-11-02")).boundingBox(), { b } = await press(page, at(cards.late), 20, 30);
  await page.mouse.move(b.x + 20, day.y + day.height + 50, { steps: 8 }); // the free space above the bottom bar
  await expect(label(page)).toHaveText(/Mon.* · 23:45 – 02:45$/);
  await page.mouse.up();
  await expect.poll(() => saved(cards.late)).toEqual(["2026-11-02", "23:45", "2026-11-03", "02:45"]);
}));

test("Undo leaves a newer date as it is, and a move in another layout takes an old Undo away", async ({ page }) => {
  const { cards, at, saved, project } = await open(page, [SURVEY]), message = page.locator(".toast", { hasText: "Pond survey" });
  const first = await press(page, at(cards.long));
  await first.to(0, 64);
  await page.mouse.up();
  await expect(message).toContainText("10:00 – 12:00");
  // Another person gives it a new day and time.
  const now = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === cards.long.id);
  await app.store.updateTask(project.id, now.id, { revision: now.revision, start: "2026-11-05", due: "2026-11-05", start_time: "12:00", due_time: "14:00" });
  await expect(page.locator(`${DAY("2026-11-05")} > .calendar-timed-card[data-id="${cards.long.id}"]`)).toBeVisible();
  await message.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".toast.error")).toContainText("“Pond survey” has a newer date now, so Undo did not change it.");
  expect(await saved(cards.long)).toEqual(["2026-11-05", "12:00", "2026-11-05", "14:00"]);
  await page.locator("[data-toast-close]").click();
  const second = await press(page, at(cards.long));
  await second.to(0, 64);
  await page.mouse.up();
  await expect(message).toContainText("13:00 – 15:00");
  await (await reveal(page.locator("#calendar-mode"))).selectOption("month");
  const tile = page.locator(`.calendar-task[data-id="${cards.long.id}"]`), b = await tile.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - b.width * 1.2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-04", "13:00", "2026-11-04", "15:00"]);
  await expect(page.locator(".toast")).toHaveCount(0, { timeout: 1000 }); // it goes by itself after nine seconds
});

test("Undo of a move to the side leaves the time that another person gave the card meanwhile", async ({ page }) => {
  const { cards, at, saved, project } = await open(page, [SURVEY]), message = page.locator(".toast", { hasText: "Pond survey" });
  await page.route("**/tasks/**", async (route) => {
    const now = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === cards.long.id);
    if (route.request().method() === "PATCH" && now.start_time === "09:00") await app.store.updateTask(project.id, now.id, { revision: now.revision, start_time: "14:00", due_time: "16:00" });
    await route.fallback();
  });
  const { to } = await press(page, at(cards.long));
  await to((await page.locator(DAY("2026-11-04")).boundingBox()).width, 0);
  await page.mouse.up();
  await expect(message).toBeVisible();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-04", "14:00", "2026-11-04", "16:00"]);
  await expect(at(cards.long)).toContainText("14:00 – 16:00");
  await message.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-03", "14:00", "2026-11-03", "16:00"]);
});

test("the message is for the last move, also when an earlier save ends later, and it knows that a card is away", async ({ page }) => {
  const { cards, at, saved, project } = await open(page, [SURVEY, ["rent", "Pay the rent", "2026-11-05", "09:00", "11:00"]]);
  let answer;
  await page.route(`**/tasks/${cards.long.id}`, async (route) => { if (route.request().method() === "PATCH") await new Promise((done) => { answer = done; }); await route.fallback(); });
  for (const card of [cards.long, cards.rent]) {
    const { to } = await press(page, at(card));
    await to(0, 64);
    await page.mouse.up();
  }
  const message = page.locator(".toast");
  await expect(message).toContainText("Pay the rent");
  answer();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-03", "10:00", "2026-11-03", "12:00"]);
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300))); // nothing shows that the page has the answer
  await expect(message).toHaveCount(1);
  await expect(message).toContainText("Pay the rent");
  const now = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === cards.rent.id);
  await app.store.deleteTask(project.id, now.id, now.revision);
  await expect(at(cards.rent)).toHaveCount(0);
  await message.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".toast.error")).toContainText("“Pay the rent” is not there now, so Undo did not change it.");
});

test.describe("a save that the server refuses", () => {
  test.use({ allowErrors: [/400|409/] });
  test("keeps the card at its new place, and Undo takes the change out of the queue", async ({ page }) => {
    const { cards, at, saved } = await open(page, [SURVEY]), message = page.locator(".toast", { hasText: "Pond survey" });
    const refuse = (route) => route.request().method() === "PATCH" ? route.fulfill({ status: 400, json: { error: "Not today." } }) : route.fallback();
    await page.route("**/tasks/**", refuse);
    const { to } = await press(page, at(cards.long));
    await to(0, 64);
    await page.mouse.up();
    await expect(at(cards.long)).toContainText("10:00 – 12:00");
    await page.unroute("**/tasks/**", refuse);
    await message.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(at(cards.long)).toContainText("09:00 – 11:00");
    await expect.poll(() => saved(cards.long)).toEqual(["2026-11-03", "09:00", "2026-11-03", "11:00"]);
    await expect(page.locator("[data-save-review], .conflict-dialog")).toHaveCount(0);
  });
  test("with another date in the file, Undo keeps the date of the file", async ({ page }) => {
    const { cards, at, saved, project } = await open(page, [SURVEY]), message = page.locator(".toast", { hasText: "Pond survey" });
    // The other person is a moment earlier than this save.
    await page.route("**/tasks/**", async (route) => {
      if (route.request().method() === "PATCH") {
        const now = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === cards.long.id);
        if (now.start_time === "09:00") await app.store.updateTask(project.id, now.id, { revision: now.revision, start_time: "14:00", due_time: "16:00" });
      }
      await route.fallback();
    });
    const { to } = await press(page, at(cards.long));
    await to(0, 64);
    await page.mouse.up();
    await message.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(at(cards.long)).toContainText("14:00 – 16:00");
    expect(await saved(cards.long)).toEqual(["2026-11-03", "14:00", "2026-11-03", "16:00"]);
  });
});

// Each place of the scroll with its time, from now on.
const record = (page) => page.evaluate(() => {
  const el = document.querySelector(".calendar-hours-scroll"), start = performance.now(), width = document.querySelector(".calendar-hours-day").getBoundingClientRect().width;
  const log = window.log = [];
  requestAnimationFrame(function look(now) { log.push([now - start, el.scrollLeft / width, el.scrollTop / 64]); if (now - start < 2600) requestAnimationFrame(look); });
});
test("at an edge the days and the hours wait, and then move slowly", async ({ page }) => {
  const { cards, at } = await open(page, [["near", "Hedge plan", "2026-11-07", "09:00", "10:00"]]);
  const frame = await page.locator(".calendar-hours-scroll").boundingBox();
  for (const [name, axis, x, y, most] of [["the right edge", 1, frame.x + frame.width - 4, 0, 1.5], ["the lower edge", 2, 0, frame.y + frame.height - 4, 4]]) {
    const { b } = await press(page, at(cards.near));
    await page.mouse.move(x || b.x + 40, y || b.y + 30, { steps: 4 });
    await record(page);
    await expect.poll(() => page.evaluate(() => window.log.at(-1)?.[0] ?? 0), name).toBeGreaterThan(2400);
    const log = await page.evaluate(() => window.log), from = log[0][axis], moved = log.find((one) => Math.abs(one[axis] - from) > .02), last = log.at(-1);
    expect(moved?.[0], `${name} waits`).toBeGreaterThan(200);
    expect((last[axis] - from) / last[0] * 1000, `${name} moves`).toBeGreaterThan(.2);
    expect((last[axis] - moved[axis]) / (last[0] - moved[0]) * 1000, `${name} is slow`).toBeLessThan(most + .1);
    await page.keyboard.press("Escape");
    await page.mouse.up();
  }
});

test("over the list of cards with no date the card is under the pointer, and Undo gives the date back", async ({ page }) => {
  const { cards, at, saved } = await open(page, [["long", "Pond survey", "2026-11-02", "09:00", "11:00"]]);
  await (await reveal(page.locator("[data-calendar-unscheduled]"))).click();
  const list = await page.locator(".calendar-unscheduled").boundingBox(), { to } = await press(page, at(cards.long));
  await to(-10, 64);
  await expect(copy(page)).toBeHidden();
  await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2, { steps: 6 });
  await expect(carried(page)).toHaveCount(0);
  await expect(copy(page)).toBeVisible();
  await expect(copy(page)).toContainText("Pond survey");
  await expect(copy(page).locator("strong")).toHaveCSS("opacity", "1");
  await expect(label(page)).toHaveText("Unscheduled");
  await page.mouse.up();
  await expect.poll(() => saved(cards.long)).toEqual([null, null, null, null]);
  await page.locator(".toast", { hasText: "Pond survey" }).getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-02", "09:00", "2026-11-02", "11:00"]);
  await expect(at(cards.long)).toBeVisible();
});

test("with motion the card glides to its next place, and with less motion it does not", { tag: "@gate" }, async ({ page }) => {
  const { cards, at } = await open(page, [SURVEY]);
  const { to } = await press(page, at(cards.long));
  const glides = () => page.evaluate(() => {
    const seen = []; const own = Element.prototype.animate;
    Element.prototype.animate = function (...args) { if (this.matches(".calendar-timed-card")) seen.push(args[1].duration); return own.apply(this, args); };
    window.glides = seen;
  });
  await glides();
  await to(0, 32);
  await expect(label(page)).toHaveText(/09:30 – 11:30$/);
  expect(await page.evaluate(() => window.glides)).toEqual([]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await to(0, 64);
  await expect(label(page)).toHaveText(/10:00 – 12:00$/);
  const times = await page.evaluate(() => window.glides);
  expect(times.length).toBeGreaterThan(0);
  expect(Math.max(...times)).toBeLessThanOrEqual(120);
  await to(0, 72); // between two places, so the release glides too
  await page.mouse.up();
  await expect(at(cards.long)).toContainText("10:15 – 12:15");
});

onDevices(["ipad", "phone"], () => test("a finger lifts a card of Week after a quarter of a second, and its time stays above the finger", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
  const { cards, at, saved } = await open(page, [["long", "Pond survey", "2026-11-02", "09:00", "11:00"]]);
  const cdp = await page.context().newCDPSession(page), touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await page.evaluate(() => {
    let down = 0;
    document.addEventListener("pointerdown", () => { down = performance.now(); }, true);
    new MutationObserver(() => { if (document.querySelector(".calendar-armed")) window.held = performance.now() - down; }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
  });
  const b = await at(cards.long).boundingBox(), p = { x: b.x + b.width / 2, y: b.y + 40 };
  await expect(async () => { // a busy computer can make one timer late
    await touch("touchStart", p);
    await expect(at(cards.long)).toHaveClass(/calendar-armed/);
    await touch("touchMove", { x: p.x, y: p.y + 3 });
    const held = await page.evaluate(() => window.held);
    await touch("touchEnd");
    await page.keyboard.press("Escape");
    expect(held).toBeGreaterThan(200);
    expect(held).toBeLessThan(330);
  }).toPass({ timeout: 8000 });
  await touch("touchStart", p);
  await expect(at(cards.long)).toHaveClass(/calendar-armed/);
  for (let i = 1; i <= 8; i++) await touch("touchMove", { x: p.x, y: p.y + 4 * i });
  await expect(label(page)).toHaveText(/09:30 – 11:30$/);
  const tip = await label(page).boundingBox();
  expect(tip.y + tip.height, "clear of the finger").toBeLessThan(p.y + 32 - 40);
  expect(tip.y).toBeGreaterThan(0);
  expect(tip.x + tip.width).toBeLessThanOrEqual(page.viewportSize().width);
  await touch("touchEnd");
  await expect.poll(() => saved(cards.long)).toEqual(["2026-11-02", "09:30", "2026-11-02", "11:30"]);
}));

test.describe("a drop at an edge", () => {
  onDevices(["phone"], () => test("the days go on to a full day after a finger lets the card go", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
    const { cards, at } = await open(page, [["long", "Pond survey", "2026-11-02", "09:00", "11:00"]]);
    const cdp = await page.context().newCDPSession(page), touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    const b = await at(cards.long).boundingBox(), p = { x: b.x + b.width / 2, y: b.y + 40 }, grid = page.locator(".calendar-hours-scroll");
    const off = () => grid.evaluate((el) => { const width = el.querySelector(".calendar-hours-day").getBoundingClientRect().width, days = el.scrollLeft / width; return Math.abs(days - Math.round(days)); });
    await touch("touchStart", p);
    await expect(at(cards.long)).toHaveClass(/calendar-armed/);
    const edge = page.viewportSize().width - 4;
    for (let i = 1; i <= 8; i++) await touch("touchMove", { x: p.x + (edge - p.x) * i / 8, y: p.y });
    await expect.poll(off, { intervals: [16] }).toBeGreaterThan(.2);
    await touch("touchEnd");
    await expect.poll(off).toBeLessThan(.02);
  }));
});
