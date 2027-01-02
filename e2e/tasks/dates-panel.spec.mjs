// The dates panel of a card (owner choice, 2 January 2027, F0.25-15): the calendar and the list of times open
// inside it, the end goes with the start, and a fault says what to do. The card editor and the rows of a list
// show the same panel.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { openDates } from "../helpers/card-fields.mjs";

// Headless Chromium normally hides scrollbars.
test.use({ launchOptions: [({ launchOptions, browserName }, use) => use(browserName === "chromium" ? { ...launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] } : launchOptions), { scope: "worker" }] });
const app = useApp();
const DAY = { start: "2026-11-03", due: "2026-11-06" }, HOUR = { start: "2026-11-03", due: "2026-11-03", start_time: "15:45", due_time: "16:45" };
async function open(page, dates = {}, where = "card") {
  const project = await app.store.createProject({ title: "Dates panel" }), card = await app.store.createTask(project.id, { title: "Dated card", ...dates });
  const saved = async () => { const { start = null, due = null, start_time = null, due_time = null } = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id); return [start, start_time, due, due_time]; };
  await page.goto(`${app.base}/#project/${project.id}/list`);
  let panel = page.locator("#task-dates-popover");
  if (where === "row") await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).click();
  else {
    await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
    panel = await openDates(page);
  }
  await expect(panel).toBeVisible();
  const field = (name) => panel.getByLabel(name, { exact: true });
  return { project, card, saved, panel, field, start: field("Start date"), end: field("End date"), from: field("Start time"), to: field("End time"), note: panel.locator("[data-date-length]") };
}
const calendar = (page) => page.locator("#shared-date-picker"), times = (page) => page.locator("#shared-time-list");
const day = (page, value) => calendar(page).locator(`table [data-date-value="${value}"]`);
const time = (page, value) => times(page).locator(`[data-time="${value}"]`);
const box = (locator) => locator.evaluate((el) => { const { x, y, right, bottom, width, height } = el.getBoundingClientRect(); return { x, y, right, bottom, width, height }; });
// `part` is in the panel, below the line of `field`, and both are on the screen.
async function inside(page, panel, field, part) {
  await expect(part).toBeInViewport({ ratio: 1 });
  const [p, f, b] = [await box(panel), await box(field), await box(part)], view = page.viewportSize();
  expect(b.y, "below its line").toBeGreaterThanOrEqual(f.bottom - 1);
  expect(b.x).toBeGreaterThanOrEqual(p.x);
  expect(b.right).toBeLessThanOrEqual(p.right);
  expect(p.x).toBeGreaterThanOrEqual(0);
  expect(p.right).toBeLessThanOrEqual(view.width);
  expect(p.y).toBeGreaterThanOrEqual(0);
  expect(p.bottom).toBeLessThanOrEqual(view.height);
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), "no sideways scroll").toBeLessThanOrEqual(0);
}

