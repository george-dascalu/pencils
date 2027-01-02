// The Week look of a tracker: a place for each meal of each day, which a person fills, copies and drags.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { addDays } from "../../public/tracker-model.js";

const MONDAY = "2027-01-04", day = (n) => addDays(MONDAY, n), TODAY = day(2), LOG = ["Breakfast: text", "Lunch: text", "Dinner: text"];
// The week before: soup three times, and a place with a comma.
const BEFORE = `Our plan.\n\n- ${day(-7)} Lunch: Soup\n- ${day(-5)} Breakfast: Eggs, Lunch: Soup\n- ${day(-4)} Dinner: Rice, beans\n- ${day(-3)} Lunch: Soup, Dinner: Pizza\n`;
const app = useApp(async (store) => {
  const { id } = await store.createProject({ title: "Kitchen", key: "KIT" });
  await store.createDocument(id, { title: "Bean chilli", body: "Beans and peppers.\n" });
  const { id: other } = await store.createProject({ title: "Garden", key: "GAR" });
  return { project: id, other };
});
// Each test has a plan of its own, in a project with one tracker of another look.
const plan = (name, body = BEFORE, more = {}) => app.store.mutate(() => app.store.createTask(app.project, { title: name, type: "tracker", log: LOG, show: "week", body, ...more }));
const now = async ({ id }) => (await app.store.children(app.project, "tasks")).items.find((one) => one.id === id);
const text = async (one) => (await now(one)).body;
const drop = async (one) => { const { id, revision } = await now(one); await app.store.mutate(() => app.store.updateTask(app.project, id, { revision, archived: true })); };
const week = (page, name) => page.getByRole("region", { name, exact: true });
const cell = (page, name, field, date) => week(page, name).locator(`.week-cell[data-day="${date}"][data-field="${field}"]`);
const press = (page, ...place) => cell(page, ...place).getByRole("button", { name: /:/ }).click();
const input = (page) => page.locator(".week-input");
const go = async (page, name) => { await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`)); await page.goto(`${app.base}/#project/${app.project}/overview`); await expect(week(page, name)).toBeVisible(); };
const saved = (one) => expect.poll(() => text(one));
let made;
test.afterEach(async () => { if (made) await drop(made); made = null; });
const start = async (page, { title }, ...more) => { const name = `Plan ${title.length}-${test.info().workerIndex}-${test.info().retry}`; made = await plan(name, ...more); await go(page, name); return [made, name]; };

onDevices(["desktop", "phone"], () => {
  test("a person fills the places one after the other, and each goes to its day", async ({ page }, info) => {
    const [one, name] = await start(page, info);
    await press(page, name, "Dinner", day(2));
    await input(page).fill("Fish, rice and peas");
    await input(page).press("Enter");
    // The next empty place is open at once, before the server has the one before it.
    await expect(cell(page, name, "Breakfast", day(3)).locator("input")).toBeFocused();
    await page.keyboard.type("Porridge");
    await page.keyboard.press("Enter");
    await expect(cell(page, name, "Lunch", day(3)).locator("input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(input(page)).toHaveCount(0);
    await expect(cell(page, name, "Lunch", day(3)).getByRole("button")).toBeFocused();
    await expect(cell(page, name, "Dinner", day(2))).toContainText("Fish, rice and peas");
    await saved(one).toBe(`${BEFORE}- ${day(2)} Dinner: Fish, rice and peas\n- ${day(3)} Breakfast: Porridge\n`);
    // A place with no words is empty again, and Undo gives the words back.
    await press(page, name, "Breakfast", day(3));
    await expect(input(page)).toHaveValue("Porridge");
    await input(page).fill("");
    await input(page).press("Enter");
    await saved(one).toBe(`${BEFORE}- ${day(2)} Dinner: Fish, rice and peas\n`);
    await page.getByRole("button", { name: "Undo" }).click();
    await saved(one).toContain(`- ${day(3)} Breakfast: Porridge\n`);
  });

  test("earlier meals help, and the most frequent is first", async ({ page }, info) => {
    const [one, name] = await start(page, info);
    await press(page, name, "Lunch", day(4));
    const list = page.getByRole("listbox", { name: "Lunch from before" });
    await expect(list.getByRole("option").first()).toHaveText("Soup3 times");
    await input(page).fill("bea");
    await expect(list.getByRole("option")).toHaveText(["Rice, beans"]); // a dinner: the number counts only lunches
    await list.getByRole("option").click();
    await saved(one).toContain(`- ${day(4)} Lunch: Rice, beans\n`);
    await press(page, name, "Lunch", day(5));
    await page.keyboard.press("ArrowDown");
    await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await saved(one).toContain(`- ${day(5)} Lunch: Soup\n`);
  });

  test("Copy last week fills only the empty places from today", async ({ page }, info) => {
    const mine = `${BEFORE}- ${day(4)} Lunch: Salad\n`, [one, name] = await start(page, info, mine);
    await week(page, name).getByRole("button", { name: "Copy last week" }).click();
    const full = `${BEFORE}- ${day(2)} Breakfast: Eggs, Lunch: Soup\n- ${day(3)} Dinner: Rice, beans\n- ${day(4)} Lunch: Salad, Dinner: Pizza\n`;
    await saved(one).toBe(full);
    await expect(page.locator(".toast, #toasts").filter({ hasText: "4 places are filled from last week." }).first()).toBeVisible();
    await expect(week(page, name).getByRole("button", { name: "Copy last week" })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await saved(one).toBe(mine);
  });

  test("a link opens its recipe, and a press next to it changes the place", async ({ page }, info) => {
    const [, name] = await start(page, info, `- ${day(3)} Dinner: [[Bean chilli]], bread\n- ${day(4)} Dinner: [[No recipe]]\n`);
    await expect(cell(page, name, "Dinner", day(4))).toContainText("No recipe");
    await expect(cell(page, name, "Dinner", day(4)).locator(".text-link")).toHaveCount(0);
    await press(page, name, "Dinner", day(4));
    await expect(input(page)).toHaveValue("[[No recipe]]");
    await page.keyboard.press("Escape");
    await cell(page, name, "Dinner", day(3)).getByRole("button", { name: "Bean chilli", exact: true }).click();
    await expect(page).toHaveURL(/document/);
    await expect(page.getByText("Beans and peppers.").first()).toBeVisible();
  });
});

onDevices(["desktop", "phone", "ipad"], (device) => {
  test("the week fits the screen", async ({ page }, info) => {
    const [, name] = await start(page, info, `${BEFORE}- ${day(0)} Dinner: Pasta\n- ${day(3)} Dinner: A very long name of a meal with many parts, potatoes, carrots, peas and gravy\n`);
    const section = week(page, name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await section.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const monday = cell(page, name, "Dinner", day(0)), box = (locator) => locator.boundingBox();
    if (device === "phone") {
      // The list starts with today, and the days before it come with a press.
      await expect(monday).toBeHidden();
      await section.getByRole("button", { name: "Show the days before today" }).click();
      await expect(monday).toContainText("Pasta");
      expect((await box(cell(page, name, "Lunch", day(0)))).y).toBeLessThan((await box(monday)).y);
    } else {
      await expect(monday).toContainText("Pasta");
      await expect(section.getByRole("button", { name: /days before today/ })).toBeHidden();
      expect((await box(cell(page, name, "Dinner", day(6)))).y).toBe((await box(monday)).y);
      expect((await box(cell(page, name, "Dinner", day(6)))).x).toBeGreaterThan((await box(monday)).x);
    }
    if (device !== "desktop") for (const control of await section.locator("button:visible").all()) expect((await box(control)).height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath(`week-${device}.png`) });
  });
});

const box = async (locator) => { const { x, y, width, height } = await locator.boundingBox(); return [x + width / 2, y + height / 2]; };
const message = (page, words) => page.getByRole("status").or(page.getByRole("alert")).filter({ hasText: words }).first();

test("a drag moves a meal, a drag on a meal changes the two, and Escape leaves both", async ({ page }, info) => {
  const [one, name] = await start(page, info, `- ${day(2)} Lunch: Soup\n- ${day(3)} Dinner: Pizza\n`);
  const drag = async (from, to, end) => {
    const [x, y] = await box(cell(page, name, ...from)), [toX, toY] = await box(cell(page, name, ...to));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(toX, toY, { steps: 6 });
    await expect(cell(page, name, ...to)).toHaveClass(/week-target/);
    await expect(page.locator(".week-ghost")).toBeVisible();
    await end();
    await expect(page.locator(".week-ghost")).toHaveCount(0);
  };
  await drag(["Lunch", day(2)], ["Lunch", day(4)], () => page.mouse.up());
  await expect(input(page)).toHaveCount(0);
  await saved(one).toBe(`- ${day(3)} Dinner: Pizza\n- ${day(4)} Lunch: Soup\n`);
  await drag(["Dinner", day(3)], ["Lunch", day(4)], () => page.mouse.up());
  await saved(one).toBe(`- ${day(3)} Dinner: Soup\n- ${day(4)} Lunch: Pizza\n`);
  await page.getByRole("button", { name: "Undo" }).click();
  await saved(one).toBe(`- ${day(3)} Dinner: Pizza\n- ${day(4)} Lunch: Soup\n`);
  await drag(["Dinner", day(3)], ["Breakfast", day(5)], async () => { await page.keyboard.press("Escape"); await page.mouse.up(); });
  await expect(cell(page, name, "Dinner", day(3))).toContainText("Pizza");
  expect(await text(one)).toBe(`- ${day(3)} Dinner: Pizza\n- ${day(4)} Lunch: Soup\n`);
});

const touch = async (page) => {
  const cdp = await page.context().newCDPSession(page), send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  return { down: (at) => send("touchStart", [at]), move: (at) => send("touchMove", [at]), up: () => send("touchEnd", []) };
};
onDevices(["phone"], () => {
  test("a finger that holds a meal moves it, and a swipe on a meal scrolls the page", async ({ page }, info) => {
    const [one, name] = await start(page, info, `- ${day(3)} Lunch: Soup\n`), finger = await touch(page), from = cell(page, name, "Lunch", day(3));
    const here = await box(from), to = cell(page, name, "Dinner", day(3)), there = await box(to);
    await finger.down(here);
    await expect(page.locator(".week-ghost")).toBeVisible();
    for (let i = 1; i <= 5; i++) await finger.move([there[0], here[1] + (there[1] - here[1]) * i / 5]);
    await expect(to).toHaveClass(/week-target/);
    await finger.up();
    await saved(one).toBe(`- ${day(3)} Dinner: Soup\n`);
    const top = () => to.evaluate((el) => el.getBoundingClientRect().top), before = await top(), [x, y] = await box(to);
    await finger.down([x, y]);
    for (let i = 1; i <= 6; i++) await finger.move([x, y - i * 20]);
    await finger.up();
    await expect.poll(top).toBeLessThan(before - 40);
    await expect(page.locator(".week-ghost")).toHaveCount(0);
    await expect(input(page)).toHaveCount(0);
  });
});

test("a meal that another device changed stays, and the person hears about it", async ({ page }, info) => {
  const [one, name] = await start(page, info, `- ${day(3)} Dinner: Pizza\n`);
  await press(page, name, "Dinner", day(3));
  await input(page).fill("Fish");
  await app.store.mutate(() => app.store.logTask(app.project, one.id, { set: [{ day: day(3), field: "Dinner", from: "Pizza", to: "Curry" }] }));
  await input(page).press("Enter");
  await expect(message(page, "Dinner of this day has other words now. Not saved: Dinner, 7 Jan: Fish")).toBeVisible();
  await expect(cell(page, name, "Dinner", day(3))).toContainText("Curry");
  expect(await text(one)).toBe(`- ${day(3)} Dinner: Curry\n`);
});

test("a meal that does not get to the server can go a second time", async ({ page }, info) => {
  const [one, name] = await start(page, info, "");
  await page.route("**/log", (route) => route.abort());
  await press(page, name, "Dinner", day(3));
  await input(page).fill("Fish");
  await input(page).press("Enter");
  await page.keyboard.press("Escape");
  await expect(message(page, "Not saved: Dinner, 7 Jan: Fish")).toBeVisible();
  await expect(cell(page, name, "Dinner", day(3))).not.toContainText("Fish");
  await page.unroute("**/log");
  await page.getByRole("button", { name: "Try again" }).click();
  await saved(one).toBe(`- ${day(3)} Dinner: Fish\n`);
  await expect(cell(page, name, "Dinner", day(3))).toContainText("Fish");
});

test("words that the line cannot hold stay in their place, with the reason", async ({ page }, info) => {
  const [one, name] = await start(page, info, "");
  await press(page, name, "Lunch", day(3));
  await input(page).fill("Soup, dinner: cake");
  await input(page).press("Enter");
  await expect(message(page, "Write them in a different way")).toBeVisible();
  await expect(input(page)).toHaveValue("Soup, dinner: cake");
  await input(page).fill("Soup, then cake");
  await input(page).press("Enter");
  await saved(one).toBe(`- ${day(3)} Lunch: Soup, then cake\n`);
});

onDevices(["desktop", "phone"], () => {
  test("words that wait for Enter are not lost when the page changes", async ({ page }, info) => {
    const [one, name] = await start(page, info, "");
    await press(page, name, "Lunch", day(3));
    await input(page).fill("Soup");
    await page.evaluate(() => { location.hash = location.hash.replace("overview", "list"); });
    await saved(one).toBe(`- ${day(3)} Lunch: Soup\n`);
    // Words that no line can hold are named, and the week works after them.
    await page.evaluate(() => { location.hash = location.hash.replace("list", "overview"); });
    await press(page, name, "Lunch", day(4));
    await input(page).fill("Soup, dinner: cake");
    await page.evaluate(() => { location.hash = location.hash.replace("overview", "list"); });
    await expect(message(page, "Not saved: Lunch, 8 Jan: Soup, dinner: cake")).toBeVisible();
    await page.evaluate(() => { location.hash = location.hash.replace("list", "overview"); });
    await press(page, name, "Lunch", day(4));
    await expect(input(page)).toHaveValue("");
  });
});

test("a late save of a card does not take the field away, and the words go on", async ({ page }, info) => {
  const [one, name] = await start(page, info, ""), dialog = page.locator(".task-dialog");
  let go;
  await page.route(`**/tasks/${one.id}`, async (route) => { await new Promise((resolve) => { go = resolve; }); await route.continue(); });
  await week(page, name).getByRole("button", { name, exact: true }).click();
  await dialog.locator(".title-input").fill(`${name} B`);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.locator(`.week-cell[data-day="${day(3)}"][data-field="Lunch"] .week-open`).click();
  await page.keyboard.type("Len");
  await expect.poll(() => !!go).toBe(true);
  go();
  await expect(week(page, `${name} B`)).toBeVisible();
  await page.keyboard.type("til soup");
  await expect(input(page)).toHaveValue("Lentil soup");
  await page.keyboard.press("Enter");
  await saved(one).toBe(`- ${day(3)} Lunch: Lentil soup\n`);
});

test("a press on another place does not put old words over a change of another device", async ({ page }, info) => {
  const [one, name] = await start(page, info, `- ${day(3)} Dinner: Pizza\n`);
  let go;
  await page.route("**/log", async (route) => { await new Promise((resolve) => { go = resolve; }); await route.continue(); });
  await press(page, name, "Lunch", day(3));
  await input(page).fill("Soup");
  await press(page, name, "Dinner", day(3));
  await app.store.mutate(() => app.store.logTask(app.project, one.id, { set: [{ day: day(3), field: "Dinner", from: "Pizza", to: "Curry" }] }));
  await expect.poll(() => !!go).toBe(true);
  const answer = page.waitForResponse("**/log");
  go();
  await (await answer).finished();
  await saved(one).toBe(`- ${day(3)} Lunch: Soup, Dinner: Curry\n`);
  await page.unroute("**/log");
  await input(page).fill("Fish");
  await press(page, name, "Lunch", day(4));
  await expect(message(page, "Not saved: Dinner, 7 Jan: Fish")).toBeVisible();
  await expect(cell(page, name, "Lunch", day(4)).locator("input")).toBeFocused();
  await expect(cell(page, name, "Dinner", day(3))).toContainText("Curry");
  expect(await text(one)).toBe(`- ${day(3)} Lunch: Soup, Dinner: Curry\n`);
});

test("Try again after a change of project saves the meal in its own project, and the page asks before it closes", async ({ page }, info) => {
  const [one, name] = await start(page, info, "");
  await page.route("**/log", (route) => route.abort());
  await press(page, name, "Dinner", day(3));
  await input(page).fill("Fish");
  const asks = () => page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
  expect(await asks(), "words that are not sent").toBe(true);
  await input(page).press("Enter");
  await page.keyboard.press("Escape");
  await expect(message(page, "Not saved: Dinner, 7 Jan: Fish")).toBeVisible();
  expect(await asks()).toBe(false);
  await page.unroute("**/log");
  await page.evaluate((id) => { location.hash = `#project/${id}/overview`; }, app.other);
  await expect(week(page, name)).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await saved(one).toBe(`- ${day(3)} Dinner: Fish\n`);
});

test("the list of earlier meals stays open while a person types, and an input method can confirm with Enter", async ({ page }, info) => {
  const [, name] = await start(page, info);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await press(page, name, "Lunch", day(3));
  const list = page.locator(".week-menu");
  await expect(list).toHaveCSS("opacity", "1");
  await list.evaluate((el) => { el.dataset.first = ""; });
  await page.keyboard.type("So");
  await expect(list.getByRole("option")).toHaveText(["Soup3 times"]);
  await expect(list).toHaveAttribute("data-first", "");
  await input(page).evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true })));
  await expect(cell(page, name, "Lunch", day(3)).locator("input")).toBeFocused();
});

