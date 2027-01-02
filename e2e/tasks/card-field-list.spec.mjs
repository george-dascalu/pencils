// Owner decision, 1 January 2027 (F0.24-74): the fields of the card editor are one list, a row for each
// field with its name at the left and its value at the right, the same at every width. So nothing moves
// while the panel changes its width, the text takes the free height, and the tabs stay at the bottom.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openDates } from "../helpers/card-fields.mjs";
import { newCard } from "../helpers/new-card.mjs";

const TITLE = "Agree the order of the evening with the harbour office, the crane crew and the two sound teams before the gates open";
const app = useApp(async (store) => {
  const organisation = await store.createOrganisation({ title: "Harbour", people: [{ id: "mara", name: "Mara Lind" }], teams: [{ id: "team", name: "Team", members: ["mara"] }] });
  const project = await store.createProject({ title: "Harbour Festival", key: "FEST", organisation: organisation.id, teams: ["team"] });
  const year = new Date().getFullYear();
  const usualCard = { title: "Build the main stage", assignee: "Mara Lind", status: "in-progress", priority: "high", start: `${year}-01-15`, due: `${year}-01-15`, start_time: "09:00", due_time: "17:30", tags: ["Stage", "Crew"], body: "The crew builds the stage on the morning of the first day.\n\n- [x] Book the crane\n- [ ] Send the power list" };
  const usual = await store.createTask(project.id, usualCard);
  // With a related card, whose row takes more lines in a narrow panel.
  const related = await store.createTask(project.id, { title: TITLE, assignee: "Mara Lind", due: `${year}-01-14` });
  await store.updateTask(project.id, usual.id, { revision: usual.revision, related_records: [related.id] });
  const empty = await store.createTask(project.id, { title: "Lunch", start: `${year}-01-15`, due: `${year}-01-16` });
  const longCard = { title: TITLE, body: "Line\n\n".repeat(60), recurrence: { unit: "week", interval: 2 }, start: `${year}-01-15` };
  const long = await store.createTask(project.id, longCard);
  return { project, usual, usualCard, empty, long, longCard, year };
});
const form = (page) => page.locator("#task-form");
const box = (locator) => locator.boundingBox();
const saved = async (card) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === card.id);
async function open(page, card = app.usual) {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await expect(form(page).locator(".task-description .inline-rich")).toBeVisible();
}
// The distance of each part from the top of the card.
const tops = (page) => page.evaluate(() => {
  const dialog = document.querySelector("dialog.task-dialog"), top = dialog.getBoundingClientRect().top;
  const at = (selector) => Math.round(dialog.querySelector(selector).getBoundingClientRect().top - top);
  return { key: at(".task-key"), title: at(".title-input"), status: at('select[name="status"]'), priority: at('[data-task-picker="priority"]'), dates: at("[data-task-dates-open]"), tags: at(".tag-combo"), text: at(".task-description .inline-rich"), tabs: at(".task-section-tabs") };
});
async function toWidth(page, width) {
  const grip = await box(page.locator(".task-panel-resizer")), card = await box(page.locator("dialog.task-dialog"));
  await page.mouse.move(grip.x + 2, 400);
  await page.mouse.down();
  await page.mouse.move(grip.x + 2 + card.width - width, 400, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await box(page.locator("dialog.task-dialog"))).width)).toBe(width);
}

