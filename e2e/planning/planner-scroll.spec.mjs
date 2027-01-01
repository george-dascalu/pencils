// Owner request, 1 January 2027 (F0.24-83): "Also make the horizontal scrolling available in the planner as well." The
// Planner scrolls sideways through the days as Week does (calendar-week-scroll.spec.mjs has the movement itself): the row
// names stay on the left, and the period, the arrows and Today follow the days in view.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp();
test.use({ allowErrors: [/503/] }); // one save fails
const grid = (page) => page.locator(".week-board-scroll");
const heading = (page) => page.locator(".planning-period h2");
const HEAD = ".week-board-day-head:not([inert])";
const shown = (page) => page.locator(HEAD).evaluateAll((els) => els.map((el) => el.dataset.calendarDate));
const cell = (page, date, row = "") => page.locator(`.week-board-cell[data-calendar-date="${date}"][data-week-board-value="${row}"]`);
const tile = (page, title) => page.locator(".week-board-card[data-calendar-card]", { hasText: title });
const rowNames = (page) => page.locator(".week-board-row > .week-board-row-head").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
const closeOptions = async (page) => { if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click(); };
async function open(page, { seed = async () => ({}), count = 7, rows = "none" } = {}) {
  const project = await app.store.createProject({ title: "Sideways" });
  const cards = await seed((title, more) => app.store.createTask(project.id, { title, ...more }));
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("board");
  await (await reveal(page.locator("#calendar-days"))).selectOption(String(count));
  await (await reveal(page.locator("#week-board-rows"))).selectOption(rows);
  await closeOptions(page);
  const dock = page.getByRole("button", { name: "Hide Unscheduled", exact: true });
  if (await dock.count()) await dock.click();
  await expect.poll(() => aligned(page)).toBe(true);
  await expect(page.locator(".week-board-cell:not([data-cards])")).toHaveCount(0); // the far days are drawn too
  const saved = async (card) => (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id);
  return { project, cards, saved };
}
// The first of the days that the rows fit. They come to fit the days in view once the scroll rests.
const rest = (page) => page.evaluate(() => document.querySelector(".week-board-row .week-board-cell:not([data-far])")?.dataset.calendarDate);
async function swipe(page, days, down = 0) {
  const box = await grid(page).boundingBox(), width = (await page.locator(HEAD).first().boundingBox()).width;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.wheel(days * width, down);
}
// The days in view stand right of the row names, each over its own cells, and the first one starts at the names' edge.
const aligned = (page) => page.evaluate((heads) => {
  const box = (el) => el.getBoundingClientRect(), days = [...document.querySelectorAll(heads)], corner = box(document.querySelector(".week-board-corner")), frame = box(document.querySelector(".week-board-scroll"));
  return days.length > 0 && Math.abs(corner.left - frame.left) < 1 && Math.abs(box(days[0]).left - corner.right) < 1.5
    && [...document.querySelectorAll(".week-board-row")].every((row) => {
      const cells = [...row.querySelectorAll(".week-board-cell:not([inert])")];
      return Math.abs(box(row.firstElementChild).left - frame.left) < 1 && cells.length === days.length && cells.every((el, i) => Math.abs(box(el).left - box(days[i]).left) < 1);
    });
}, HEAD);

test("a sideways swipe goes past Sunday, and the row names, the day names and the period stay right", { tag: "@gate" }, async ({ page }) => {
  await open(page, { rows: "status" });
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await swipe(page, 3);
  await expect(heading(page)).toHaveText("5 Nov – 11 Nov 2026");
  await expect.poll(() => shown(page)).toEqual(["2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11"]);
  await expect.poll(() => aligned(page)).toBe(true);
  await expect(cell(page, "2026-11-08", "todo")).toHaveClass(/weekend/);
  await swipe(page, -5);
  await expect(heading(page)).toHaveText("31 Oct – 6 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await page.getByRole("button", { name: "Next period", exact: true }).click();
  await expect(heading(page)).toHaveText("7 Nov – 13 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test("the days go on for weeks in both directions, with their cards", async ({ page }) => {
  await open(page, { seed: async (add) => ({ late: await add("Bulb planting", { due: "2026-12-09" }), early: await add("Roof check", { due: "2026-09-30" }) }) });
  await expect(page.getByText("No cards scheduled this week.")).toBeVisible();
  for (const week of ["9 Nov – 15 Nov", "16 Nov – 22 Nov", "23 Nov – 29 Nov", "30 Nov – 6 Dec", "7 Dec – 13 Dec"]) {
    await swipe(page, 7);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => aligned(page)).toBe(true);
  }
  await expect(tile(page, "Bulb planting")).toBeInViewport();
  await expect(page.getByText("No cards scheduled this week.")).toBeHidden();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  for (const week of ["26 Oct – 1 Nov", "19 Oct – 25 Oct", "12 Oct – 18 Oct", "5 Oct – 11 Oct", "28 Sept – 4 Oct"]) {
    await swipe(page, -7);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => aligned(page)).toBe(true);
  }
  await expect(tile(page, "Roof check")).toBeInViewport();
});

