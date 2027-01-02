// The owner, 2 January 2027 (F0.25-27): "Let's have a tracker for each year, then use your recommendations". The entries of
// trackers show in the Calendar, one line for each tracker and day, and Log is there and in New.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const NOW = "2027-03-10T12:00:00"; // a Wednesday
const seed = async (store, title, more = {}) => {
  const project = await store.createProject({ title, ...more }), make = (name, rest) => store.createTask(project.id, { title: name, type: "tracker", ...rest });
  return {
    id: project.id,
    food: await make("Cat food 2027", { log: ["Food: g"], show: "total", goal: 200, per: "day", body: "- 2027-03-08 07:00 40 g\n- 2027-03-08 18:00 60 g, all of it\n- 2027-03-09 07:00 50 g\n" }),
    before: await make("Cat food 2026", { log: ["Food: g"], show: "total", body: "- 2026-12-31 07:00 45 g\n" }),
    weight: await make("Weight 2027", { log: ["Weight: kg"], show: "line", body: "- 2027-03-09 07:12 71.4 kg\n- 2027-03-10 07:05 71.1 kg\n" }),
    meals: await make("Meal plan", { log: ["Lunch: text", "Dinner: text"], show: "week", body: "- 2027-03-11 Lunch: Rice, beans, Dinner: [[Lentil soup]]\n" }),
    dig: await store.createTask(project.id, { title: "Dig the bed", start: "2027-03-09", due: "2027-03-09" }),
    late: await store.createTask(project.id, { title: "Order seeds" }),
  };
};
// A test that logs makes a project of its own.
const app = useApp(async (store) => ({ place: await seed(store, "Life") }));
const line = (page, name, day) => page.locator(`.calendar-entry [data-day="${day}"]`, { hasText: name }).filter({ visible: true });
const panel = (page) => page.locator(".document-panel");
const textOf = async (place, card) => (await app.store.children(place.id, "tasks")).items.find((one) => one.id === card.id).body;
async function open(page, place, mode = "week", now = NOW) {
  await page.clock.setFixedTime(new Date(now));
  await page.goto(`${app.base}/#project/${place.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await expect(page.locator({ week: ".calendar-hours-scroll", month: ".calendar-week", agenda: ".calendar-agenda", board: ".week-board-scroll" }[mode]).first()).toBeVisible();
}
async function menu(page) {
  await page.locator("[data-new-menu] > summary").filter({ visible: true }).click();
  return page.locator("[data-new-menu][open] .new-menu-panel");
}

test("Week has one line for each tracker and day, above the hours and below the cards @gate", async ({ page }) => {
  await open(page, app.place);
  await expect(line(page, "Cat food", "2027-03-08")).toHaveText("Cat food100 g, 2×");
  await expect(line(page, "Cat food", "2027-03-09")).toHaveText("Cat food50 g");
  await expect(line(page, "Weight", "2027-03-09")).toHaveText("Weight71.4 kg");
  await expect(line(page, "Meal plan", "2027-03-11")).toHaveText("Meal planRice, beans, Lentil soup");
  // Today has a place to log for each tracker without an entry. A plan is not a thing to log, and no other day asks.
  await expect(line(page, "Cat food", "2027-03-10")).toHaveText("Cat foodLog");
  await expect(line(page, "Weight", "2027-03-10")).toHaveText("Weight71.1 kg");
  await expect(page.locator(".calendar-entry-log")).toHaveCount(1);
  // The days of one tracker are in one row, and the card is above them.
  const top = async (locator) => Math.round((await locator.boundingBox()).y);
  const food = await top(line(page, "Cat food", "2027-03-08"));
  expect(await top(line(page, "Cat food", "2027-03-09"))).toBe(food);
  expect(await top(line(page, "Cat food", "2027-03-10"))).toBe(food);
  expect(await top(page.locator(`.calendar-all-day [data-calendar-card="${app.place.dig.id}"]`))).toBeLessThan(food);
  // A line has the quiet look of a note, and the dashed edge says that there is nothing yet.
  await expect(line(page, "Cat food", "2027-03-10").locator("xpath=..")).toHaveCSS("border-top-style", "dashed");
  await expect(line(page, "Weight", "2027-03-10").locator("xpath=..")).toHaveCSS("border-top-style", "solid");
  // An entry is no card to plan.
  await page.locator("[data-calendar-unscheduled]").click();
  await expect(page.locator(".calendar-unscheduled .agenda-task")).toHaveText([/Order seeds/]);
});

test("Month stays for the cards, and the Planner has one row for the trackers", async ({ page }) => {
  await open(page, app.place, "month");
  await expect(page.locator(`[data-calendar-card="${app.place.dig.id}"]`)).toBeVisible();
  await expect(page.locator(".calendar-entry")).toHaveCount(0);
  await open(page, app.place, "board");
  const row = page.locator('.week-board-row[data-row="trackers"]');
  await expect(row.getByRole("rowheader")).toHaveText("Trackers");
  await expect(row.locator(".calendar-entry").filter({ visible: true })).toHaveCount(6);
  // The row is as high as its lines, and the cards have the rest.
  const box = await row.boundingBox(), last = await line(page, "Weight", "2027-03-10").boundingBox();
  expect(box.y + box.height - last.y - last.height).toBeLessThan(12);
  await expect(page.locator('.week-board-row:not([data-row="trackers"]) .calendar-entry')).toHaveCount(0);
});

onDevices(["desktop", "phone"], () => {
  test("a press on a line shows the entries of that day, and Log adds one there", async ({ page }) => {
    const place = await seed(app.store, "Life with a log");
    await open(page, place, "agenda");
    const day = page.locator('.agenda-day[data-calendar-date="2027-03-08"]');
    await expect(day.locator(".calendar-entry")).toHaveCount(1);
    await line(page, "Cat food", "2027-03-08").click();
    await expect(panel(page).getByRole("heading")).toHaveText(/^Cat food, .*8/);
    await expect(panel(page).locator(".tracker-entries li")).toHaveText([/40 g.*07:00/, /60 g.*all of it.*18:00/]);
    await panel(page).getByRole("button", { name: "Log", exact: true }).click();
    const log = page.locator(".tracker-log");
    await expect(log.locator("[name=day]")).toHaveValue("2027-03-08");
    await expect(log.locator("[name=time]")).toHaveValue(""); // the time of now says nothing about that day
    await log.getByLabel("Food").fill("25");
    await log.getByRole("button", { name: "Log", exact: true }).click();
    await expect(line(page, "Cat food", "2027-03-08")).toHaveText("Cat food125 g, 3×");
    expect(await textOf(place, place.food)).toContain("\n- 2027-03-08 25 g\n");
    // An entry opens from there, and it can go.
    await line(page, "Cat food", "2027-03-08").click();
    await panel(page).getByRole("button", { name: /60 g/ }).click();
    await page.locator("[data-tracker-delete]").click();
    await expect(line(page, "Cat food", "2027-03-08")).toHaveText("Cat food65 g, 2×");
  });

  test("the line of today logs with the time of now, and the panel stays on the screen", async ({ page, device }) => {
    const place = await seed(app.store, "Life today");
    await open(page, place);
    await line(page, "Cat food", "2027-03-10").click();
    const log = page.locator(".tracker-log");
    await expect(log.locator("[name=day]")).toHaveValue("2027-03-10");
    await expect(log.locator("[name=time]")).toHaveValue("12:00");
    await expect(log.getByLabel("Food")).toHaveValue("50");
    const box = await panel(page).boundingBox(), { width, height } = page.viewportSize();
    expect([box.x >= 0, box.x + box.width <= width, box.y + box.height <= height]).toEqual([true, true, true]);
    await log.getByRole("button", { name: "Log", exact: true }).click();
    await expect(line(page, "Cat food", "2027-03-10")).toHaveText("Cat food50 g");
    await expect(page.locator(".calendar-entry-log")).toHaveCount(0);
    await expect(line(page, "Cat food", "2027-03-10")).toBeFocused();
    // A day is narrow on a phone, so the name is above the value there.
    await expect(line(page, "Cat food", "2027-03-10")).toHaveCSS("flex-direction", device === "phone" ? "column" : "row");
    expect(await textOf(place, place.food)).toMatch(/- 2027-03-10 12:00 50 g\n$/);
  });

  test("New logs in each tracker of this year, the last used one first, and Overview has the button on its tile", async ({ page }) => {
    const place = await seed(app.store, "Life with New");
    await open(page, place);
    let list = await menu(page);
    await expect(list.locator('[data-tracker="log"]')).toHaveText(["Log Weight", "Log Cat food"]);
    await list.getByRole("button", { name: "Log Cat food" }).click();
    await expect(panel(page).getByRole("heading")).toHaveText("Cat food 2027");
    await page.locator(".tracker-log").getByLabel("Food").fill("30");
    await page.locator(".tracker-log").getByRole("button", { name: "Log", exact: true }).click();
    await expect(line(page, "Cat food", "2027-03-10")).toHaveText("Cat food30 g");
    list = await menu(page);
    await expect(list.locator('[data-tracker="log"]')).toHaveText(["Log Cat food", "Log Weight"]);
    await page.keyboard.press("Escape");
    await page.goto(`${app.base}/#project/${place.id}/overview`);
    await expect(page.getByRole("region", { name: "Weight 2027" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Cat food 2026" })).toHaveCount(0); // the tracker of this year has its place
    list = await menu(page);
    await expect(list.locator('[data-tracker="log"]')).toHaveCount(0);
  });
});

test("the card opens from the panel of a day, and the focus comes back to the line", async ({ page }) => {
  await open(page, app.place, "agenda");
  await line(page, "Cat food", "2027-03-08").click();
  await panel(page).getByRole("button", { name: "Open the card" }).click();
  await expect(page.locator(".task-dialog .tracker")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".task-dialog")).toHaveCount(0);
  await expect(line(page, "Cat food", "2027-03-08")).toBeFocused();
});