onDevices(["desktop", "ipad", "phone"], (device) => {
  const press = (control) => (device === "desktop" ? control.click() : control.tap());
  for (const where of ["card", "row"]) test(`the calendar and the times open inside the panel, below their line (${where}) @gate`, async ({ page }) => {
    const { panel, start, end, from, to, note, saved } = await open(page, HOUR, where);
    await expect(note).toHaveText("1 hour");
    const closed = await box(panel);
    await press(start);
    await inside(page, panel, start, calendar(page));
    await expect(calendar(page).locator('td[aria-selected="true"]')).toHaveText("3");
    expect((await box(day(page, "2026-11-03"))).height).toBeGreaterThanOrEqual(device === "desktop" ? 28 : 44);
    await press(day(page, "2026-11-05"));
    await expect(calendar(page)).toHaveCount(0);
    await expect(panel, "the panel stays").toBeVisible();
    await expect(end, "the end goes with the start").toHaveValue("2026-11-05");
    await expect.poll(saved).toEqual(["2026-11-05", "15:45", "2026-11-05", "16:45"]);

    await press(from);
    await inside(page, panel, from, times(page));
    await expect(time(page, "15:45"), "the time of the card is in view").toBeInViewport();
    if (device !== "desktop") await expect(from, "the first tap opens no keyboard").not.toBeFocused();
    await press(time(page, "16:15"));
    await expect(times(page)).toHaveCount(0);
    await expect(to).toHaveValue("17:15");

    await press(to);
    await inside(page, panel, to, times(page));
    await expect(times(page).getByRole("option").first(), "the ends begin at the start, with their length").toHaveText("16:15One time");
    await expect(time(page, "17:15")).toHaveText("17:151 hour");
    await press(time(page, "18:45"));
    await expect(note).toHaveText("2 hours 30 min");
    await expect.poll(saved).toEqual(["2026-11-05", "16:15", "2026-11-05", "18:45"]);
    expect((await box(panel)).width, "the panel keeps its width").toBe(closed.width);

    await panel.getByRole("button", { name: "Done", exact: true }).click();
    await expect(panel).toBeHidden();
  });

  test("each line has its name, its date and its time in one column @gate", async ({ page }) => {
    const { panel, start, end, from, to, field } = await open(page, HOUR);
    const [s, e, f, t] = await Promise.all([start, end, from, to].map(box));
    expect(Math.abs(s.x - e.x)).toBeLessThan(1);
    expect(Math.abs(f.x - t.x)).toBeLessThan(1);
    expect(Math.abs(s.y + s.height / 2 - f.y - f.height / 2)).toBeLessThanOrEqual(1);
    expect(e.y).toBeGreaterThanOrEqual(s.bottom);
    const allDay = panel.getByRole("switch", { name: "All day", exact: true });
    await expect(panel.locator("[data-date-text]")).toHaveText(["Tue, 3 Nov 2026", "Tue, 3 Nov 2026"]);
    for (const control of [start, end, from, to, field("Repeat"), panel.getByRole("button", { name: "Clear dates" }), panel.getByRole("button", { name: "Done" })])
      expect((await box(control)).height).toBeGreaterThanOrEqual(device === "desktop" ? 28 : 44);
    const row = await box(allDay.locator("..")), inner = await box(panel);
    expect(row.width, "All day is one full line").toBeGreaterThan(inner.width - 24);
    expect(row.height).toBeGreaterThanOrEqual(device === "desktop" ? 28 : 44);
    expect(inner.right - (await box(allDay)).right, "with its switch at the right").toBeLessThan(24);
    // The lines start in one column: names, and values.
    const edges = await panel.evaluate((el) => {
      const text = (node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect().x; };
      const select = el.querySelector('[name="repeat_unit"]');
      return { names: [...el.querySelectorAll(".task-date-name, .task-all-day > span")].map(text), values: [...el.querySelectorAll("[data-date-text]")].map(text), repeat: select.getBoundingClientRect().x + parseFloat(getComputedStyle(select).paddingLeft) };
    });
    for (const x of edges.names) expect(Math.abs(x - edges.names[0])).toBeLessThan(1.5);
    for (const x of [...edges.values, edges.repeat]) expect(Math.abs(x - edges.values[0])).toBeLessThanOrEqual(5);
  });

  test("a fault says what to do, in the panel and where the card closes", async ({ page }) => {
    const { panel, to, note, saved } = await open(page, HOUR);
    await to.click();
    await to.fill("1400");
    await to.press("Enter");
    const text = "The end is before the start. Choose 15:45 or later.";
    await expect(to).toHaveValue("14:00");
    await expect(note).toHaveText(text);
    await expect(page.locator("#task-form [data-autosave-status]")).toHaveText(text);
    await page.locator('#task-form .task-editor-header-row > [data-action="dialog-close"]').click();
    const notice = page.locator(".task-close-notice");
    await expect(notice).toContainText(text);
    await notice.getByRole("button", { name: "Continue to edit" }).click();
    await expect(panel).toBeVisible();
    expect(await saved(), "the vault keeps the last good dates").toEqual(["2026-11-03", "15:45", "2026-11-03", "16:45"]);
    await to.fill("16:30");
    await to.press("Enter");
    await expect(note).toHaveText("45 min");
    await expect.poll(saved).toEqual(["2026-11-03", "15:45", "2026-11-03", "16:30"]);
  });
});

test("a person types the times: a short form is enough, and the list follows", async ({ page }) => {
  const { panel, from, to, note, saved } = await open(page, HOUR);
  await from.click();
  await expect(from).toBeFocused();
  await page.keyboard.type("0930");
  await expect(time(page, "09:30"), "the list goes to the typed time").toHaveAttribute("data-active", "");
  await expect(note, "no fault while a person types").toHaveText("1 hour");
  await page.keyboard.press("Enter");
  await expect(times(page)).toHaveCount(0);
  await expect(panel, "Enter sends nothing").toBeVisible();
  await expect(from).toHaveValue("09:30");
  await expect(to).toHaveValue("10:30");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab"); // over the day, the month and the year of the end
  await expect(to).toBeFocused();
  await expect(times(page), "Tab opens no list").toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(time(page, "10:30")).toHaveAttribute("data-active", "");
  await expect(to).toHaveAttribute("aria-activedescendant", "time-1030");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(to).toHaveValue("10:45");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  await expect(times(page)).toHaveCount(0);
  await expect(panel, "Escape closes the list and not the panel").toBeVisible();
  await expect(to).toBeFocused();
  await to.fill("noon");
  await to.blur();
  await expect(note).toHaveText("Write a time, such as 16:45.");
  await to.fill("11");
  await to.blur();
  await expect.poll(saved).toEqual(["2026-11-03", "09:30", "2026-11-03", "11:00"]);
});

