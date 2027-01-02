// A tracker is a card that holds entries over time. A person says what an entry holds, logs with a few taps, and sees a chart.
import fs from "node:fs/promises";
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { localDate } from "../../public/task-visibility.js";
import { addDays } from "../../public/tracker-model.js";

const today = localDate(), ago = (days) => addDays(today, -days);
const EXERCISES = ["Squat", "Press", "Row", "Lift", "Pull", "Push", "Carry", "Step", "Jump", "Plank"];
const GYM = [[200, "Squat", 40, "5/5"], [9, "Press", 20, "8/8"], [9, "Row", 30, "12/12/12"], [2, "Press", 22, "10/8"], [1, "Row", 35, "12/12/10"]].map(([days, name, load, reps]) => `- ${ago(days)} 18:00 Exercise: ${name}, Load: ${load} kg, Reps: ${reps}\n`).join("");
const app = useApp(async (store) => {
  const { id } = await store.createProject({ title: "Garden", key: "GAR" }), make = (title, more) => store.createTask(id, { title, type: "tracker", ...more });
  return {
    project: id,
    first: (await store.createProject({ title: "Empty garden", key: "EMP" })).id,
    rain: await make("Rain", { log: ["Rain: mm"], show: "line", goal: 20, body: `The gauge is on the fence.\n\n- ${ago(9)} 07:00 4 mm\n- ${ago(1)} 07:00 6 mm, a storm\n- ${ago(1)} 08:00 2 inch\n` }),
    work: await make("Work", { log: ["Kind: Dig | Water", "Time: min", "Beds: number"], show: "total", goal: 90, per: "week", body: `- ${ago(1)} 18:30 Kind: Water, Time: 25 min\n` }),
    walk: await make("Walk", { log: [], show: "days", goal: 5, per: "week", body: `- ${ago(1)} 09:00 done\n` }),
    bad: await make("By hand", { log: ["Height: cm"], show: "line", body: `- ${ago(1)} 3 cm\n` }),
    gym: await make("Gym", { log: [`Exercise: ${EXERCISES.join(" | ")}`, "Load: kg", "Reps: text", "Effort: 1-5"], show: "line", body: GYM }),
    dig: await store.createTask(id, { title: "Dig the bed" }),
  };
});
const go = (page, view = "overview", project = app.project) => page.goto(`${app.base}/#project/${project}/${view}`);
const tile = (page, title) => page.getByRole("region", { name: title, exact: true });
const card = (page) => page.locator(".task-dialog .tracker");
const entries = (page) => card(page).locator(".tracker-entries li");
const text = async ({ id }, project = app.project) => (await app.store.children(project, "tasks")).items.find((one) => one.id === id).body;
const open = async (page, title) => { await go(page); await tile(page, title).getByRole("button", { name: title, exact: true }).click(); await expect(card(page)).toBeVisible(); };
const log = (page) => page.locator(".tracker-log");
const newTracker = async (page) => {
  await page.locator(".topbar .new-menu > summary:visible").first().click();
  await page.locator('.topbar .new-menu-panel:visible [data-tracker="new"]').click();
  await expect(page.locator("#tracker-form")).toBeVisible();
};

