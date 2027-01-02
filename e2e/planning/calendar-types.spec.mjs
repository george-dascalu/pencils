// Owner choice, 2 January 2027 (F0.25-30): "how can we differentiate between different card types in 1 calendar". The icon of
// the type stands before the name, a type without a status has the colour of its type, and a row of types above the days
// shows and hides each type.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";
import { newCard } from "../helpers/new-card.mjs";

const MEAL = "#b0702f", MONDAY = "2026-11-02";
const app = useApp();
let keys = 0;
async function open(page, { schema = {}, cards = [], layout = "week" } = {}) {
  const project = await app.store.createProject({ title: "Home plan", key: `HOM${String.fromCharCode(65 + keys++)}`, schema: { types: ["task", "meal", "exercise", "bug"], types_no_status: ["meal"], type_colors: { meal: MEAL }, ...schema } });
  const made = {};
  for (const [name, title, type, start, from, to, more] of cards) made[name] = await app.store.createTask(project.id, { title, type, start, due: start, start_time: from ?? null, due_time: to ?? null, ...more });
  await page.clock.setFixedTime(new Date(`${MONDAY}T12:00:00`));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await choose(page, layout);
  return { project, cards: made, at: (card) => page.locator(`[data-calendar-card="${card.id}"]:not(.calendar-plan-row)`), created: async (title) => (await app.store.snapshot(project.id)).tasks.find((t) => t.title === title) };
}
async function choose(page, layout) {
  await (await reveal(page.locator("#calendar-mode"))).selectOption(layout);
  await page.locator({ week: ".calendar-hours-scroll", month: '.calendar[data-layout="month"]', board: ".week-board", agenda: ".calendar-agenda" }[layout]).waitFor();
}
const CARDS = [
  ["soup", "Lentil soup", "meal", MONDAY, "12:30", "13:30"], ["swim", "Swim", "exercise", MONDAY, "08:00", "08:15"],
  ["plan", "Plan the sprint", "task", MONDAY, "09:00", "10:30"], ["lamp", "Repair the lamp", "bug", "2026-11-03"],
  ["run", "Run 5 km", "exercise", "2026-11-10", "08:00", "09:00"],
  ["list", "Write the menu", "bug", null, null, null, { priority: "high" }], ["paint", "Order the paint", "task", null],
];
const mark = (at) => at.locator(".type-mark"), row = (page) => page.getByRole("group", { name: "Card types" });
const type = (page, name) => row(page).getByRole("switch", { name: new RegExp(`^${name}, `) });
// The place of the letters of a name, without its mark.
const letters = (el) => { const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node; while ((node = walk.nextNode())) { if (!node.data.trim() || node.parentElement.closest(".card-key, .sr-only")) continue; const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect().left; } };

test("the icon of the type stands before the name in each layout, and a task has none", { tag: "@gate" }, async ({ page }) => {
  const { cards, at } = await open(page, { cards: CARDS });
  const before = async (card, name, title = ".calendar-card-title", small = false) => {
    await expect(mark(at(card)).first()).toHaveAttribute("title", name);
    const icon = await mark(at(card)).first().locator("svg").boundingBox();
    expect(icon.width).toBe(small ? 12 : 14);
    expect(icon.x + icon.width).toBeLessThanOrEqual(await at(card).first().locator(title).evaluate(letters));
  };
  await before(cards.soup, "Meal");
  await before(cards.lamp, "Bug"); // in the all-day row
  await before(cards.swim, "Exercise", ".calendar-card-title", true); // a tile of 15 minutes
  await expect(at(cards.plan)).toBeVisible();
  await expect(mark(at(cards.plan))).toHaveCount(0);
  await expect(at(cards.soup).locator(".calendar-card-title"), "a screen reader says it too").toHaveAccessibleName(/Lentil soup, 12:30.*, Meal/);
  await expect(at(cards.plan).locator(".calendar-card-title")).not.toHaveAccessibleName(/Task/);
  await choose(page, "month");
  await before(cards.soup, "Meal");
  await expect(mark(at(cards.plan))).toHaveCount(0);
  await choose(page, "agenda");
  await before(cards.soup, "Meal", ".agenda-task");
  await expect(mark(at(cards.plan))).toHaveCount(0);
  await choose(page, "board"); // the Planner had its icon before, also for a task
  await expect(at(cards.soup).locator(".week-board-type")).toHaveCount(1);
  await expect(mark(at(cards.soup))).toHaveCount(0);
});