test("a new event of a whole day, and a card of a day that comes into view, are above the lines", async ({ page }) => {
  const place = await seed(app.store, "Life with a new event");
  for (const title of ["Sow peas", "Sow beans"]) await app.store.createTask(place.id, { title, start: "2027-03-15", due: "2027-03-15" });
  // The same three trackers on that day too: then the strip has the same number of rows as before.
  for (const [card, words] of [[place.food, "40 g"], [place.weight, "71 kg"], [place.meals, "Dinner: Soup"]]) await app.store.updateTask(place.id, card.id, { revision: card.revision, body: `${card.body}- 2027-03-15 ${words}\n` });
  await open(page, place);
  // In one step: the strip can draw itself again between two of them.
  const above = (cards, count, day) => page.evaluate(([cards, count, day]) => {
    const tops = (all) => [...all].map((el) => el.getBoundingClientRect().top), found = tops([...document.querySelectorAll(`.calendar-all-day ${cards}`)].filter((el) => cards.includes("draft") || el.textContent.includes("Sow")));
    return found.length === count && Math.max(...found) < Math.min(...tops(document.querySelectorAll(`.calendar-all-day .calendar-entry [data-day="${day}"]`)));
  }, [cards, count, day]);
  await page.locator('.calendar-all-day .calendar-day[data-calendar-date="2027-03-09"] > button').first().click();
  const draft = page.locator(".calendar-all-day .calendar-week-draft");
  await expect(draft).toBeVisible();
  await expect.poll(() => above(".calendar-week-draft", 1, "2027-03-09")).toBe(true);
  await page.keyboard.press("Escape");
  await expect(draft).toHaveCount(0);
  const week = page.locator(".calendar-hours-scroll");
  await week.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator(".planning-period h2")).toHaveText("13 Mar – 19 Mar 2027");
  await expect.poll(() => above("[data-calendar-card]", 2, "2027-03-15")).toBe(true);
});