onDevices(["desktop", "phone"], () => {
  test("a person makes a tracker from a start, logs a value, and takes it back", async ({ page }, { project: run, title }) => {
    const name = `Height ${run.name} ${title.length}${page.viewportSize().width}`;
    await go(page, "overview", app.first);
    await newTracker(page);
    const form = page.locator("#tracker-form");
    await form.getByRole("radio", { name: "Weight" }).check();
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue(`Weight ${today.slice(0, 4)}`);
    await form.getByLabel("Name", { exact: true }).fill(name);
    await form.getByLabel("Name of the field").fill("Height");
    await form.getByLabel("Unit or choices").fill("cm");
    await form.getByRole("button", { name: "Create tracker" }).click();
    await expect(card(page)).toContainText("No entries yet");
    // A tracker has no status, person or dates.
    for (const hidden of [".task-fields", ".task-dates"]) await expect(page.locator(`#task-form ${hidden}`)).toBeHidden();
    await card(page).getByRole("button", { name: "Log" }).click();
    await log(page).getByLabel("Height").fill("41,5");
    await log(page).getByLabel("Note").fill("after rain, in the sun");
    await log(page).getByRole("button", { name: "Log" }).click();
    await expect(entries(page)).toHaveCount(1);
    await expect(entries(page)).toContainText(/41\.5 cm.*after rain, in the sun.*Today/);
    const { tasks, project } = await app.store.snapshot(app.first), saved = tasks.find((one) => one.title === name);
    expect(saved.body).toMatch(new RegExp(`^- ${today} \\d\\d:\\d\\d 41.5 cm, after rain, in the sun\\n$`));
    expect(project.schema.types_no_status).toEqual(["tracker"]);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(entries(page)).toHaveCount(0);
    expect((await text(saved, app.first)).trim()).toBe("");
  });

  test("the card and its panel fit the screen", async ({ page, device }) => {
    await open(page, "Work");
    const fits = (locator) => locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(await fits(page.locator(".task-dialog .dialog-body"))).toBe(true);
    await card(page).getByRole("button", { name: "Log" }).click();
    await expect(log(page)).toBeVisible();
    const box = await page.locator(".document-panel").boundingBox(), { width, height } = page.viewportSize();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    if (device !== "phone") return;
    for (const control of [log(page).getByRole("button", { name: "Log" }), log(page).locator(".tracker-pills label").first(), log(page).getByLabel("Time").first(), card(page).getByRole("button", { name: "Log" }), card(page).locator(".tracker-choices button").first(), entries(page).first().getByRole("button")])
      expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // A tap on Log or on Add a field opens no keyboard.
    const typing = () => page.evaluate(() => document.activeElement.matches("input"));
    expect(await typing()).toBe(false);
    await page.keyboard.press("Escape");
    await card(page).getByRole("button", { name: "Change this tracker" }).click();
    await page.locator("#tracker-form").getByRole("button", { name: "Add a field" }).click();
    await expect(page.locator("#tracker-form .tracker-field")).toHaveCount(4);
    expect(await typing()).toBe(false);
    // The form is longer than the phone, and Save stays in view.
    const save = await page.locator("#tracker-form").getByRole("button", { name: "Save" }).boundingBox(), dialog = await page.locator(".tracker-dialog").boundingBox();
    expect(save.y + save.height).toBeLessThanOrEqual(dialog.y + dialog.height);
    // From a tile in the middle of the page too, the panel shows all its parts with no scroll.
    await page.locator("#tracker-form").getByRole("button", { name: "Cancel" }).click();
    await go(page);
    await tile(page, "Work").getByRole("button", { name: "Log" }).click();
    await expect.poll(() => page.locator(".document-panel").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  });
});

onDevices(["desktop", "phone"], () => {
  test("a card with a choice shows one of its options, and Log starts with the last values of it", async ({ page, device }) => {
    const { body } = (await app.store.children(app.project, "tasks")).items.find(({ id }) => id === app.gym.id);
    await go(page);
    // A line mixes no exercises: it has the newest one, and the tile says which.
    await expect(tile(page, "Gym")).toContainText(/35\s*kg\s*Row, \+\d/);
    await open(page, "Gym");
    await page.locator("#task-form").evaluate((form) => { for (const type of ["input", "change"]) form.addEventListener(type, () => { form.dataset.seen = type; }); });
    const exercise = card(page).getByLabel("Exercise", { exact: true });
    await expect(exercise).toHaveValue("Row");
    await expect(entries(page)).toHaveText([/^35 kg, 12\/12\/10/, /^30 kg, 12\/12\/12/]);
    await expect(card(page).getByRole("img", { name: "Gym, Row: Load over time" })).toBeVisible();
    // Only what has an entry is there to choose.
    expect(await exercise.locator("option").allInnerTexts()).toEqual(["Exercise: all", "Squat", "Press", "Row"]);
    await exercise.click();
    await page.locator("#shared-select-menu").getByRole("option", { name: "Squat" }).click();
    await expect(card(page)).toContainText("40 kg");
    await expect(entries(page)).toHaveCount(1);
    // The last squat is older than 90 days, so the chart takes all the time.
    await expect(card(page).getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(card(page).locator("circle.tracker-end")).toHaveCount(1);
    await exercise.selectOption("");
    await expect(entries(page)).toHaveCount(5);
    await expect(entries(page).first()).toContainText("Row, 35 kg, 12/12/10");
    // To look is no change of the card, so its form starts no save.
    await expect(page.locator("#task-form")).not.toHaveAttribute("data-seen");
    await exercise.selectOption("Press");
    if (device === "phone") expect((await exercise.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await card(page).getByRole("button", { name: "Log" }).click();
    const pick = log(page).getByLabel("Exercise"), load = log(page).getByLabel("Load"), reps = log(page).getByLabel("Reps");
    await expect(pick).toHaveValue("Press");
    await expect(load).toHaveValue("22");
    await expect(reps).toHaveValue("10/8");
    await expect(log(page).getByRole("group", { name: "Effort" }).getByRole("radio", { checked: true })).toHaveCount(0);
    // Ten exercises are a list with a search, and not ten buttons.
    await pick.click();
    await page.locator("#shared-select-menu").getByRole("option", { name: "Row" }).click();
    await expect(load).toHaveValue("35");
    await expect(reps).toHaveValue("12/12/10");
    await pick.selectOption("Plank");
    await expect(load).toHaveValue("");
    await expect(reps).toHaveValue("");
    // What a person typed stays.
    await load.fill("37");
    await pick.selectOption("Row");
    await expect(load).toHaveValue("37");
    await expect(reps).toHaveValue("12/12/10");
    await log(page).getByRole("button", { name: "Log" }).click();
    // The card goes to the exercise of the new entry.
    await expect(exercise).toHaveValue("Row");
    await expect(entries(page).first()).toContainText("37 kg, 12/12/10");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(entries(page)).toHaveCount(2);
    expect((await text(app.gym)).trim()).toBe(body.trim());
  });
});

const make = (title, log, lines, more) => app.store.mutate(() => app.store.createTask(app.project, { title, type: "tracker", log, show: "line", body: lines.map((line) => `- ${line}\n`).join(""), ...more }));

onDevices(["desktop", "phone"], () => {
  test("a search for an exercise is no change of the card, and a tap leaves no focus on the list", async ({ page, device }) => {
    const name = `Sets ${device}`;
    await make(name, [`Exercise: ${EXERCISES.join(" | ")}`, "Load: kg"], EXERCISES.map((one, i) => `${ago(i + 1)} Exercise: ${one}, Load: ${10 + i} kg`));
    await open(page, name);
    await page.locator(".task-dialog").evaluate((dialog) => { for (const type of ["input", "change"]) dialog.addEventListener(type, () => { dialog.dataset.seen = type; }); });
    const exercise = card(page).getByLabel("Exercise", { exact: true }), press = (locator) => (device === "phone" ? locator.tap() : locator.click());
    await press(exercise);
    await page.getByLabel("Search options").fill("pla");
    await expect(page.locator("#shared-select-menu").getByRole("option")).toHaveCount(1);
    await press(page.locator("#shared-select-menu").getByRole("option", { name: "Plank" }));
    await expect(card(page)).toContainText("19 kg");
    await expect(page.locator(".task-dialog")).not.toHaveAttribute("data-seen");
    // iOS opens its own list on a select that gets the focus.
    if (device === "phone") await expect(exercise).not.toBeFocused();
    else await expect(exercise).toBeFocused();
  });
});

test("Log starts with the last entry of a choice, and with no old words", async ({ page }) => {
  await make("Water", ["Place: Bed | Pot", "Water: l", "Cans: text", "Soil: text"], [`${ago(200)} Place: Pot, Water: 1 l`, `${ago(150)} Place: Pot, Water: 2 l`, `${ago(5)} Place: Bed, Water: 3 l, Cans: 2/1, Soil: dry`, `${ago(1)} Place: Bed, Water: 4 l, Soil: wet`]);
  await open(page, "Water");
  await card(page).getByRole("button", { name: "Log" }).click();
  await expect(log(page).getByLabel("Water")).toHaveValue("4");
  // The last entry has no cans: those of five days ago are not the last ones.
  for (const empty of ["Cans", "Soil"]) await expect(log(page).getByLabel(empty)).toHaveValue("");
  await page.keyboard.press("Escape");
  await card(page).getByLabel("Place", { exact: true }).selectOption("Pot");
  await page.locator('.task-dialog [data-action="dialog-close"]').click();
  // The tile too has a line when the last entry is old.
  await expect(tile(page, "Water")).toContainText("Pot, +");
  await expect(tile(page, "Water").locator(".tracker-line")).toHaveCount(1);
});

test("a second choice with an earlier day is there after its log, and one field shows its choice", async ({ page }) => {
  await make("Class", ["What: Yoga | Walk", "Time: min"], [`${ago(1)} What: Yoga, Time: 50 min`]);
  await open(page, "Class");
  await card(page).getByRole("button", { name: "Log" }).click();
  await log(page).getByRole("radio", { name: "Walk" }).check();
  await expect(log(page).getByLabel("Time").first()).toHaveValue("");
  await log(page).getByLabel("Time").first().fill("20");
  await log(page).locator("[name=day]").fill(ago(3));
  await log(page).getByRole("button", { name: "Log" }).click();
  await expect(card(page).getByLabel("What", { exact: true })).toHaveValue("Walk");
  await expect(entries(page)).toHaveText([/^20 min/]);
  await make("Courses", ["What: Yoga | Walk"], [`${ago(2)} Yoga`, `${ago(1)} Walk`], { show: "days" });
  await go(page, "overview", app.first);
  await open(page, "Courses");
  await card(page).getByLabel("What", { exact: true }).selectOption("Yoga");
  await expect(entries(page)).toHaveText([/^Yoga/]);
});

test("Undo works from another project", async ({ page }) => {
  const { id } = await make("Seeds", ["Seeds: number"], [`${ago(1)} 5`]);
  await go(page);
  await tile(page, "Seeds").getByRole("button", { name: "Log" }).click();
  await log(page).getByRole("button", { name: "Log" }).click();
  await expect.poll(async () => (await text({ id })).trim().split("\n").length).toBe(2);
  await go(page, "overview", app.first);
  await expect(tile(page, "Seeds")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await text({ id })).trim()).toBe(`- ${ago(1)} 5`);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("a total with a choice counts all of them, and one of them without the goal", async ({ page }) => {
  await app.store.mutate(() => app.store.createTask(app.project, { title: "Sport", type: "tracker", log: ["Kind: Run | Swim", "Time: min", "Distance: km"], show: "total", per: "month", goal: 300, body: `- ${today} 07:00 Kind: Run, Time: 30 min, Distance: 5 km\n- ${today} 08:00 Kind: Swim, Time: 20 min\n` }));
  await open(page, "Sport");
  await expect(card(page)).toContainText("50 minof 300 this month");
  await expect(card(page).locator(".tracker-goal")).toHaveCount(1);
  await card(page).getByLabel("Kind", { exact: true }).selectOption("Swim");
  await expect(card(page)).toContainText("20 minthis month");
  await expect(card(page).locator(".tracker-goal")).toHaveCount(0);
  await expect(card(page).getByRole("img", { name: "Sport, Swim: Time for each month" })).toBeVisible();
  // A run that a person logs from here is in the list.
  await card(page).getByRole("button", { name: "Log" }).click();
  await expect(log(page).getByRole("radio", { name: "Swim" })).toBeChecked();
  await log(page).getByRole("radio", { name: "Run" }).check();
  await expect(log(page).getByLabel("Time").first()).toHaveValue("30");
  await log(page).getByLabel("Distance").fill("6");
  await log(page).getByRole("button", { name: "Log" }).click();
  await expect(card(page).getByLabel("Kind", { exact: true })).toHaveValue("Run");
  await expect(entries(page)).toHaveCount(2);
});

test("a log from Overview starts with the last values and opens no card", async ({ page }) => {
  await go(page);
  await expect(tile(page, "Work")).toContainText("of 90 this week");
  // The tiles keep the order in which a person made the trackers.
  expect((await page.locator(".tracker-tile header button").allInnerTexts()).map((one) => one.trim()).slice(0, 4)).toEqual(["Rain", "Work", "Walk", "By hand"]);
  await tile(page, "Work").getByRole("button", { name: "Log" }).click();
  await expect(log(page).getByRole("radio", { name: "Water" })).toBeChecked();
  await expect(log(page).getByLabel("Time").first()).toHaveValue("25");
  await log(page).getByRole("radio", { name: "Dig" }).check();
  await log(page).getByLabel("Time").first().fill("40");
  await log(page).getByLabel("Time").first().press("Enter");
  await expect(page.getByText("Logged.")).toBeVisible();
  await expect(page.locator(".task-dialog")).toHaveCount(0);
  await expect.poll(() => text(app.work)).toMatch(new RegExp(`\n- ${today} \\d\\d:\\d\\d Kind: Dig, Time: 40 min\n$`));
  await expect(tile(page, "Work")).toContainText("Today");
  // The page is drawn again, and the keyboard stays at its place.
  await expect(tile(page, "Work").getByRole("button", { name: "Log Work", exact: true })).toBeFocused();
  // A habit has no field: two taps.
  await tile(page, "Walk").getByRole("button", { name: "Log" }).click();
  await log(page).getByRole("button", { name: "Log" }).click();
  await expect.poll(() => text(app.walk)).toMatch(new RegExp(`- ${today} \\d\\d:\\d\\d done\n$`));
});

test("an entry can change and go, and the words of the card stay", async ({ page }) => {
  await open(page, "Rain");
  await expect(card(page).getByRole("note")).toContainText(`Pencils cannot read 1 line. Correct it in the text: - ${ago(1)} 08:00 2 inch`);
  await expect(card(page)).toContainText("+1.1 in 8 days");
  // Words that are not saved yet stay with the log.
  await page.locator(".task-dialog .task-description [contenteditable='true'] p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" It is new.");
  await entries(page).filter({ hasText: "a storm" }).getByRole("button").click();
  await expect(log(page).getByLabel("Rain")).toHaveValue("6");
  await log(page).getByLabel("Rain").fill("7");
  await log(page).getByRole("button", { name: "Save" }).click();
  await expect(entries(page).filter({ hasText: "a storm" })).toContainText("7 mm");
  // The text editor puts more spaces after the mark of a list.
  expect((await text(app.rain)).replace(/^- +/gm, "- ").trim()).toBe(`The gauge is on the fence. It is new.\n\n- ${ago(9)} 07:00 4 mm\n- ${ago(1)} 07:00 7 mm, a storm\n- ${ago(1)} 08:00 2 inch`);
  await expect(page.locator(".task-dialog .task-description [contenteditable='true']")).toContainText("7 mm, a storm");
  await entries(page).filter({ hasText: "a storm" }).getByRole("button").click();
  await log(page).getByRole("button", { name: "Delete" }).click();
  await expect(entries(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(entries(page)).toHaveCount(2);
  expect(await text(app.rain)).toContain("7 mm, a storm");
});

test("no words go into the card while a log is on its way", async ({ page }) => {
  await open(page, "Walk");
  const words = page.locator(".task-dialog .task-description [contenteditable='true']"), before = await text(app.walk);
  let go = null;
  await page.route("**/log", async (route) => { await new Promise((resolve) => { go = resolve; }); await route.continue(); });
  await card(page).getByRole("button", { name: "Log" }).click();
  await log(page).getByLabel("Note").fill("slow");
  await log(page).getByRole("button", { name: "Log" }).click();
  await expect.poll(() => !!go).toBe(true);
  await expect(page.locator("#task-form")).toHaveAttribute("inert", "");
  go();
  await expect(entries(page).filter({ hasText: "slow" })).toHaveCount(1);
  await words.locator("li").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and far");
  await expect.poll(() => text(app.walk)).toContain("slow and far");
  expect((await text(app.walk)).match(/done/g).length).toBe(before.match(/done/g).length + 1);
});

test("an entry that a person types in the text is in the chart and the list", async ({ page }) => {
  await open(page, "Walk");
  const count = await entries(page).count();
  await page.locator(".task-dialog .task-description [contenteditable='true'] li").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type(`${ago(3)} 10:00 done, by the river`);
  await expect(entries(page)).toHaveCount(count + 1);
  await expect(entries(page).filter({ hasText: "by the river" })).toBeVisible();
  // The editor writes its own form of a list, and a log still finds its place there.
  await entries(page).filter({ hasText: "by the river" }).getByRole("button").click();
  await log(page).getByLabel("Note").fill("by the lake");
  await log(page).getByRole("button", { name: "Save" }).click();
  await expect(entries(page).filter({ hasText: "by the lake" })).toBeVisible();
  await expect(entries(page)).toHaveCount(count + 1);
});

test("a number with an unclear comma and an entry that is there already are not logged", async ({ page }) => {
  await open(page, "Work");
  const before = await text(app.work);
  await card(page).getByRole("button", { name: "Log" }).click();
  for (const wrong of ["1,234", "much", "3 h"]) {
    await log(page).getByLabel("Time").first().fill(wrong);
    await log(page).getByRole("button", { name: "Log" }).click();
    await expect(log(page).getByRole("alert")).toHaveText(`Pencils cannot read “${wrong}” as Time. Write a number such as 1234 or 12.5.`);
  }
  await log(page).getByRole("radio", { name: "Water" }).check();
  await log(page).getByLabel("Time").first().fill("25");
  await log(page).locator("[name=day]").fill(ago(1));
  await log(page).getByLabel("Time").last().fill("18:30");
  await log(page).getByRole("button", { name: "Log" }).click();
  await expect(log(page).getByRole("alert")).toHaveText("This entry is there already. Change its time, or close this panel.");
  expect(await text(app.work)).toBe(before);
});

test("a wrong setting from a hand-made file is named, and Overview still opens", async ({ page }) => {
  const file = app.store.file(app.project, "tasks", app.bad.id), old = await fs.readFile(file, "utf8");
  await fs.writeFile(file, old.replace(/^show:.*$/m, "show: pie\ngoal: much"));
  app.store.cache.clear();
  await go(page);
  await expect(tile(page, "By hand")).toContainText("Show is line, total, days or week.");
  await expect(tile(page, "Walk")).toBeVisible();
  await tile(page, "By hand").getByRole("button", { name: "Correct" }).click();
  await page.locator("#tracker-form").getByRole("button", { name: "Save" }).click();
  await expect(card(page)).toContainText("3 cm");
});

test("the chart has its colours, its goal and its choices", { tag: "@gate" }, async ({ page }) => {
  await open(page, "Rain");
  const style = (selector, name) => card(page).locator(selector).first().evaluate((el, key) => getComputedStyle(el)[key], name);
  const green = await page.evaluate(() => { const el = document.createElement("i"); el.style.color = "var(--green)"; document.body.append(el); const { color } = getComputedStyle(el); el.remove(); return color; });
  expect([await style(".tracker-line", "stroke"), await style(".tracker-line", "strokeWidth"), await style(".tracker-goal", "strokeDasharray")]).toEqual([green, "2px", expect.stringMatching(/^5(px)?, 4(px)?$/)]);
  await expect(card(page).getByRole("img", { name: "Rain: Rain over time" })).toBeVisible();
  await expect(card(page).locator("circle.tracker-dot")).toHaveCount(2);
  await card(page).getByRole("button", { name: "All", exact: true }).click();
  await expect(card(page).getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator('.task-dialog [data-action="dialog-close"]').click();
  await open(page, "Work");
  await expect(card(page).getByRole("img", { name: "Work: Time for each week" })).toBeVisible();
  await expect(card(page).locator(".tracker-bar")).toHaveCount(12);
  await card(page).getByRole("button", { name: "Beds" }).click();
  await expect(card(page).getByRole("img", { name: "Work: Beds for each week" })).toBeVisible();
  await page.locator('.task-dialog [data-action="dialog-close"]').click();
  await open(page, "Walk");
  await expect(card(page).locator(".tracker-dots i.on")).not.toHaveCount(0);
});

test("the form changes a tracker, copies one, and says what is wrong", async ({ page }) => {
  await open(page, "Work");
  await card(page).getByRole("button", { name: "Change this tracker" }).click();
  const form = page.locator("#tracker-form"), fields = form.locator(".tracker-field");
  await expect(fields).toHaveCount(3);
  await form.getByRole("button", { name: "Add a field" }).click();
  await fields.last().getByLabel("Name of the field").fill("time");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText("A tracker cannot have two fields with one name.");
  await fields.last().getByLabel("Name of the field").fill("Effort: hard");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText("Write the name or the unit of “Effort: hard” in a different way. A name has no colon.");
  await fields.last().getByLabel("Name of the field").fill("Effort");
  await fields.last().getByLabel("Kind of the field").selectOption("scale");
  await fields.last().getByLabel("Unit or choices").fill("1-5");
  await form.getByLabel("Goal", { exact: true }).fill("1,200");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText("Pencils cannot read “1,200” as the goal. Write a number such as 1234 or 12.5.");
  await form.getByLabel("Goal", { exact: true }).fill("120");
  // An entry from another device comes while the form is open.
  await app.store.mutate(() => app.store.logTask(app.project, app.work.id, { add: `- ${ago(2)} 06:00 Time: 5 min, from the phone` }));
  await form.getByRole("button", { name: "Save" }).click();
  await expect(entries(page).filter({ hasText: "from the phone" })).toHaveCount(1);
  await expect(card(page)).toContainText("of 120 this week");
  await card(page).getByRole("button", { name: "Log" }).click();
  await expect(log(page).getByRole("group", { name: "Effort" }).getByRole("radio")).toHaveCount(5);
  await page.keyboard.press("Escape");
  await expect(log(page)).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Log" })).toBeFocused();
  await page.locator('.task-dialog [data-action="dialog-close"]').click();
  await newTracker(page);
  await form.getByLabel("Start from one of your trackers").selectOption({ label: "Work" });
  await expect(fields).toHaveCount(4);
  await expect(form.getByLabel("Name", { exact: true })).toHaveValue("");
  await form.getByLabel("Name", { exact: true }).fill("Work of a friend");
  await form.getByRole("button", { name: "Create tracker" }).click();
  await expect(card(page)).toContainText("0 min");
  const copy = (await app.store.children(app.project, "tasks")).items.find(({ title }) => title === "Work of a friend");
  expect([copy.log, copy.show, copy.per, copy.body]).toEqual([["Kind: Dig | Water", "Time: min", "Beds: number", "Effort: 1-5"], "total", "week", ""]);
});

test.describe("without the server", () => {
  test.use({ allowErrors: [/Failed to load resource|503|ERR_/] });
  test("a changed tracker waits for the server, and the page says what is wrong", async ({ page }) => {
    await open(page, "By hand");
    await card(page).getByRole("button", { name: "Change this tracker" }).click();
    await page.locator("#tracker-form").getByLabel("Goal", { exact: true }).fill("9");
    await page.route("**/api/**", (route) => route.abort());
    await page.locator("#tracker-form").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#tracker-form")).toHaveCount(0);
    await expect(page.locator(".toast.error")).toBeVisible();
    await page.unroute("**/api/**");
    await expect.poll(async () => (await app.store.children(app.project, "tasks")).items.find(({ id }) => id === app.bad.id).goal, { timeout: 20000 }).toBe(9);
  });
  test("a log that fails keeps its values, and a second try is one entry", async ({ page }) => {
    await open(page, "Rain");
    const before = await text(app.rain);
    await page.route("**/log", (route) => route.fulfill({ status: 503, json: { error: "The server is not ready." } }));
    await card(page).getByRole("button", { name: "Log" }).click();
    await log(page).getByLabel("Rain").fill("x");
    await log(page).getByRole("button", { name: "Log" }).click();
    await expect(log(page).getByRole("alert")).toContainText("Pencils cannot read “x” as Rain.");
    await log(page).getByLabel("Rain").fill("11");
    await log(page).getByRole("button", { name: "Log" }).click();
    await expect(log(page).getByRole("alert")).toHaveText("The server is not ready.");
    await expect(page.locator("#task-form")).not.toHaveAttribute("inert");
    await expect(log(page).getByLabel("Rain")).toHaveValue("11");
    expect(await text(app.rain)).toBe(before);
    await page.unroute("**/log");
    await log(page).getByRole("button", { name: "Log" }).click();
    await expect(entries(page).first()).toContainText("11 mm");
    expect((await text(app.rain)).match(/11 mm/g)).toHaveLength(1);
  });
});