test("a row of the Unscheduled list has its icon, its name and then its priority", async ({ page }) => {
  const { cards } = await open(page, { cards: CARDS });
  await page.locator("[data-calendar-unscheduled]").click();
  const line = (card) => page.locator(`.calendar-plan-row[data-calendar-card="${card.id}"]`);
  const x = async (at) => (await at.boundingBox()).x;
  const places = [await x(line(cards.list).locator(".type-mark")), await line(cards.list).locator(".agenda-task").evaluate(letters), await x(line(cards.list).locator(".calendar-unscheduled-mark")), await x(line(cards.list).locator(".calendar-dates"))];
  expect(places).toEqual([...places].sort((a, b) => a - b));
  await expect(line(cards.list).locator(".calendar-unscheduled-mark")).toHaveAttribute("title", "Priority: High");
  await expect(line(cards.paint).locator(".type-mark")).toHaveCount(0);
  const [list, types] = [await page.locator(".calendar-unscheduled").boundingBox(), await row(page).boundingBox()];
  expect(list.y, "it opens below the row of types").toBeGreaterThanOrEqual(types.y + types.height);
});

test("the list of the Timeline has the icon too", async ({ page }) => {
  const { project, cards } = await open(page, { cards: CARDS });
  await page.goto(`${app.base}/#project/${project.id}/timeline`);
  const line = (card) => page.locator(`.timeline-row[data-card="${card.id}"]`);
  await expect(line(cards.soup).locator(".timeline-task-open .type-mark")).toHaveAttribute("title", "Meal");
  await expect(line(cards.plan)).toBeVisible();
  await expect(line(cards.plan).locator(".type-mark")).toHaveCount(0);
  expect(await line(cards.soup).locator(".timeline-bar").evaluate((el) => getComputedStyle(el).getPropertyValue("--task-field-color"))).toBe(MEAL);
});

test("a type without a status has the colour of its type, and the others keep the colour of their status", { tag: "@gate" }, async ({ page }) => {
  const { cards, at } = await open(page, { cards: [...CARDS, ["done", "Mow the lawn", "bug", MONDAY, "15:00", "16:00", { status: "done" }], ["eggs", "Eggs", "meal", "2026-11-04"]] });
  const color = (card) => at(card).first().evaluate((el) => getComputedStyle(el).getPropertyValue("--task-field-color").trim());
  const fill = (at) => at.evaluate((el) => getComputedStyle(el).backgroundColor);
  const title = (card) => at(card).locator(".calendar-card-title");
  expect([await color(cards.soup), await color(cards.eggs)]).toEqual([MEAL, MEAL]);
  expect(await fill(title(cards.soup)), "the two kinds of tile have one fill").toBe(await fill(at(cards.eggs)));
  expect(await color(cards.swim), "a type with a status").toBe(await color(cards.plan));
  expect(await fill(title(cards.soup))).not.toBe(await fill(title(cards.plan)));
  expect(await color(cards.done)).not.toBe(await color(cards.plan));
  for (const layout of ["month", "board"]) { await choose(page, layout); expect(await color(cards.soup), layout).toBe(MEAL); }
  await choose(page, "agenda");
  expect(await at(cards.soup).locator(".task-color-dot").evaluate((el) => getComputedStyle(el).getPropertyValue("--task-field-color").trim())).toBe(MEAL);
});

onDevices(["desktop", "phone"], () => {
  test("on a narrow tile the card ID goes away before the name", async ({ page, device }) => {
    const { cards, at } = await open(page, { cards: CARDS, layout: "month" });
    const title = at(cards.plan).locator(".calendar-card-title"), key = title.locator(".card-key");
    await expect(title).toBeVisible();
    if (device === "phone") await expect(key).toBeHidden();
    else await expect(key).toHaveText(cards.plan.key);
    await expect(title, "the full name stays for a screen reader").toHaveAccessibleName(new RegExp(`${cards.plan.key} Plan the sprint`));
    const room = await title.evaluate((el) => el.getBoundingClientRect().right), first = await title.evaluate(letters);
    expect(room - first, "the name has space").toBeGreaterThan(20);
    await choose(page, "week");
    if (device === "phone") await expect(at(cards.plan).locator(".card-key")).toBeHidden();
    else await expect(at(cards.plan).locator(".card-key")).toBeVisible();
  });
});