test.describe("the card panel", () => {
  test.use({ viewportSize: { width: 1538, height: 900 } });

  test("the width that a person chose stays in a second tab and after a new start", async ({ page }) => {
    const shown = (at) => at.locator("dialog.task-dialog").evaluate((el) => Math.round(el.getBoundingClientRect().width));
    await open(page, app.usual);
    const second = await page.context().newPage();
    await open(second, app.usual);
    await second.keyboard.press("Escape");
    await expect(second.locator("dialog.task-dialog")).toHaveCount(0);
    await toWidth(page, 700);
    await second.locator(`[data-action="task-open"][data-id="${app.usual.id}"]:visible`).first().click();
    await expect(second.locator("dialog.task-dialog")).toBeVisible();
    expect(await shown(second), "a tab that was open before").toBe(700);
    await second.close();
    await page.locator(".task-panel-resizer").focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => shown(page)).toBe(720);
    await page.reload();
    await open(page, app.usual);
    expect(await shown(page), "a new start, and a width from the arrow keys").toBe(720);
    await page.setViewportSize({ width: 620, height: 900 });
    await expect.poll(() => shown(page), "a smaller window makes it narrow").toBeLessThan(620);
    await page.setViewportSize({ width: 1538, height: 900 });
    await expect.poll(() => shown(page), "and does not change the choice").toBe(720);
    // The choice is wider than the window. A try to make the card wider there changes nothing, so the choice stays.
    await toWidth(page, 1100);
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(() => shown(page)).toBeLessThan(900);
    const most = await shown(page), grip = await box(page.locator(".task-panel-resizer"));
    await page.locator(".task-panel-resizer").focus();
    await page.keyboard.press("ArrowLeft");
    await page.mouse.move(grip.x + 2, 400);
    await page.mouse.down();
    await page.mouse.move(grip.x - 20, 400, { steps: 3 });
    await page.mouse.up();
    expect(await shown(page)).toBe(most);
    await page.setViewportSize({ width: 1538, height: 900 });
    await expect.poll(() => shown(page)).toBe(1100);
    await page.reload();
    await open(page, app.usual);
    expect(await shown(page)).toBe(1100);
  });

  for (const kind of ["usual", "empty"]) test(`nothing moves up or down at any width, in the ${kind} card @gate`, async ({ page }) => {
    await open(page, app[kind]);
    await toWidth(page, 1170);
    const first = await tops(page);
    for (const width of [1000, 936, 830, 760, 720, 665, 600, 579, 560, 505, 455, 440, 400, 360]) {
      await toWidth(page, width);
      expect(await tops(page), `at ${width}px`).toEqual(first);
      expect(await form(page).evaluate((el) => [...el.querySelectorAll(".task-editor-header-row, .dialog-body")].map((e) => e.scrollWidth - e.clientWidth)), `nothing is cut at ${width}px`).toEqual([0, 0]);
    }
  });

  test("the text takes the free height and the tabs keep their place from section to section @gate", async ({ page }) => {
    await open(page);
    const dialog = await box(page.locator("dialog.task-dialog")), text = form(page).locator(".task-description .inline-rich"), tabs = form(page).locator(".task-section-tabs");
    const t = await box(text), tools = await box(form(page).locator(".task-description > .task-rich-tools")), sections = await box(form(page).locator(".task-sections"));
    expect(tools.y - t.y - t.height, "the text ends at the place of its tools").toBeLessThanOrEqual(1);
    expect(sections.y - tools.y - tools.height, "the tools end at the sections").toBeLessThanOrEqual(24);
    expect(t.height, "it is the largest part of the card").toBeGreaterThan(sections.height * 2.5);
    const at = (await box(tabs)).y;
    for (const tab of ["notes", "relationships", "documents", "boards", "attachments"]) {
      await form(page).locator(`[data-section-tab="${tab}"]`).click();
      await expect(form(page).locator(`[data-section-tab="${tab}"]`)).toHaveAttribute("aria-selected", "true");
      expect((await box(tabs)).y, tab).toBe(at);
    }
    await expect(form(page).locator(".description-resize"), "the grip has a value from the start").toHaveAttribute("aria-valuenow", String(Math.round((await box(form(page).locator(".task-description"))).height)));
    const panel = await box(form(page).locator(".task-section-panel:visible"));
    expect(dialog.y + dialog.height - panel.y - panel.height, "the sections end at the bottom of the card").toBeLessThanOrEqual(14);
    await expect(form(page).locator('[role="tabpanel"]:visible')).toHaveCount(1);
  });

  test("a save says so without a move, and a long text scrolls in its own place", async ({ page }) => {
    await open(page, app.long);
    const first = await tops(page), text = form(page).locator(".task-description .inline-rich"), status = form(page).locator("[data-autosave-status]");
    expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
    await text.click();
    await page.keyboard.type("More ");
    await expect(status).toHaveText("Unsaved changes…");
    await expect(status).toBeVisible();
    expect(await tops(page)).toEqual(first);
    await expect(status).toHaveText("");
    expect(await tops(page)).toEqual(first);
  });
});