test("1, 3 and 5 days scroll too, and Monday to Friday leaves out the weekend", async ({ page }) => {
  await open(page, { count: 3 });
  await expect.poll(() => shown(page)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06"]);
  await swipe(page, 2);
  await expect.poll(() => shown(page)).toEqual(["2026-11-06", "2026-11-07", "2026-11-08"]);
  await page.locator("#calendar-days").selectOption("1");
  await swipe(page, 1);
  await expect(heading(page)).toHaveText("7 Nov 2026");
  await page.locator("#calendar-days").selectOption("5");
  await swipe(page, 2);
  await expect.poll(() => shown(page)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09", "2026-11-10"]);
  await expect.poll(() => aligned(page)).toBe(true);
});

for (const motion of ["reduce", "no-preference"]) test(`Shift with the wheel and the arrow keys go a day each, past the days drawn (motion: ${motion})`, { tag: "@gate" }, async ({ page }) => {
  await open(page, { seed: async (add) => { await add("Water the beds", { due: "2026-11-04" }); return {}; } });
  await page.emulateMedia({ reducedMotion: motion });
  const box = await grid(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.keyboard.down("Shift");
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 120);
  await page.keyboard.up("Shift");
  await expect(heading(page)).toHaveText("2 Dec – 8 Dec 2026");
  await expect.poll(() => aligned(page)).toBe(true);
  await grid(page).focus();
  for (let i = 0; i < 28; i++) { await page.keyboard.press("ArrowLeft"); await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
  await expect(heading(page)).toHaveText("4 Nov – 10 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

// The cards of other days must not make the week in view higher, and a row with no card in view has no place in it.
test("a row is as high as the days in view need, and a tag row without a card in view goes", { tag: "@gate" }, async ({ page }) => {
  await open(page, { rows: "tags", seed: async (add) => {
    await add("Water the beds", { due: "2026-11-04", tags: ["garden"] });
    for (let i = 1; i <= 14; i++) await add(`Seed tray ${i}`, { due: "2026-11-11", tags: ["garden"] });
    await add("Key handover", { due: "2026-11-11" });
    return {};
  } });
  const height = (row) => page.locator(`.week-board-row[data-week-board-value="${row}"] > .week-board-row-head`).evaluate((el) => el.getBoundingClientRect().height);
  await expect.poll(() => rowNames(page)).toEqual(["garden"]);
  const frame = await grid(page).evaluate((el) => [el.scrollHeight, el.clientHeight]);
  expect(frame[0], "the week in view has no more to scroll down to").toBe(frame[1]);
  await swipe(page, 3);
  await expect(heading(page)).toHaveText("5 Nov – 11 Nov 2026");
  await expect.poll(() => rowNames(page)).toEqual(["garden", "No tag"]);
  await expect.poll(() => height("garden")).toBeGreaterThan(14 * 28);
  await expect.poll(() => cell(page, "2026-11-11", "garden").evaluate((el) => el.scrollHeight - el.clientHeight), "no card of the day is cut").toBeLessThanOrEqual(0);
  await swipe(page, -3);
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await expect.poll(() => rowNames(page)).toEqual(["garden"]);
  await expect.poll(() => grid(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
});

test("an empty week says so without a move of the board", { tag: "@gate" }, async ({ page }) => {
  await open(page, { seed: async (add) => { await add("Water the beds", { due: "2026-11-04" }); return {}; } });
  const top = async () => (await grid(page).boundingBox()).y, note = page.getByText("No cards scheduled this week."), before = await top();
  await expect(note).toBeHidden();
  await swipe(page, 7);
  await expect(note).toBeVisible();
  expect(await top()).toBe(before);
  // It lies over the days, and a press goes through it.
  const box = await note.boundingBox(), board = await grid(page).boundingBox();
  expect(Math.abs(box.x + box.width / 2 - board.x - board.width / 2)).toBeLessThan(2);
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest(".week-board-cell"), [box.x + box.width / 2, box.y + box.height / 2])).toBe(true);
});

test("the rows slide to their new places when the days rest, and with reduced motion they are there at once", async ({ page }) => {
  await open(page, { rows: "priority", seed: async (add) => { for (let i = 0; i < 4; i++) await add(`Seed tray ${i}`, { due: "2026-11-09", priority: "high" }); return {}; } });
  const low = page.locator('.week-board-row[data-week-board-value="low"]');
  await page.evaluate(() => { window.slides = []; const animate = Element.prototype.animate; Element.prototype.animate = function (...args) { if (this.matches(".week-board-row")) window.slides.push([this.dataset.weekBoardValue, args[0][0].transform]); return animate.apply(this, args); }; });
  const before = (await low.boundingBox()).y;
  await swipe(page, 1);
  await expect.poll(async () => (await low.boundingBox()).y).toBeGreaterThan(before + 20);
  expect(await page.evaluate(() => window.slides)).toEqual([]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await swipe(page, -1);
  await expect.poll(() => page.evaluate(() => window.slides.map(([row]) => row))).toContain("low");
  await expect.poll(async () => Math.round((await low.boundingBox()).y)).toBe(Math.round(before));
});

test("a card that began before the days in view shows on the first of them", async ({ page }) => {
  await open(page, { seed: async (add) => { await add("Pond survey", { start: "2026-10-30", due: "2026-11-10" }); await add("Water the beds", { due: "2026-11-06" }); return {}; } });
  const day = () => tile(page, "Pond survey").evaluateAll((els) => els.map((el) => el.closest(".week-board-cell").dataset.calendarDate));
  await expect.poll(day).toEqual(["2026-11-02"]);
  await swipe(page, 4);
  await expect.poll(day).toEqual(["2026-11-06"]);
  await expect(cell(page, "2026-11-06").locator(".week-board-title")).toHaveCount(2);
  await swipe(page, -9);
  await expect(heading(page)).toHaveText("28 Oct – 3 Nov 2026");
  await expect.poll(day).toEqual(["2026-10-30"]);
});

test("the days out of view take no focus", async ({ page }) => {
  await open(page, { seed: async (add) => { await add("Roof check", { due: "2026-11-01" }); await add("Water the beds", { due: "2026-11-04" }); return {}; } });
  await grid(page).focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => { const el = document.activeElement.closest(".week-board-cell"); return el && { day: el.dataset.calendarDate, seen: el.getBoundingClientRect().right > document.querySelector(".week-board-corner").getBoundingClientRect().right }; });
    if (at) { expect(at.seen).toBe(true); expect(at.day >= "2026-11-02" && at.day <= "2026-11-08", at.day).toBe(true); }
  }
});

test("the rows stay where they are through a swipe, more days and a new card", async ({ page }) => {
  const people = ["Ann", "Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hal", "Ivy", "Jo", "Kay", "Lou"];
  await open(page, { rows: "assignee", seed: async (add) => { for (const name of people) for (const due of ["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-26"]) await add(`${name} ${due.slice(-2)}`, { assignee: name, due }); return {}; } });
  await page.emulateMedia({ reducedMotion: "no-preference" }); // the rows also slide, and must come to rest there
  const top = () => page.evaluate(() => { const head = document.querySelector(".week-board-corner").getBoundingClientRect().bottom; const row = [...document.querySelectorAll(".week-board-row-head")].find((el) => el.getBoundingClientRect().bottom > head + 2); return [row.getAttribute("aria-label"), Math.round(row.getBoundingClientRect().top - head)]; });
  const box = await grid(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.wheel(0, 260);
  await expect.poll(() => top().then(([name, y]) => name !== "Ann" && Math.abs(y) <= 1), "it stands on a row").toBe(true);
  const [name] = await top();
  for (const week of ["9 Nov – 15 Nov", "16 Nov – 22 Nov", "23 Nov – 29 Nov"]) {
    await swipe(page, 7);
    await expect(heading(page)).toHaveText(`${week} 2026`);
    await expect.poll(() => aligned(page)).toBe(true);
    await expect.poll(async () => { const [row, y] = await top(); return row === name && Math.abs(y) <= 1; }).toBe(true);
  }
  await cell(page, "2026-11-25", name).locator("[data-week-board-add]").click();
  await page.getByLabel("Card title").fill("Compost talk");
  await page.getByLabel("Card title").press("Enter");
  await expect(tile(page, "Compost talk")).toBeVisible();
  await expect(heading(page)).toHaveText("23 Nov – 29 Nov 2026");
  await expect.poll(async () => { const [row, y] = await top(); return row === name && Math.abs(y) <= 1; }).toBe(true);
  await expect.poll(() => aligned(page)).toBe(true);
});

test("a long movement keeps the place down the rows, also when the first days leave the grid", async ({ page }) => {
  const people = ["Ann", "Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hal"];
  await open(page, { rows: "assignee", seed: async (add) => { for (const assignee of people) for (const due of ["2026-11-04", "2026-12-23"]) for (const n of [1, 2, 3]) await add(`${assignee} ${n}`, { assignee, due }); return {}; } });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const box = await grid(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.wheel(0, 700);
  const row = () => page.evaluate(() => { const head = document.querySelector(".week-board-corner").getBoundingClientRect().bottom; return [...document.querySelectorAll(".week-board-row-head")].find((el) => el.getBoundingClientRect().bottom > head + 2).getAttribute("aria-label"); });
  await expect.poll(row).not.toBe("Ann");
  await expect.poll(() => grid(page).evaluate((el) => new Promise((done) => { const at = el.scrollTop; setTimeout(() => done(el.scrollTop === at), 200); }))).toBe(true);
  const before = await row();
  await page.keyboard.down("Shift");
  for (let i = 0; i < 49; i++) await page.mouse.wheel(0, 120);
  await page.keyboard.up("Shift");
  await expect(heading(page)).toHaveText("21 Dec – 27 Dec 2026", { timeout: 10_000 });
  await expect.poll(() => rest(page)).toBe("2026-12-21");
  expect(await row()).toBe(before);
  // At rest the rows take the height of their own cards again.
  expect(await page.locator(".week-board").evaluate((el) => el.style.gridTemplateRows)).toBe("");
});

test("a redraw draws the days in view at once, and the cards of the other days directly after", async ({ page }) => {
  await open(page, { seed: async (add) => { await add("Water the beds", { due: "2026-11-04" }); await add("Seed order", { due: "2026-11-12" }); return {}; } });
  const now = await page.evaluate(() => {
    const days = document.querySelector("#calendar-days"), has = (day) => !!document.querySelector(`.week-board-cell[data-calendar-date="${day}"] .week-board-card`);
    days.value = "5"; days.dispatchEvent(new Event("change", { bubbles: true }));
    return [has("2026-11-04"), has("2026-11-12")];
  });
  expect(now).toEqual([true, false]);
  await expect(cell(page, "2026-11-12").locator(".week-board-card")).toHaveCount(1);
  await expect(cell(page, "2026-10-20").locator("[data-week-board-add]")).toHaveCount(1);
});

test("the focus stays on a card of several days while the days move", async ({ page }) => {
  await open(page, { seed: async (add) => { await add("Pond survey", { start: "2026-10-30", due: "2026-11-12" }); return {}; } });
  const name = tile(page, "Pond survey").locator(".week-board-title");
  await name.focus();
  for (const day of ["2026-11-03", "2026-11-04"]) {
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => rest(page)).toBe(day);
    await expect(cell(page, day).locator(".week-board-title")).toBeFocused();
  }
});

test("a card of two tags keeps the focus in its row, and an open new card adds only its own row", async ({ page }) => {
  await open(page, { rows: "tags", seed: async (add) => { await add("Pond survey", { start: "2026-10-30", due: "2026-11-12", tags: ["alpha", "garden"] }); await add("Old shed", { due: "2026-06-01", tags: ["zeta"] }); return {}; } });
  const own = (day) => cell(page, day, "garden").locator(".week-board-title");
  await own("2026-11-02").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => rest(page)).toBe("2026-11-03");
  await expect(own("2026-11-03")).toBeFocused();
  await page.locator("#filter-tag").selectOption(["garden", "zeta"], { force: true });
  await expect.poll(() => rowNames(page)).toEqual(["alpha", "garden"]);
  await cell(page, "2026-11-04", "garden").locator("[data-week-board-add]").click();
  await expect(page.getByLabel("Card title")).toBeVisible();
  expect(await rowNames(page)).toEqual(["alpha", "garden"]);
});

test("a row that a person drags stays, and the rows come to fit the days after the drop", async ({ page }) => {
  await open(page, { rows: "assignee", seed: async (add) => { for (const assignee of ["Ann", "Bo", "Cy"]) await add(`${assignee} digs`, { assignee, due: "2026-11-02" }); await add("Cy plants", { assignee: "Cy", due: "2026-11-09" }); return {}; } });
  await expect.poll(() => rowNames(page)).toEqual(["Ann", "Bo", "Cy"]);
  const grip = await page.locator('[data-group-reorder="Ann"]').boundingBox(), first = await rest(page);
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  // The days still move at the press, and come to rest under the drag.
  await grid(page).evaluate((el) => { el.scrollLeft += el.querySelector(".week-board-day-head").getBoundingClientRect().width * 3; });
  await page.mouse.move(grip.x + 4, grip.y + 30, { steps: 3 });
  await expect(page.locator(".task-group-ghost")).toBeVisible();
  await page.waitForTimeout(400); // longer than the days take to rest
  expect(await rowNames(page)).toEqual(["Ann", "Bo", "Cy"]);
  expect(await rest(page)).toBe(first);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => rowNames(page)).toEqual(["Cy"]);
});

test("a card held at the right edge goes to the next week, and a card in the last column stays there", async ({ page }) => {
  const { cards, saved } = await open(page, { rows: "priority", seed: async (add) => ({
    move: await add("Hedge plan", { due: "2026-11-06", priority: "high" }),
    edge: await add("Lamp check", { due: "2026-11-08", priority: "high" }),
  }) });
  const frame = await grid(page).boundingBox(), edge = await tile(page, "Lamp check").boundingBox(), low = await cell(page, "2026-11-08", "low").boundingBox();
  // Down the last column, close to the edge: the days stay.
  await page.mouse.move(frame.x + frame.width - 14, edge.y + 10);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width - 14, low.y + 20, { steps: 8 });
  await expect(cell(page, "2026-11-08", "low").locator(".calendar-placement")).toBeVisible();
  await page.mouse.up();
  await expect.poll(async () => (await saved(cards.edge)).priority).toBe("low");
  expect((await saved(cards.edge)).due).toBe("2026-11-08");
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  const b = await tile(page, "Hedge plan").boundingBox();
  await page.mouse.move(b.x + 40, b.y + 10);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width - 10, b.y + 10, { steps: 8 });
  await expect(cell(page, "2026-11-11", "high")).toBeInViewport({ timeout: 8000 });
  const target = await cell(page, "2026-11-11", "high").boundingBox();
  await page.mouse.move(target.x + 20, b.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await saved(cards.move)).due > "2026-11-09").toBe(true);
  expect((await saved(cards.move)).priority).toBe("high");
  await expect.poll(() => aligned(page), "the days settle after the drop").toBe(true);
});

test("a press on the plus of a day that goes out of view opens the new card there, in view", async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install({ time: new Date("2026-11-04T12:00:00") });
  await page.clock.pauseAt(new Date("2026-11-04T12:00:05"));
  // The days go back: more than half of Sunday is out of view, and its plus button, on the left of the day, is not.
  await grid(page).evaluate((el) => { el.scrollLeft -= el.querySelector(".week-board-day-head").getBoundingClientRect().width * .53; });
  await expect.poll(async () => { await page.clock.runFor(16); return (await heading(page).textContent()).replace(/\s/g, " "); }).toContain("1 Nov – 7 Nov 2026");
  await cell(page, "2026-11-08").locator("[data-week-board-add]").click();
  await page.clock.resume();
  await expect(page.getByLabel("Card title")).toBeFocused();
  await expect(heading(page)).toHaveText("2 Nov – 8 Nov 2026");
  await expect.poll(() => aligned(page)).toBe(true);
});