onDevices(["phone"], () => {
  test("a card that comes again after a meal stays at its place", async ({ page }, info) => {
    const [one, name] = await start(page, info, "Our plan.\n"), dialog = page.locator(".task-dialog");
    await week(page, name).getByRole("button", { name, exact: true }).click();
    const sunday = dialog.locator(`.week-cell[data-day="${day(6)}"][data-field="Dinner"]`), top = () => sunday.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    await sunday.scrollIntoViewIfNeeded();
    await sunday.getByRole("button").click();
    await page.keyboard.type("Fish");
    const before = await top();
    await page.keyboard.press("Enter");
    await saved(one).toContain("Dinner: Fish");
    await expect(dialog.locator(".task-description")).toContainText("Dinner: Fish");
    await expect(sunday).toContainText("Fish");
    expect(Math.abs(await top() - before)).toBeLessThanOrEqual(2);
  });
});

test("New → Tracker has a start for a meal plan, and a person can add a snack", async ({ page }, info) => {
  await start(page, info, "");
  await page.locator(".topbar .new-menu > summary:visible").first().click();
  await page.locator('.topbar .new-menu-panel:visible [data-tracker="new"]').click();
  const form = page.locator("#tracker-form"), name = `Meals ${info.retry}${info.workerIndex}`;
  await form.getByRole("radio", { name: "Meal plan" }).check();
  await expect(form.getByLabel("Name", { exact: true })).toHaveValue("Meal plan");
  await expect(form.getByRole("radio", { name: "Week", exact: true })).toBeChecked();
  await expect(form.locator(".tracker-goal-row")).toBeHidden();
  await form.getByLabel("Name", { exact: true }).fill(name);
  await form.getByRole("button", { name: "Add a field" }).click();
  await form.getByLabel("Name of the field").last().fill("Snack");
  await form.getByRole("button", { name: "Create tracker" }).click();
  await expect(page.locator(".task-dialog .week-cell")).toHaveCount(28);
  const { tasks } = await app.store.snapshot(app.project), one = tasks.find((task) => task.title === name);
  expect([one.log, one.show, one.goal ?? null]).toEqual([[...LOG, "Snack: text"], "week", null]);
  await drop(one);
});