for (const where of ["card", "row"]) test(`a press outside keeps a time that a person typed in a short form (${where})`, async ({ page }) => {
  const { panel, to, saved } = await open(page, HOUR, where);
  await to.click();
  await page.keyboard.type("1830");
  await page.mouse.click(where === "card" ? 1200 : 700, 700);
  await expect(panel).toBeHidden();
  await expect.poll(saved).toEqual(["2026-11-03", "15:45", "2026-11-03", "18:30"]);
});

onDevices(["desktop", "ipad"], (device) => test("a press on another field or on the list ends a typed start, and the end goes with it", async ({ page }) => {
  const { from, to, saved } = await open(page, HOUR), press = (control) => (device === "desktop" ? control.click() : control.tap());
  const write = () => expect(async () => { await press(from); await expect(from).toBeFocused({ timeout: 300 }); }).toPass(); // on touch the second tap opens the keyboard
  await write();
  await page.keyboard.type("1100");
  await press(to);
  await expect(to).toHaveValue("12:00");
  await expect(times(page).locator("[data-time]").first()).toHaveText(/^11:00\s*One time$/);
  await expect.poll(saved).toEqual(["2026-11-03", "11:00", "2026-11-03", "12:00"]);
  await page.keyboard.press("Escape");
  await write();
  await page.keyboard.type("14");
  await press(time(page, "14:30"));
  await expect(from).toHaveValue("14:30");
  await expect(to).toHaveValue("15:30");
}));

test("the list opens at the time in the field, also at one that is not a quarter", async ({ page }) => {
  const { from } = await open(page, HOUR);
  await from.selectText();
  await page.keyboard.type("1650");
  await page.keyboard.press("ArrowDown");
  await expect(time(page, "16:50")).toHaveAttribute("data-active", "");
  await page.keyboard.press("Enter");
  await expect(from).toHaveValue("16:50");
});

test("a row says it when it closes with a wrong time, because nothing keeps that edit", async ({ page }) => {
  const { panel, to, saved } = await open(page, HOUR, "row");
  await to.click();
  await page.keyboard.type("14");
  await page.mouse.click(700, 700);
  await expect(panel).toBeHidden();
  await expect(page.locator(".toast")).toContainText("The end is before the start. Choose 15:45 or later. The last change is not saved.");
  expect(await saved()).toEqual(["2026-11-03", "15:45", "2026-11-03", "16:45"]);
});

test("half a date in an empty field is a fault with a name, and the card asks before it closes", async ({ page }) => {
  const { start, note } = await open(page);
  await start.focus();
  await page.keyboard.type("03");
  await page.keyboard.press("Escape");
  await page.locator('#task-form [name="title"]').focus();
  await expect(note).toHaveText("Write the whole date.");
  await page.locator('#task-form .task-editor-header-row > [data-action="dialog-close"]').click();
  await expect(page.locator(".task-close-notice")).toContainText("Write the whole date.");
  await page.getByRole("button", { name: "Continue to edit" }).click();
  await expect(start).toBeFocused();
  await expect(start).toHaveAccessibleDescription("Write the whole date.");
});

test("the end keeps its distance to the start of a draft that came back", async ({ page }) => {
  const { start, end } = await open(page);
  await page.locator("#task-form").evaluate((form) => { // as the card takes its draft back
    form.elements.start.value = "2026-11-10"; form.elements.due.value = "2026-11-12";
    form.elements.repeat_unit.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await start.evaluate((field) => { field.value = "2026-11-11"; field.dispatchEvent(new Event("change", { bubbles: true })); });
  await expect(end).toHaveValue("2026-11-13");
});

test("a calendar opens at the other date of its panel, and elsewhere at today", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  const { start } = await open(page, { due: "2027-03-10" });
  await start.click();
  await expect(calendar(page).getByLabel("Calendar month")).toHaveValue("2");
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelector("#task-form .dialog-body").insertAdjacentHTML("afterbegin", '<label class="field">Other <input type="date" name="other" min="2020-01-05"></label>'));
  await page.locator('[name="other"]').click();
  await expect(calendar(page).getByLabel("Calendar month")).toHaveValue("10");
});