test("a new card keeps its words and its place in them while the days move", async ({ page }) => {
  await open(page);
  await cell(page, "2026-11-04").locator("[data-week-board-add]").click();
  const title = page.getByLabel("Card title");
  await title.fill("Compost talk");
  await swipe(page, 2);
  await expect(heading(page)).toHaveText("4 Nov – 10 Nov 2026");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Compost talk");
  await expect.poll(() => rest(page)).toBe("2026-11-04");
  for (const day of ["2026-11-11", "2026-11-18", "2026-11-25"]) { await swipe(page, 7); await expect.poll(() => rest(page)).toBe(day); }
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(title).toHaveValue("Compost talk");
});

test("a new card in a row without other cards keeps its row and its words while its day is in view", async ({ page }) => {
  await open(page, { rows: "assignee", seed: async (add) => { await add("Seed order", { due: "2026-11-02" }); await add("Water the beds", { due: "2026-11-09", assignee: "Robin" }); return {}; } });
  await cell(page, "2026-11-05").locator("[data-week-board-add]").click();
  const title = page.getByLabel("Card title");
  await title.fill("Compost talk");
  await swipe(page, 2);
  await expect.poll(() => rest(page)).toBe("2026-11-04");
  expect(await rowNames(page)).toEqual(["Robin", "Unassigned"]);
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Compost talk");
  // With its day the row goes too, and both come back with the words.
  await swipe(page, 2);
  await expect.poll(() => rowNames(page)).toEqual(["Robin"]);
  await swipe(page, -2);
  await expect(title).toHaveValue("Compost talk");
});