test("the row of types counts the cards of the period, and a press hides and shows a type", async ({ page }) => {
  const { cards, at } = await open(page, { cards: CARDS });
  await expect(row(page).getByRole("switch")).toHaveText([/Task\s*1/, /Meal\s*1/, /Exercise\s*1/, /Bug\s*1/]);
  await expect(type(page, "Meal")).toBeChecked();
  const unscheduled = page.locator("[data-calendar-unscheduled]");
  await expect(unscheduled).toHaveAccessibleName("Cards with no date: 2");
  await type(page, "Bug").click();
  await expect(type(page, "Bug")).not.toBeChecked();
  await expect(type(page, "Bug"), "the focus stays").toBeFocused();
  await expect(type(page, "Bug").locator("span").first()).toHaveCSS("text-decoration-line", "line-through");
  await expect(type(page, "Bug"), "the number stays").toHaveText(/Bug\s*1/);
  await expect(at(cards.lamp)).toHaveCount(0);
  await expect(at(cards.soup)).toBeVisible();
  await expect(unscheduled).toHaveAccessibleName("Cards with no date: 1");
  // Each layout has the same choice.
  for (const layout of ["month", "board", "agenda"]) {
    await choose(page, layout);
    await expect(type(page, "Bug"), layout).not.toBeChecked();
    await expect(at(cards.lamp), layout).toHaveCount(0);
    await expect(at(cards.soup), layout).toBeVisible();
  }
  await type(page, "Bug").press("Enter");
  await expect(type(page, "Bug")).toBeChecked();
  await expect(at(cards.lamp)).toBeVisible();
});

test("the numbers of the row follow the days", async ({ page }) => {
  await open(page, { cards: CARDS });
  await expect(type(page, "Exercise")).toHaveAccessibleName("Exercise, 1 card");
  const height = (await page.locator(".calendar-hours-scroll").boundingBox()).height;
  await page.locator('[data-feature="month-next"]').click();
  await expect(page.locator(".planning-period h2")).toContainText("9 Nov");
  await expect(type(page, "Exercise")).toHaveAccessibleName("Exercise, 1 card");
  await expect(type(page, "Meal")).toHaveAccessibleName("Meal, 0 cards");
  await expect(type(page, "Task")).toHaveText(/Task\s*0/);
  expect((await page.locator(".calendar-hours-scroll").boundingBox()).height, "the days do not move").toBe(height);
  await choose(page, "month");
  await expect(type(page, "Exercise")).toHaveAccessibleName("Exercise, 2 cards");
});

test("there is no row for one type, and a project without types has no row and no icon", async ({ page }) => {
  const { cards, at, project } = await open(page, { cards: CARDS });
  await type(page, "Meal").click();
  await expect(at(cards.soup)).toHaveCount(0);
  // A filter that leaves one type shows its cards, also if the row had hidden them.
  const filter = await reveal(page.locator("#filter-type"));
  await filter.selectOption("meal");
  await page.keyboard.press("Escape");
  await expect(row(page)).toHaveCount(0);
  await expect(at(cards.soup)).toBeVisible();
  const { project: now } = await app.store.snapshot(project.id);
  await app.store.updateProject(project.id, { revision: now.revision, schema: { ...now.schema, off: ["type"] } });
  await page.reload();
  await expect(at(cards.plan)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  await expect(page.locator("#view-content .type-mark")).toHaveCount(0);
});

test("a new card of a hidden type shows its type again", async ({ page }) => {
  const { at, created, project } = await open(page, { cards: CARDS });
  await type(page, "Task").click();
  await page.locator(`.calendar-all-day [data-feature="date-task"][data-date="2026-11-04"]`).click();
  await page.getByLabel("Event name").fill("Buy a ladder");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await created("Buy a ladder"))?.type).toBe("task");
  await expect(at(await created("Buy a ladder"))).toBeVisible();
  await expect(type(page, "Task")).toBeChecked();
  // The last line of the Unscheduled list makes cards too.
  await type(page, "Task").click();
  await page.locator("[data-calendar-unscheduled]").click();
  await page.locator("#calendar-unscheduled-title").fill("Sort the screws");
  await page.keyboard.press("Enter");
  await expect(page.locator(".calendar-plan-row", { hasText: "Sort the screws" })).toBeVisible();
  await expect(type(page, "Task")).toBeChecked();
  // And New → Card, in the card editor.
  await type(page, "Task").click();
  await newCard(page);
  await page.getByRole("textbox", { name: "Card title" }).fill("Clean the gutter");
  await page.getByRole("button", { name: "Create card", exact: true }).click();
  await expect(page.locator(".calendar-plan-row", { hasText: "Clean the gutter" })).toBeVisible();
  await expect(type(page, "Task")).toBeChecked();
  // A card that comes from another device leaves the type hidden.
  await type(page, "Task").click();
  const before = await type(page, "Task").getAttribute("aria-label");
  await app.store.createTask(project.id, { title: "From the phone", type: "task", start: MONDAY, due: MONDAY });
  await expect(type(page, "Task")).not.toHaveAttribute("aria-label", before);
  await expect(type(page, "Task")).not.toBeChecked();
  await expect(page.locator(".calendar-task", { hasText: "From the phone" })).toHaveCount(0);
});