test("a plan opens at the week of its line", async ({ page }) => {
  await open(page, app.place, "agenda");
  await line(page, "Meal plan", "2027-03-11").click();
  await expect(page.locator(".task-dialog .tracker-week")).toContainText("Lentil soup");
});

test("the filters of the Calendar and the words of Search choose the lines too", async ({ page }) => {
  await open(page, app.place, "agenda");
  const search = await reveal(page.locator("#search"));
  await search.fill("all of it");
  await expect(page.locator(".calendar-entry")).toHaveText(["Cat food100 g, 2×"]);
  await search.fill("weight");
  await expect(page.locator(".calendar-entry")).toHaveText(["Weight71.4 kg", "Weight71.1 kg"]);
  await search.fill("");
  await (await reveal(page.locator("#filter-type"))).selectOption("task");
  await expect(page.locator(".calendar-entry")).toHaveCount(0);
  await expect(page.locator(".calendar-agenda")).toContainText("Dig the bed");
});

test("the first entry of a new year starts the tracker of that year, with the same fields", async ({ page }) => {
  const place = await seed(app.store, "Life at New Year");
  await open(page, place, "week", "2028-01-01T09:00:00");
  // Until then the tracker of the old year is on offer.
  await line(page, "Cat food", "2028-01-01").click();
  const log = page.locator(".tracker-log");
  await expect(log.locator("[data-tracker-year]")).toHaveText("This starts “Cat food 2028”.");
  await log.locator("[name=day]").fill("2027-12-31");
  await expect(log.locator("[data-tracker-year]")).toHaveText("");
  await log.locator("[name=day]").fill("2028-01-01");
  await log.getByLabel("Food").fill("55");
  await log.getByRole("button", { name: "Log", exact: true }).click();
  await expect(line(page, "Cat food", "2028-01-01")).toHaveText("Cat food55 g");
  const cards = async () => (await app.store.children(place.id, "tasks")).items.filter((one) => one.title.startsWith("Cat food"));
  const made = (await cards()).find((one) => one.title === "Cat food 2028");
  expect([made.type, made.log, made.show, made.goal, made.per, made.body]).toEqual(["tracker", ["Food: g"], "total", 200, "day", "- 2028-01-01 09:00 55 g\n"]);
  expect(await textOf(place, place.food)).not.toContain("2028");
  // The next one goes to the same tracker, also from the old card. A day of last year goes to the old tracker.
  await line(page, "Cat food", "2028-01-01").click();
  await panel(page).getByRole("button", { name: "Log", exact: true }).click();
  await log.locator("[name=day]").fill("2027-12-31");
  await log.getByLabel("Food").fill("35");
  await log.getByRole("button", { name: "Log", exact: true }).click();
  await expect(line(page, "Cat food", "2027-12-31")).toHaveText("Cat food35 g");
  expect(await textOf(place, place.food)).toContain("- 2027-12-31 09:00 35 g\n");
  expect(await cards()).toHaveLength(3);
  // The same entry a second time is not there twice, and Undo cannot take the first one away.
  await line(page, "Cat food", "2028-01-01").click();
  await panel(page).getByRole("button", { name: "Log", exact: true }).click();
  await log.locator("[name=day]").fill("2027-12-31");
  await log.getByLabel("Food").fill("35");
  await log.getByRole("button", { name: "Log", exact: true }).click();
  await expect(log.getByRole("alert")).toContainText("This entry is there already");
  expect((await textOf(place, place.food)).match(/2027-12-31/g)).toHaveLength(1);
});

