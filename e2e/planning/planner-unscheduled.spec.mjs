// Owner request, 2 January 2027 (F0.25-25): "the planner view has a different unscheduled tray, can we remove that and use the one
// from the week view?" The Planner has the floating list of the other layouts, and in each layout the list takes a card back.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const day = "2026-11-05";
const app = useApp();
async function seed(title) {
  const project = await app.store.createProject({ title }), add = (title, more = {}) => app.store.createTask(project.id, { title, ...more });
  const cards = {
    bags: await add("Order paper bags", { priority: "medium" }),
    store: await add("Repair the cold store", { priority: "urgent" }),
    stall: await add("Book the stall", { assignee: "Ann", start: day, due: day, start_time: "09:00", due_time: "10:30" }),
    menu: await add("Print the menu", { assignee: "Bo", start: day, due: day }),
  };
  await app.store.updateTask(project.id, cards.bags.id, { revision: cards.bags.revision, backlog: { x: 40, y: 60, z: 2 } }); // a place on the old tray
  const saved = async (card) => (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id);
  const dates = async (card) => { const t = await saved(card); return [t.start, t.due, t.start_time, t.due_time].map((value) => value ?? null); };
  return { project, cards, saved, dates };
}
const list = (page) => page.locator(".calendar-unscheduled"), toggle = (page) => page.locator("[data-calendar-unscheduled]");
const row = (page, card) => list(page).locator(`[data-calendar-card="${card.id}"]`);
const inDays = (page, card) => page.locator(`:is(.week-board-cell, .calendar-hours-day, .calendar-week, .agenda-day) [data-calendar-card="${card.id}"]`);
const cell = (page, value, at = day) => page.locator(`.week-board-cell[data-calendar-date="${at}"][data-week-board-value="${value}"]`);
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
async function open(page, project, mode = "board", rows = "assignee") {
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
  if (mode === "board") await (await reveal(page.locator("#week-board-rows"))).selectOption(rows);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
}
async function show(page) { await (await reveal(toggle(page))).click(); await expect(list(page)).toBeVisible(); }
const centre = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
// Takes a card up with the mouse, moves it to a place, and keeps the button down.
async function carry(page, from, to) {
  const at = await centre(from);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 10, at.y + 4, { steps: 3 });
  for (const steps of [8, 2]) { // the landing place moves the rows that it passes
    const end = await centre(to);
    await page.mouse.move(end.x, end.y, { steps });
    await frames(page);
  }
}