test("the week wears the theme, and today and the place in edit are clear @gate", async ({ page }, info) => {
  const [, name] = await start(page, info, ""), style = (locator, property) => locator.evaluate((el, name) => getComputedStyle(el)[name], property);
  const token = (name) => page.evaluate((one) => { const el = document.body.appendChild(document.createElement("i")); el.style.background = `var(${one})`; const color = getComputedStyle(el).backgroundColor; el.remove(); return color; }, name);
  const section = week(page, name);
  expect(await style(section.locator(".today .week-short b"), "backgroundColor")).toBe(await token("--hl"));
  expect(await style(cell(page, name, "Lunch", TODAY), "backgroundColor")).toBe(await token("--hl-wash"));
  expect(await style(cell(page, name, "Lunch", day(5)), "backgroundColor")).toBe(await token("--weekend-shade"));
  // Seven equal columns.
  const widths = await section.locator('.week-cell[data-field="Lunch"]').evaluateAll((cells) => cells.map((el) => Math.round(el.getBoundingClientRect().width)));
  expect(widths).toHaveLength(7);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  await press(page, name, "Lunch", TODAY);
  expect([await style(input(page), "backgroundColor"), await style(input(page), "outlineStyle")]).toEqual([await token("--edit-fill"), "none"]);
});