test("a tracker without a year goes on in a new year, and a changed day starts no tracker", async ({ page }) => {
  const project = await app.store.createProject({ title: "Life without years" }), log = page.locator(".tracker-log");
  await app.store.createTask(project.id, { title: "Walk", type: "tracker", log: ["Length: min"], show: "total" });
  await app.store.createTask(project.id, { title: "Cat food 2027", type: "tracker", log: ["Food: g"], show: "total", body: "- 2027-12-31 35 g\n" });
  const bodies = async () => (await app.store.children(project.id, "tasks")).items.map(({ title, body }) => [title, body.trim()]).sort();
  await open(page, project, "week", "2028-01-01T09:00:00");
  await line(page, "Walk", "2028-01-01").click();
  await log.getByLabel("Length").fill("20");
  await expect(log.locator("[data-tracker-year]")).toHaveText("");
  await log.getByRole("button", { name: "Log", exact: true }).click();
  await expect(line(page, "Walk", "2028-01-01")).toContainText("20 min");
  await line(page, "Cat food", "2027-12-31").click();
  await panel(page).locator(".tracker-entries button").first().click();
  await log.locator("[name=day]").fill("2028-01-01");
  await expect(log.locator("[data-tracker-year]")).toHaveText("");
  await log.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await bodies())[0][1]).toBe("- 2028-01-01 35 g");
  expect((await bodies()).map(([title]) => title)).toEqual(["Cat food 2027", "Walk"]);
});