test("a person types a date with the keyboard: the end keeps its distance, and a half date does not save", async ({ page }) => {
  const { start, end, note, saved } = await open(page, DAY);
  const requests = [];
  page.on("request", (r) => { if (r.method() !== "GET" && r.url().includes("/tasks/")) requests.push(r.postData()); });
  await end.focus();
  await page.keyboard.press("Shift+Tab"); // to the year of the start
  await expect(start).toHaveCSS("opacity", "1");
  await page.keyboard.press("2");
  await expect(start).toHaveValue("0002-11-03");
  await expect(end, "the end does not go to year 2").toHaveValue("2026-11-06");
  await expect(note, "and the panel waits with its text").toHaveText("4 days");
  for (const key of ["0", "2", "7"]) await page.keyboard.press(key);
  await expect(start).toHaveValue("2027-11-03");
  await expect(end).toHaveValue("2027-11-06");
  await expect(note).toHaveText("4 days");
  await expect.poll(saved).toEqual(["2027-11-03", null, "2027-11-06", null]);
  expect(requests.join(), "no year of one digit went to the server").not.toContain("0002");
});

test("the days of the range have a tint, and days before the start are off for the end", async ({ page }) => {
  const { start, end, note, saved } = await open(page, DAY);
  await end.click();
  await expect(calendar(page).locator("td.in-range")).toHaveCount(4);
  const colour = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await colour(day(page, "2026-11-04").locator(".."))).not.toBe(await colour(day(page, "2026-11-11").locator("..")));
  await expect(day(page, "2026-11-02")).toBeDisabled();
  await expect(day(page, "2026-11-03")).toBeEnabled();
  await day(page, "2026-11-09").click();
  await expect(note).toHaveText("7 days");
  await expect.poll(saved).toEqual(["2026-11-03", null, "2026-11-09", null]);
  // A typed end before the start.
  await end.fill("2026-11-01");
  await end.blur();
  await expect(note).toHaveText("The end is before the start. Choose 3 Nov 2026 or later.");
  await start.click();
  await expect(calendar(page), "the calendar moves to the other date").toHaveCount(1);
  expect((await box(calendar(page))).bottom, "and opens below its line").toBeLessThanOrEqual((await box(end)).y);
  await start.click();
  await expect(calendar(page), "a second press closes it").toHaveCount(0);
});

test("the keys choose a day, and each date clears on its own", async ({ page }) => {
  const { panel, start, end, note, saved } = await open(page, HOUR);
  await start.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(day(page, "2026-11-03")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(calendar(page)).toHaveCount(0);
  await expect(start, "the focus comes back to the date").toBeFocused();
  await expect.poll(saved).toEqual(["2026-11-04", "15:45", "2026-11-04", "16:45"]);
  await end.click();
  await calendar(page).getByRole("button", { name: "Clear", exact: true }).click();
  await expect(panel.locator('[data-date-text="due"]')).toHaveText("Add date");
  await expect(note).toBeHidden();
  await expect.poll(saved, "times need two dates").toEqual(["2026-11-04", null, null, null]);
  await panel.getByRole("button", { name: "Clear dates" }).click();
  await expect.poll(saved).toEqual([null, null, null, null]);
});

test("the month menu opens over the calendar and does not close it", async ({ page }) => {
  const { start, saved } = await open(page, DAY);
  await start.click();
  await calendar(page).getByLabel("Calendar month").click();
  await page.locator(".select-menu").getByRole("option", { name: "December" }).click();
  await expect(calendar(page)).toBeVisible();
  await day(page, "2026-12-01").click();
  await expect.poll(saved).toEqual(["2026-12-01", null, "2026-12-04", null]);
});

test("one part is open at a time, and a press on another line closes it after its click", async ({ page }) => {
  const { panel, start, from, field } = await open(page, HOUR);
  await start.click();
  await from.click();
  await expect(calendar(page)).toHaveCount(0);
  await expect(times(page)).toBeVisible();
  const allDay = panel.getByRole("switch", { name: "All day", exact: true });
  await panel.getByText("All day", { exact: true }).click();
  await expect(allDay, "the press reached the line under the list").toBeChecked();
  await expect(times(page)).toHaveCount(0);
  await start.click();
  await field("Repeat").click();
  await expect(calendar(page)).toHaveCount(0);
  await page.locator(".select-menu").getByRole("option", { name: "Every week" }).click();
  await expect(field("Repeat interval")).toBeVisible();
  await field("Repeat interval").fill("500");
  await expect(panel.locator("[data-repeat-fault]")).toHaveText("Write a number from 1 to 365 for the repeat.");
  await field("Repeat interval").fill("2");
  await expect(panel.locator("[data-repeat-fault]")).toBeHidden();
});

test("with one date turned off the other keeps its calendar, and a start that passes a hidden end takes it along", async ({ page }) => {
  const { start, end, saved } = await open(page, DAY);
  const off = (field) => page.evaluate((name) => document.documentElement.setAttribute("data-fields-off", name), field);
  await off("start");
  await expect(start).toBeHidden();
  await end.click();
  await day(page, "2026-11-12").click();
  await expect.poll(saved).toEqual(["2026-11-03", null, "2026-11-12", null]);
  await off("due");
  await expect(end).toBeHidden();
  await start.click();
  await day(page, "2026-11-05").click();
  await expect.poll(saved, "the hidden end stays").toEqual(["2026-11-05", null, "2026-11-12", null]);
  await start.click();
  await day(page, "2026-11-20").click();
  await expect.poll(saved).toEqual(["2026-11-20", null, "2026-11-27", null]);
});

test("a date that a source keeps does not move, and it limits the start", async ({ page }) => {
  const { start, end, note, saved } = await open(page, DAY);
  await end.evaluate((el) => { el.disabled = true; });
  await start.fill("2026-11-09");
  await start.blur();
  await expect(note).toHaveText("The start is after the end. Choose 6 Nov 2026 or earlier.");
  await expect(end).toHaveValue("2026-11-06");
  await start.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(day(page, "2026-11-09")).toBeDisabled();
  await expect(day(page, "2026-11-06"), "the focus goes to the nearest day that is on").toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await saved())[0]).toBe("2026-11-06");
});