test("in an open card, a meal and the words of the card stay together", async ({ page }, info) => {
  const [one, name] = await start(page, info, "Our plan.\n"), dialog = page.locator(".task-dialog");
  await week(page, name).getByRole("button", { name, exact: true }).click();
  const inside = (field, date) => dialog.locator(`.week-cell[data-day="${date}"][data-field="${field}"]`);
  await expect(dialog.locator(".tracker-week")).toBeVisible();
  const description = dialog.locator('.task-description [contenteditable="true"]').first();
  await description.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" For two.");
  await inside("Dinner", day(3)).getByRole("button").click();
  await page.keyboard.type("Fish");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await saved(one).toBe(`Our plan. For two.\n\n- ${day(3)} Dinner: Fish\n`);
  await expect(description).toContainText("Dinner: Fish");
  // A title that a person types while a meal is on its way stays.
  let go;
  await page.route("**/log", async (route) => { await new Promise((resolve) => { go = resolve; }); await route.continue(); });
  await inside("Dinner", day(4)).getByRole("button").click();
  await page.keyboard.type("Rice");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const title = dialog.locator(".title-input");
  await title.fill(`${name} for us`);
  await expect.poll(() => !!go).toBe(true);
  go();
  await saved(one).toContain("Dinner: Rice");
  await expect(title).toHaveValue(`${name} for us`);
  // A press on the text ends the title, and the text comes with the new meal in it.
  await page.mouse.click(...await box(dialog.locator(".task-description")));
  await expect(description).toContainText("Dinner: Rice");
  await expect.poll(async () => (await now(one)).title).toBe(`${name} for us`);
  expect(await text(one)).toBe(`Our plan. For two.\n\n- ${day(3)} Dinner: Fish\n- ${day(4)} Dinner: Rice\n`);
});