test("a new year starts one tracker, also when the first log is lost on its way", async ({ page }) => {
  const place = await seed(app.store, "Life with a bad line"), log = page.locator(".tracker-log");
  await app.store.mutate(async () => { const { food } = place; await app.store.updateTask(place.id, food.id, { revision: food.revision, goal: 180 }); });
  await page.clock.setFixedTime(new Date("2028-01-01T09:00:00"));
  await page.route("**/log", (route) => route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"No line"}' }), { times: 1 });
  for (const answer of ["No line", ""]) {
    // The old card of two years ago gives the fields of the last year, not its own.
    await page.goto("about:blank"); // the page closes after the lost answer
    await page.goto(`${app.base}/#project/${place.id}/list`);
    await page.locator(`[data-action="task-open"][data-id="${place.before.id}"]`).first().click();
    await page.locator(".task-dialog .tracker").getByRole("button", { name: "Log" }).click();
    await log.getByLabel("Food").fill("55");
    await log.getByRole("button", { name: "Log", exact: true }).click();
    if (answer) await expect(log.getByRole("alert")).toContainText(answer); else await expect(page.getByText("Logged in “Cat food 2028”.")).toBeVisible();
  }
  const made = (await app.store.children(place.id, "tasks")).items.filter((one) => one.title === "Cat food 2028");
  expect(made.map(({ goal, per }) => [goal, per])).toEqual([[180, "day"]]);
});

test("the form of a new tracker gives a name with the year of now, and a plan has none", async ({ page }) => {
  const project = await app.store.createProject({ title: "Life with copies" });
  for (const title of ["Cat food 2025", "Weight 2027"]) await app.store.createTask(project.id, { title, type: "tracker", log: ["Food: g"], show: "total" });
  await open(page, project);
  await (await menu(page)).locator('[data-tracker="new"]').click();
  const form = page.locator("#tracker-form"), name = form.getByLabel("Name", { exact: true });
  await form.getByRole("radio", { name: "Habit" }).check();
  await expect(name).toHaveValue("Habit 2027");
  await form.getByRole("radio", { name: "Meal plan" }).check();
  await expect(name).toHaveValue("Meal plan");
  // A copy of an old one has the year of now, but not the name of one that is there.
  await form.locator("[name=copy]").selectOption({ label: "Cat food 2025" });
  await expect(name).toHaveValue("Cat food 2027");
  await form.locator("[name=copy]").selectOption({ label: "Weight 2027" });
  await expect(name).toHaveValue("");
  await expect(form).toContainText("write the year at the end of its name");
  // A name that a person gave stays.
  await name.fill("My habit");
  await form.getByRole("radio", { name: "Mood" }).check();
  await expect(name).toHaveValue("My habit");
});

test("a project that shows another one has the lines of its trackers, and logs into them", async ({ page }) => {
  const place = await seed(app.store, "Life as a source"), week = await app.store.createProject({ title: "My week", data_sources: [{ id: place.id, show: "open" }] });
  await open(page, week);
  await line(page, "Cat food", "2027-03-10").click();
  await page.locator(".tracker-log").getByRole("button", { name: "Log", exact: true }).click();
  await expect(line(page, "Cat food", "2027-03-10")).toHaveText("Cat food50 g");
  expect(await textOf(place, place.food)).toMatch(/- 2027-03-10 12:00 50 g\n$/);
});

test("a card goes to a day also where a line is, and the line stays", async ({ page }) => {
  const place = await seed(app.store, "Life with a drag");
  await open(page, place);
  const card = page.locator(`.calendar-all-day [data-calendar-card="${place.dig.id}"]`), from = await card.boundingBox(), to = await line(page, "Cat food", "2027-03-08").boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await app.store.snapshot(place.id)).tasks.find((one) => one.id === place.dig.id).start).toBe("2027-03-08");
  await expect(line(page, "Cat food", "2027-03-08")).toHaveText("Cat food100 g, 2×");
  expect(await textOf(place, place.food)).toBe(place.food.body);
});