test("an open calendar goes away with its field, without a change", async ({ page }) => {
  const { start, saved } = await open(page, DAY);
  await start.click();
  await page.evaluate(() => { window.changes = 0; document.addEventListener("change", () => window.changes++, true); document.querySelector(".task-date-range").remove(); });
  await expect(calendar(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.changes)).toBe(0);
  expect(await saved()).toEqual(["2026-11-03", null, "2026-11-06", null]);
});

test("the list of times has a thin, round scrollbar without a track or arrows @gate", async ({ page, browserName }) => {
  const { panel, to } = await open(page, HOUR);
  await to.click();
  const look = await times(page).evaluate((el) => {
    const part = (name) => getComputedStyle(el, `::-webkit-scrollbar${name}`), probe = document.body.appendChild(document.createElement("i"));
    probe.style.background = "color-mix(in srgb, var(--muted) 50%, transparent)";
    const quiet = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { width: el.offsetWidth - el.clientWidth, thumb: part("-thumb").backgroundColor, clip: part("-thumb").backgroundClip, radius: part("-thumb").borderTopLeftRadius, track: part("-track").backgroundColor, arrows: part("-button").display, standard: getComputedStyle(el).scrollbarColor, quiet };
  });
  if (browserName === "firefox") expect(look.standard, "no part for the scrollbar there").toBe(`${look.quiet} rgba(0, 0, 0, 0)`);
  else {
    expect(look).toMatchObject({ thumb: look.quiet, clip: "padding-box", radius: "6px", track: "rgba(0, 0, 0, 0)", arrows: "none" });
    expect(look.width).toBe(12);
  }
  // The lengths beside the ends stay clear of it.
  const [list, length] = await time(page, "16:45").evaluate((row) => [row.parentElement.getBoundingClientRect().x + row.parentElement.clientWidth, row.lastElementChild.getBoundingClientRect().right]); // in one step, because the panel can slide
  expect(length).toBeLessThanOrEqual(list);
  await page.screenshot({ path: test.info().outputPath("times.png") });
  expect(await panel.evaluate((el) => el.scrollHeight - el.clientHeight), "the panel itself has room").toBeLessThanOrEqual(1);
});

test.describe("in a low window", () => {
  test.use({ viewportSize: { width: 900, height: 420 } });
  test("the panel scrolls, shows the part that opens, and keeps Done in view", async ({ page }) => {
    const { panel, end } = await open(page, HOUR);
    await end.click();
    const view = await box(panel);
    expect(view.y).toBeGreaterThanOrEqual(0);
    expect(view.bottom).toBeLessThanOrEqual(420);
    await expect(calendar(page).getByRole("button", { name: "Today" }), "the calendar comes into view").toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole("button", { name: "Done", exact: true })).toBeInViewport({ ratio: 1 });
    await day(page, "2026-11-05").click();
    await expect(panel.locator("[data-date-length]")).toHaveText("2 days 1 hour");
  });
});