test("a comment that is not sent yet stays when a meal comes in the open card", async ({ page }, info) => {
  const [one, name] = await start(page, info, ""), dialog = page.locator(".task-dialog");
  await week(page, name).getByRole("button", { name, exact: true }).click();
  await page.locator('[data-feature="task-comments"]').click();
  const comment = page.locator(".task-comments-panel [contenteditable=true]").first();
  await comment.click();
  await page.keyboard.type("Buy bread");
  await dialog.locator(`.week-cell[data-day="${day(3)}"][data-field="Dinner"] .week-open`).click();
  await page.keyboard.type("Fish");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await saved(one).toBe(`- ${day(3)} Dinner: Fish\n`);
  await expect(dialog.locator(`.week-cell[data-day="${day(3)}"][data-field="Dinner"]`)).toContainText("Fish");
  await expect(comment).toContainText("Buy bread");
  await expect(message(page, "after you send or remove your comment")).toBeVisible();
});

test("a meal stays on the page when the clock of another device was ahead", async ({ page }, info) => {
  const [one, name] = await start(page, info, "");
  await page.route("**/log", async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: { ...await response.json(), updated: "2020-01-01T00:00:00.000Z" } }); });
  await press(page, name, "Lunch", day(3));
  await page.keyboard.type("Fish");
  const answer = page.waitForResponse("**/log");
  await page.keyboard.press("Enter"); // the next place is open, so no refresh comes
  await (await answer).finished();
  await saved(one).toContain("Fish");
  await expect.poll(() => page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(false);
  await expect(cell(page, name, "Lunch", day(3))).toContainText("Fish", { timeout: 300 });
});

test("words in a place are saved when the page goes to the background", async ({ page }, info) => {
  const [one, name] = await start(page, info, "");
  await press(page, name, "Lunch", day(3));
  await page.keyboard.type("Fish");
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await saved(one).toBe(`- ${day(3)} Lunch: Fish\n`);
});