test("an empty list says that a type is hidden", async ({ page }) => {
  await open(page, { cards: CARDS.filter(([name]) => name !== "paint") });
  await page.locator("[data-calendar-unscheduled]").click();
  await type(page, "Bug").click();
  await expect(page.locator(".calendar-unscheduled-list")).toHaveText("All cards that match are scheduled. A card type is hidden.");
  const found = await reveal(page.locator("#search"));
  await found.fill("lamp");
  await choose(page, "agenda");
  await expect(row(page)).toHaveCount(0); // the search leaves one type, so nothing is hidden
  await expect(page.locator(".calendar-agenda")).toContainText("Repair the lamp");
});

test("the copy of a narrow card under the finger has no ID too", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  const { cards, at } = await open(page, { cards: CARDS, layout: "month" });
  const box = await at(cards.plan).boundingBox();
  expect(box.width).toBeLessThan(130);
  await page.mouse.move(box.x + 30, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 90, { steps: 6 });
  const copy = page.locator(".calendar-drag-preview .calendar-task");
  await expect(copy).toContainText("Plan the sprint");
  expect((await copy.boundingBox()).width).toBeGreaterThan(60);
  await expect(copy.locator(".card-key")).toBeHidden();
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("a card of another project follows the fields of its project", async ({ page }) => {
  const { at, project } = await open(page, { cards: CARDS });
  const other = await app.store.createProject({ title: "Club", key: `CLB${keys}`, organisation: project.organisation, schema: { types: ["task", "bug"], off: ["type"] } });
  const match = await app.store.createTask(other.id, { title: "Play the match", type: "bug", start: MONDAY, due: MONDAY, start_time: "17:00", due_time: "18:00" });
  const now = (await app.store.snapshot(project.id)).project;
  await app.store.updateProject(project.id, { revision: now.revision, data_sources: [{ id: other.id, show: "all" }] });
  await page.reload();
  await expect(at(match)).toBeVisible();
  await expect(mark(at(match))).toHaveCount(0);
  await expect(at(match).locator(".calendar-card-title")).not.toHaveAccessibleName(/Bug/);
  // It shows no type, so the row does not count it, and it stays when its type is hidden.
  await expect(type(page, "Bug")).toHaveAccessibleName("Bug, 1 card");
  await type(page, "Bug").click();
  await expect(at(match)).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ device: "phone" });
  test("the row of types opens with the search, and stays while a type is hidden", { tag: "@touch" }, async ({ page }) => {
    await open(page, { cards: CARDS });
    await expect(page.locator("[data-view-tools]")).toHaveAttribute("aria-expanded", "false");
    await expect(row(page)).toBeHidden();
    await page.locator("[data-view-tools]").click();
    await expect(row(page)).toBeVisible();
    expect((await type(page, "Meal").boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await type(page, "Meal").click();
    await page.locator("[data-view-tools]").click();
    await expect(row(page), "a hidden type says so").toBeVisible();
    await type(page, "Meal").click();
    await expect(row(page)).toBeHidden();
  });
});

test("Settings has an icon for a meal and one for sport", async ({ page }) => {
  const { project } = await open(page, { schema: { types: ["task", "dinner"], type_icons: { dinner: "meal" } } });
  await page.goto(`${app.base}/#project/${project.id}/settings/hierarchy`);
  const choice = page.getByLabel("Dinner icon");
  await expect(choice).toHaveValue("meal");
  await expect(choice.locator("option", { hasText: "Exercise" })).toHaveCount(1);
  const path = (name) => page.locator(`.type-icon-choice:has([data-type-icon="${name}"]) [data-select-symbol-preview] path`).getAttribute("d");
  expect(await path("dinner")).not.toBe(await path("task"));
});