onDevices(["desktop", "ipad", "phone"], () => test("the Planner has the list of the other layouts, closed at first, and no tray of its own @gate", async ({ page }) => {
  const { project, cards } = await seed("Garden café");
  await open(page, project);
  await expect(cell(page, "Ann").locator(".week-board-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Unscheduled" })).toHaveCount(0);
  await expect(await reveal(toggle(page))).toHaveAttribute("aria-label", "Cards with no date: 2");
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await show(page);
  await expect(list(page).locator(".agenda-task > span:last-child"), "the most important card is first").toHaveText([/Repair the cold store$/, /Order paper bags$/]);
  // Its own search, its order and its line for a new card are here too.
  await list(page).getByRole("button", { name: "Search", exact: true }).click();
  await list(page).getByRole("searchbox").fill("bags");
  await expect(list(page).locator("[data-calendar-card]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(list(page).getByRole("button", { name: "Sort: Priority", exact: true })).toBeVisible();
  const field = list(page).getByRole("textbox", { name: "Add a card with no date", exact: true });
  await field.fill("Wash the jars");
  await field.press("Enter");
  await expect(list(page).getByText("Wash the jars")).toBeVisible();
  // A card opens from it, and the list stays.
  await row(page, cards.store).locator(".agenda-task").click();
  await expect(page.locator("#task-form [name=title]")).toHaveValue("Repair the cold store");
  await page.keyboard.press("Escape");
  await expect(list(page)).toBeVisible();
}));

test("a card goes from the list to a person's day and to a part of the day, and the list stays", async ({ page }) => {
  const { project, cards, saved, dates } = await seed("Herb workshop");
  await open(page, project);
  await show(page);
  await carry(page, row(page, cards.store).locator(".agenda-task"), cell(page, "Bo"));
  await expect(list(page), "the days under the list can be seen").toHaveCSS("opacity", "0.15");
  await expect(cell(page, "Bo").locator(".calendar-placement")).toBeVisible();
  await page.mouse.up();
  await expect(inDays(page, cards.store)).toBeVisible();
  expect([(await saved(cards.store)).assignee, ...await dates(cards.store)]).toEqual(["Bo", null, day, null, null]);
  await expect(list(page)).toHaveCSS("opacity", "1");
  await expect(row(page, cards.store)).toHaveCount(0);
  await (await reveal(page.locator("#week-board-rows"))).selectOption("daypart");
  await carry(page, row(page, cards.bags).locator(".agenda-task"), cell(page, "afternoon"));
  await expect(page.locator(".calendar-drag-preview"), "the copy has its new time").toContainText("13:00 – 14:00");
  await page.mouse.up();
  await expect.poll(() => dates(cards.bags)).toEqual([day, day, "13:00", "14:00"]);
  await expect(list(page), "the last card does not close it").toContainText("All matching cards are scheduled.");
  expect((await saved(cards.bags)).backlog, "the place on the old tray stays in the file").toEqual({ x: 40, y: 60, z: 2 });
});

for (const mode of ["board", "week", "month", "agenda"]) test(`in the ${mode} layout a card that is dropped on the list loses its dates and times`, async ({ page }) => {
  const { project, cards, saved, dates } = await seed(`Back ${mode}`);
  await open(page, project, mode);
  await show(page);
  const before = await saved(cards.stall);
  // The list can lie over the card.
  const title = await list(page).locator("h2").boundingBox();
  await page.mouse.move(title.x + 10, title.y + 8); await page.mouse.down(); await page.mouse.move(title.x + 10, 2000, { steps: 4 }); await page.mouse.up();
  if (mode === "week") await inDays(page, cards.stall).scrollIntoViewIfNeeded();
  await carry(page, inDays(page, cards.stall).locator('[data-action="task-open"]'), list(page).locator(".calendar-unscheduled-list"));
  await expect(list(page), "the list says that it takes the card").toHaveClass(/calendar-drop-target/);
  await expect(page.locator(".calendar-drag-hint")).toHaveText("Unscheduled");
  await expect(page.locator(".calendar-placement")).toHaveCount(0);
  expect(await saved(cards.stall), "nothing is saved before the release").toEqual(before);
  await page.mouse.up();
  await expect.poll(() => dates(cards.stall)).toEqual([null, null, null, null]);
  await expect(row(page, cards.stall)).toBeInViewport();
  await expect(inDays(page, cards.stall)).toHaveCount(0);
  await expect(list(page)).not.toHaveClass(/calendar-drop-target/);
  expect([(await saved(cards.stall)).assignee, (await saved(cards.stall)).backlog ?? null], "no other field changes").toEqual(["Ann", null]);
});

// F0.25-22: such a card is never done, so it is always one to plan. A tracker is not work to plan.
test("a card of a type without a status goes to the list and back to a day, and a tracker stays out", async ({ page }) => {
  const project = await app.store.createProject({ title: "Meals", key: "ML", schema: { types: ["task", "meal", "tracker"], types_no_status: ["meal", "tracker"] } });
  const meal = (title) => app.store.createTask(project.id, { title, type: "meal", due: day }), soup = await meal("Soup"), oats = await meal("Porridge");
  await app.store.createTask(project.id, { title: "Water", type: "tracker", log: ["Water: glass"] });
  const names = list(page).locator(".agenda-task > span:last-child"), due = async (card) => (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id).due ?? null;
  await open(page, project);
  await show(page);
  await expect(list(page)).toContainText("All matching cards are scheduled.");
  await carry(page, inDays(page, soup).locator(".week-board-title"), list(page).locator(".calendar-unscheduled-list"));
  await page.mouse.up();
  await expect(names).toHaveText([/Soup$/]);
  await inDays(page, oats).click({ button: "right" });
  await page.getByRole("button", { name: "Unschedule", exact: true }).click();
  await expect(names).toHaveText([/Soup$/, /Porridge$/]);
  await carry(page, row(page, soup).locator(".agenda-task"), cell(page, ""));
  await page.mouse.up();
  await expect.poll(() => due(soup)).toBe(day);
  await expect(names).toHaveText([/Porridge$/]);
});

test("an edge of a card does not take its dates away over the list, and Escape keeps them", async ({ page }) => {
  const { project, cards, dates } = await seed("Bakery");
  await open(page, project, "month");
  await show(page);
  await inDays(page, cards.menu).hover();
  await carry(page, inDays(page, cards.menu).locator('[data-calendar-end="due"]'), list(page).locator(".calendar-unscheduled-list"));
  await expect(list(page)).not.toHaveClass(/calendar-drop-target/);
  await page.mouse.up();
  expect(await dates(cards.menu)).toEqual([day, day, null, null]);
  await carry(page, inDays(page, cards.menu).locator('[data-action="task-open"]'), list(page).locator(".calendar-unscheduled-list"));
  await expect(list(page)).toHaveClass(/calendar-drop-target/);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(list(page)).not.toHaveClass(/calendar-drop-target/);
  expect(await dates(cards.menu)).toEqual([day, day, null, null]);
});

onDevices(["ipad", "phone"], () => test("a finger takes a card of the Planner to the list, and out of it to a day", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
  const { project, cards, dates } = await seed("Market stall"), cdp = await page.context().newCDPSession(page);
  const send = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  const hold = async (from, to) => {
    const a = await centre(from);
    await send("touchStart", a);
    await expect(from.locator("xpath=ancestor-or-self::*[@data-calendar-card]")).toHaveClass(/calendar-armed/);
    const b = await centre(to);
    for (let i = 1; i <= 12; i++) await send("touchMove", { x: a.x + (b.x - a.x) * i / 12, y: a.y + (b.y - a.y) * i / 12 });
    await frames(page);
  };
  await open(page, project);
  await show(page);
  await inDays(page, cards.stall).scrollIntoViewIfNeeded(); // a phone shows two days
  await expect(cell(page, "Ann")).toBeInViewport({ ratio: 0.9 });
  await hold(inDays(page, cards.stall).locator(".week-board-title"), list(page).locator(".calendar-unscheduled-list"));
  await expect(list(page)).toHaveClass(/calendar-drop-target/);
  await send("touchEnd");
  await expect.poll(() => dates(cards.stall)).toEqual([null, null, null, null]);
  await expect(row(page, cards.stall)).toBeVisible();
  await hold(row(page, cards.store).locator(".agenda-task"), inDays(page, cards.menu)); // above the list, which keeps a card that is over it
  await expect(cell(page, "Bo").locator(".calendar-placement")).toBeVisible();
  await send("touchEnd");
  await expect.poll(() => dates(cards.store)).toEqual([null, day, null, null]);
  await expect(list(page)).toBeVisible();
}));