onDevices(["desktop", "ipad", "phone"], (device) => {
  test("each field is a row: its name at the left, its value at the right @gate", async ({ page }) => {
    await open(page);
    const rows = [];
    for (const [name, value] of [["Assignee", ".task-assignee-choice"], ["Status", 'select[name="status"]'], ["Priority", '[data-task-picker="priority"] .task-picker-trigger'], ["Dates", "[data-task-dates-open]"], ["Tags", ".tag-combo .tag-chip"]]) {
      const l = await box(form(page).locator(".task-metadata .field-name", { hasText: name })), v = await box(form(page).locator(value).first());
      expect(Math.abs(l.y + l.height / 2 - v.y - v.height / 2), `${name} is on the line of its value`).toBeLessThanOrEqual(2);
      expect(l.x + l.width, `${name} is before its value`).toBeLessThanOrEqual(v.x);
      if (device !== "desktop") expect(v.height, `${name} keeps a target for a finger`).toBeGreaterThanOrEqual(name === "Tags" ? 36 : 44);
      // The box of a value has 8px before its words (F0.24-81), and the chip is such a word.
      rows.push({ name, x: name === "Tags" ? v.x - 8 : v.x, y: v.y + v.height / 2 });
    }
    rows.slice(1).forEach((row, i) => {
      expect(Math.abs(row.x - rows[i].x), `${row.name} starts where ${rows[i].name} starts`).toBeLessThanOrEqual(1);
      expect(row.y, `${row.name} is below ${rows[i].name}`).toBeGreaterThan(rows[i].y + 20);
    });
  });

  test("the dates are one value, which opens and closes their editor @gate", async ({ page }) => {
    const card = await app.store.createTask(app.project.id, app.usualCard);
    await open(page, card);
    const value = form(page).locator("[data-task-dates-open]"), panel = form(page).locator(".task-dates-popover");
    const day = (text) => page.evaluate((text) => new Date(`${text}T12:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }), text);
    await expect(value).toHaveText(`${await day(`${app.year}-01-15`)}, 09:00 – 17:30`);
    await expect(panel).toBeHidden();
    await openDates(page);
    await expect(value).toHaveAttribute("aria-expanded", "true");
    const p = await box(panel), view = page.viewportSize();
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(view.width);
    expect(p.y + p.height).toBeLessThanOrEqual(view.height);
    await panel.getByLabel("End time", { exact: true }).fill("18:15");
    await panel.getByLabel("End time", { exact: true }).blur();
    await expect.poll(async () => (await saved(card)).due_time).toBe("18:15");
    await expect(value).toContainText("09:00 – 18:15");
    await panel.getByLabel("Repeat", { exact: true }).selectOption("week");
    await expect(value).toContainText("every week");
    await expect.poll(async () => (await saved(card)).recurrence).toEqual({ unit: "week", interval: 1 });
    // Escape closes the dates and not the card, and the value has the focus again.
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(form(page)).toBeVisible();
    await expect(value).toBeFocused();
    await expect(value).toHaveAttribute("aria-expanded", "false");
    // A second press on the value closes them, and so does a press beside them.
    await openDates(page);
    await value.click();
    await expect(panel).toBeHidden();
    await openDates(page);
    await form(page).locator(".task-metadata .field-name", { hasText: "Tags" }).click();
    await expect(panel).toBeHidden();
    await expect(form(page)).toBeVisible();
    // Clear dates takes the times with them. The rule of the repeat stays for the next date.
    await openDates(page);
    await panel.getByRole("button", { name: "Clear dates" }).click();
    await expect.poll(async () => { const t = await saved(card); return [t.start, t.due, t.start_time, t.due_time].map((v) => v || null); }).toEqual([null, null, null, null]);
    await expect(value).toHaveText("+ Add");
    await expect(value).toHaveAccessibleName(/no dates/i);
  });

  if (device !== "desktop") test("a tap on the name of the tags opens no keyboard", async ({ page }) => {
    await open(page);
    await form(page).locator(".task-tags > .field-name").tap();
    await expect(form(page).locator("[data-tag-input]")).not.toBeFocused();
    await form(page).locator("[data-tag-input]").tap();
    await expect(form(page).locator("[data-tag-input]")).toBeFocused();
  });

  test("a long title shows whole, and stays one line of text @gate", async ({ page }) => {
    const card = await app.store.createTask(app.project.id, app.longCard);
    await open(page, card);
    const title = form(page).locator('[name="title"]');
    await expect(title).toHaveValue(TITLE);
    expect(await title.evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth].map((n) => n > 1)), "nothing of it is cut").toEqual([false, false]);
    const tall = (await box(title)).height;
    await title.fill("Short");
    await expect.poll(async () => (await box(title)).height).toBeLessThan(tall);
    await title.press("End");
    await title.press("Enter");
    await expect(title).toHaveValue("Short");
    await title.evaluate((el) => { el.value = "Two\nlines"; el.dispatchEvent(new Event("input", { bubbles: true })); });
    await expect(title).toHaveValue("Two lines");
    await expect.poll(async () => (await saved(card)).title).toBe("Two lines");
  });
});

test("the list has a row only for the fields that the project uses", async ({ page }) => {
  const project = await app.store.createProject({ title: "Harbour Days" });
  const snapshot = await app.store.snapshot(project.id);
  await app.store.updateProject(project.id, { revision: snapshot.project.revision, schema: { ...snapshot.config, off: ["assignee", "start", "tags"] } });
  const card = await app.store.createTask(project.id, { title: "Lunch", due: `${app.year}-01-15` });
  await page.goto(`${app.base}/#project/${project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await expect(form(page).locator(".task-metadata .field-name:visible")).toHaveText(["Status", "Priority", "Dates"]);
  await expect(form(page).locator("[data-task-dates-open]")).not.toContainText("–");
  await openDates(page);
  await expect(form(page).getByLabel("End date", { exact: true }), "the first date that shows has the focus").toBeFocused();
});

test("the month and the year of the calendar are not fields of the card", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const calendar = page.locator("#shared-date-picker"), year = calendar.getByLabel("Calendar year", { exact: true });
  const browse = async () => {
    await newCard(page);
    await (await openDates(page)).getByLabel("Start date", { exact: true }).click();
    await year.fill(String(app.year + 1));
    await year.press("Tab");
    await expect(calendar.locator("[data-date-value]").nth(15)).toHaveAttribute("data-date-value", new RegExp(`^${app.year + 1}-`));
  };
  await browse();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await form(page).locator('[data-action="dialog-close"]').click();
  await expect(form(page)).toHaveCount(0);
  await browse();
  await expect(page.locator(".draft-notice"), "a look at another year is no draft").toHaveCount(0);
  const cards = (await app.store.snapshot(app.project.id)).tasks.length;
  await form(page).locator('[name="title"]').evaluate((el) => { el.value = "Not yet"; });
  await year.press("Enter");
  await year.fill("99999");
  await year.press("Enter");
  expect(await form(page).evaluate((el) => el.checkValidity()), "a year that the calendar cannot show is no fault of the card").toBe(true);
  await expect(form(page), "Enter in the year makes no card").toBeVisible();
  expect((await app.store.snapshot(app.project.id)).tasks.length).toBe(cards);
});

test("the dates close when the focus goes to another field, and the value says what is wrong with them", async ({ page }) => {
  const card = await app.store.createTask(app.project.id, app.usualCard);
  await open(page, card);
  const panel = await openDates(page), value = form(page).locator("[data-task-dates-open]");
  await panel.getByLabel("End time", { exact: true }).fill("08:00");
  await form(page).locator('[name="title"]').focus();
  await expect(panel).toBeHidden();
  await expect(value).toHaveAccessibleName(/The end is before the start\. Choose 09:00 or later\.$/);
  await expect(value).toHaveAttribute("title", "The end is before the start. Choose 09:00 or later.");
  // Close asks first, and Keep editing opens the field that needs a correction.
  await form(page).locator('[data-action="dialog-close"]').click();
  await page.getByRole("button", { name: "Continue to edit" }).press("Enter");
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel("End time", { exact: true })).toBeFocused();
  await panel.getByLabel("End time", { exact: true }).fill("18:00");
  await page.keyboard.press("Escape");
  await expect(value).not.toHaveAttribute("title", /./);
  await expect.poll(async () => (await saved(card)).due_time).toBe("18:00");
});

test("the new card form has the same list, and its dates are saved with the card", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await newCard(page);
  await expect(form(page).locator(".task-metadata .field-name:visible")).toHaveText(["Assignee", "Status", "Priority", "Dates", "Tags"]);
  const title = form(page).locator('[name="title"]');
  await title.fill("Order the lights");
  const panel = await openDates(page);
  await panel.getByLabel("Start date", { exact: true }).fill(`${app.year}-02-03`);
  await page.keyboard.press("Escape");
  if (await page.locator("#shared-date-picker").isVisible()) await page.keyboard.press("Escape");
  await title.press("Enter");
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.title === "Order the lights")?.start).toBe(`${app.year}-02-03`);
});

test("a new card form without the text gives its height to the sections", async ({ page }) => {
  const project = await app.store.createProject({ title: "Harbour Notes" });
  const snapshot = await app.store.snapshot(project.id);
  await app.store.updateProject(project.id, { revision: snapshot.project.revision, schema: { ...snapshot.config, create_off: ["description"] } });
  await page.goto(`${app.base}/#project/${project.id}/list`);
  await newCard(page);
  const fields = await box(form(page).locator(".task-metadata")), tabs = await box(form(page).locator(".task-section-tabs")), foot = await box(form(page).locator(".task-editor-foot"));
  expect(tabs.y - fields.y - fields.height, "the tabs follow the fields").toBeLessThanOrEqual(20);
  const panel = await box(form(page).locator('[role="tabpanel"]:visible'));
  expect(foot.y - panel.y - panel.height, "the section ends at Create card").toBeLessThanOrEqual(14);
});