test("a save that fails out of view says so", async ({ page }) => {
  await open(page, { rows: "assignee", seed: async (add) => { await add("Seed order", { due: "2026-11-02" }); await add("Water the beds", { due: "2026-11-11", assignee: "Robin" }); return {}; } });
  let answer;
  const asked = new Promise((ask) => page.route("**/tasks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await new Promise((go) => { answer = go; ask(); });
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Try again" }) });
  }));
  await cell(page, "2026-11-04").locator("[data-week-board-add]").click();
  await page.getByLabel("Card title").fill("Compost talk");
  await page.getByLabel("Card title").press("Enter");
  await asked;
  await swipe(page, 7);
  await expect.poll(() => rowNames(page)).toEqual(["Robin"]);
  answer();
  await expect(page.getByText("Try again")).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByLabel("Card title")).toHaveValue("Compost talk");
});

onDevices(["ipad", "phone"], () => test("a finger swipes through the days, also from a card, and the card stays where it is", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
  const { cards, saved } = await open(page, { seed: async (add) => ({ card: await add("Pond survey", { due: "2026-11-02" }) }) });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const cdp = await page.context().newCDPSession(page);
  const from = await tile(page, "Pond survey").boundingBox(), x = from.x + from.width / 2, y = from.y + from.height / 2;
  const width = (await page.locator(HEAD).first().boundingBox()).width;
  // The finger rests at the end, so there is no fling: the days go with it, and on to the nearest day.
  const drag = async (by) => {
    const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: at, y }] });
    await touch("touchStart", x);
    for (let i = 1; i <= 10; i++) await touch("touchMove", x + by * i / 10);
    await page.waitForTimeout(150);
    await touch("touchMove", x + by);
    await touch("touchEnd");
  };
  await drag(width + 20);
  await expect.poll(() => rest(page)).toBe("2026-11-01");
  await expect.poll(() => aligned(page), "it settles on a day").toBe(true);
  await expect(heading(page)).toHaveText("1 Nov – 7 Nov 2026");
  await drag(-width * 2);
  await expect.poll(() => rest(page)).toBe("2026-11-03");
  await expect.poll(() => aligned(page), "and stays there").toBe(true);
  await expect(heading(page)).toHaveText("3 Nov – 9 Nov 2026");
  await expect(page.locator(".calendar-drag-preview, #task-form, [data-week-board-create]")).toHaveCount(0);
  expect((await saved(cards.card)).due).toBe("2026-11-02");
}));
