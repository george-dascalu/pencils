// Repeat sits under a card's dates in the card editor and the date popover: a card with a rule shows the
// repeat mark beside its date everywhere, and its next card appears when it is done.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";
import { openDates } from "../helpers/card-fields.mjs";
import { goToDay } from "../helpers/agenda-range.mjs";

const app = useApp();
const DAY = "2026-11-04", NEXT = "2026-11-11", LABEL = "Repeats every week";
async function seed(input = {}) {
  const project = await app.store.createProject({ title: "Planner" });
  const card = await app.store.createTask(project.id, { title: "Gym", start: DAY, due: DAY, start_time: "18:00", due_time: "19:00", tags: ["health"], ...input });
  return { project, card, tasks: async () => (await app.store.snapshot(project.id)).tasks };
}
const rule = async ({ tasks, card }) => (await tasks()).find((t) => t.id === card.id).recurrence ?? null;
const choose = async (page, host, name) => {
  await host.locator('[name="repeat_unit"]').click();
  await page.locator("#shared-select-menu").getByRole("option", { name, exact: true }).click();
};
const openCard = (page, id) => page.locator(`[data-action="task-open"][data-id="${id}"]:visible`).first().click();
const closeViewOptions = async (page) => { if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click(); };

onDevices(["desktop", "phone"], () => test("a card set to repeat every week shows its mark, and Done makes next week's card", async ({ page, device }) => {
  const it = await seed();
  await page.clock.setFixedTime(new Date(`${DAY}T12:00:00`));
  await page.goto(`${app.base}/#project/${it.project.id}/list`);
  const row = page.locator(`.task-row[data-task-order-row="${it.card.id}"]`), mark = row.locator(".task-repeat-mark:visible");
  await expect(row).toBeVisible();
  await expect(mark).toHaveCount(0);
  await openCard(page, it.card.id);
  const form = page.locator("#task-form"), repeat = form.locator("[data-task-repeat]"), every = repeat.locator('[name="repeat_interval"]');
  await openDates(page);
  await expect(every).toBeHidden();
  await choose(page, repeat, "Every week");
  await expect.poll(() => rule(it)).toEqual({ unit: "week", interval: 1 });
  // One row at control height, inside the editor.
  await expect(every).toBeVisible();
  const [box, select, number] = await Promise.all([repeat, repeat.locator("select"), every].map((el) => el.boundingBox()));
  expect(select.height).toBeGreaterThanOrEqual(device === "phone" ? 44 : 28);
  expect(number.height).toBe(select.height);
  expect(Math.abs(number.y - select.y)).toBeLessThanOrEqual(1);
  expect(number.x + number.width).toBeLessThanOrEqual(box.x + box.width + 1);
  await every.fill("2");
  await expect(repeat.locator("option:checked")).toHaveText("Every 2 weeks");
  await expect.poll(() => rule(it)).toEqual({ unit: "week", interval: 2 });
  await every.fill("1");
  await expect.poll(() => rule(it)).toEqual({ unit: "week", interval: 1 });
  await page.locator('.task-dialog [data-action="dialog-close"]:visible').click();
  await expect(mark).toHaveAttribute("aria-label", LABEL);
  await expect(mark).toHaveCSS("display", "flex");
  await expect(row.locator("[data-row-dates]:visible")).toHaveAttribute("title", new RegExp(LABEL));
  // The date keeps its whole text beside the mark, in one box.
  expect(await row.locator("[data-row-dates]:visible").evaluate((el) => {
    const due = el.querySelector(".due"), box = el.getBoundingClientRect(), icon = el.querySelector(".task-repeat-mark").getBoundingClientRect();
    return due.scrollWidth <= due.clientWidth + 1 && icon.right <= box.right - 2 && icon.left >= due.getBoundingClientRect().right - 0.5;
  })).toBe(true);

  await page.goto(`${app.base}/#project/${it.project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  await closeViewOptions(page);
  const week = page.locator(`.calendar-timed-card[data-calendar-card="${it.card.id}"]`);
  await expect(week.locator(".task-repeat-mark")).toBeVisible();
  await expect(week.locator(".calendar-card-title")).toHaveAttribute("aria-label", new RegExp(LABEL));
  await (await reveal(page.locator("#calendar-mode"))).selectOption("board");
  await closeViewOptions(page);
  const planner = page.locator(`.week-board-card[data-calendar-card="${it.card.id}"]`);
  await expect(planner.locator(".task-repeat-mark")).toBeVisible();
  await expect(planner.locator(".row-date-summary")).toHaveText("18:00 – 19:00");
  expect(await planner.locator(".row-date-summary .due").evaluate((el) => el.scrollWidth - el.clientWidth), "the hours stay whole").toBeLessThanOrEqual(1);
  await planner.locator('select[data-row-field="status"]').selectOption("done", { force: true });
  await expect.poll(async () => (await it.tasks()).length).toBe(2);
  const next = (await it.tasks()).find((t) => t.id !== it.card.id);
  expect([next.title, next.start, next.due, next.start_time, next.due_time, next.tags]).toEqual(["Gym", NEXT, NEXT, "18:00", "19:00", ["health"]]);
  await (device === "phone" ? goToDay(page, NEXT) : page.getByRole("button", { name: "Next period", exact: true }).click());
  const nextCard = page.locator(`.week-board-cell[data-calendar-date="${NEXT}"] .week-board-card[data-calendar-card="${next.id}"]`);
  await expect(nextCard.locator(".row-date-summary")).toHaveText("18:00 – 19:00");
  await expect(nextCard.locator(".task-repeat-mark")).toBeVisible();

  // Cleared, the mark goes.
  await nextCard.locator(".week-board-title").click();
  await openDates(page);
  await choose(page, form.locator("[data-task-repeat]"), "Does not repeat");
  await expect.poll(async () => (await it.tasks()).find((t) => t.id === next.id).recurrence).toBe(null);
  await page.locator('.task-dialog [data-action="dialog-close"]:visible').click();
  await expect(nextCard).toBeVisible();
  await expect(nextCard.locator(".task-repeat-mark")).toHaveCount(0);
}));

onDevices(["desktop", "phone"], () => test("the date popover in List sets the rule, and needs a date for it", async ({ page }) => {
  const it = await seed({ start: null, start_time: null, due_time: null });
  await page.goto(`${app.base}/#project/${it.project.id}/list`);
  const row = page.locator(`.task-row[data-task-order-row="${it.card.id}"]`);
  await row.locator("[data-row-dates]:visible").click();
  const popover = page.locator("#task-dates-popover"), repeat = popover.locator("[data-task-repeat]"), unit = repeat.locator("select");
  await choose(page, repeat, "Every month");
  await expect(popover).toBeVisible();
  await expect.poll(() => rule(it)).toEqual({ unit: "month", interval: 1 });
  await repeat.locator("input").fill("400");
  await repeat.locator("input").press("Enter");
  await expect(popover.getByRole("alert")).toHaveText("Repeat every 1 to 365 days, weeks or months.");
  expect(await rule(it)).toEqual({ unit: "month", interval: 1 });
  await repeat.locator("input").fill("3");
  await repeat.locator("input").press("Enter");
  await expect.poll(() => rule(it)).toEqual({ unit: "month", interval: 3 });
  // The row redraws once the popover closes.
  await popover.getByRole("button", { name: "Close date editor", exact: true }).click();
  await expect(row.locator(".task-repeat-mark:visible")).toHaveAttribute("aria-label", "Repeats every 3 months");
  await row.locator("[data-row-dates]:visible").click();
  await expect(repeat.locator("option:checked")).toHaveText("Every 3 months");
  // Without dates the rule waits: the control is off and says why, and no mark shows.
  await popover.getByRole("button", { name: "Clear dates", exact: true }).click();
  await expect(unit).toBeDisabled();
  await expect(repeat).toHaveAttribute("title", "Set a start or due date to repeat this card");
  await expect(unit).toHaveAccessibleName("Repeat. Set a start or due date to repeat this card");
  await popover.getByRole("button", { name: "Close date editor", exact: true }).click();
  await expect(row.locator(".task-repeat-mark")).toHaveCount(0);
  await expect.poll(async () => (await it.tasks())[0].due).toBe(null);
  expect(await rule(it)).toEqual({ unit: "month", interval: 3 });
}));

test("the card menu's Dates reaches Repeat, and untimed, Agenda, Kanban and board cards show the mark", async ({ page }) => {
  const it = await seed({ start_time: null, due_time: null });
  const board = (await app.store.snapshot(it.project.id)).boards[0];
  await app.store.updateBoard(it.project.id, board.id, { revision: board.revision, nodes: [{ id: "card-a", type: "task", task: it.card.id, x: 200, y: 160, w: 360, h: 240 }] });
  await page.clock.setFixedTime(new Date(`${DAY}T12:00:00`));
  await page.goto(`${app.base}/#project/${it.project.id}/kanban`);
  const kanban = page.locator(`.kanban-card[data-drag-task="${it.card.id}"]`);
  await kanban.click({ button: "right" });
  await page.locator('[data-card-action="dates"]').click();
  await choose(page, page.locator("#task-dates-popover"), "Every day");
  await expect.poll(() => rule(it)).toEqual({ unit: "day", interval: 1 });
  await page.getByRole("button", { name: "Close date editor", exact: true }).click();
  await expect(kanban.locator(".task-repeat-mark")).toBeVisible();
  await page.goto(`${app.base}/#project/${it.project.id}/calendar`);
  for (const [mode, card] of [["week", ".calendar-task"], ["month", ".calendar-task"], ["agenda", ".agenda-row"], ["board", ".week-board-card"]]) {
    await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
    await expect(page.locator(`${card}[data-calendar-card="${it.card.id}"] .task-repeat-mark`), mode).toBeVisible();
  }
  // Under its day an untimed card still leaves out the date.
  await expect(page.locator(".week-board-card .row-date-summary")).toHaveCSS("display", "none");
  await page.goto(`${app.base}/#project/${it.project.id}/board`);
  await expect(page.locator(".board-node.task .task-repeat-mark")).toHaveAttribute("aria-label", "Repeats every day");
  await expect(page.locator(".board-node.task .task-repeat-mark")).toBeVisible();
  // With both dates off in the project, Repeat and its mark go too.
  const project = (await app.store.snapshot(it.project.id)).project;
  await app.store.updateProject(project.id, { revision: project.revision, schema: { ...project.schema, off: ["start", "due"] } });
  await page.goto(`${app.base}/#project/${it.project.id}/list`);
  await page.reload();
  await expect(page.locator(`.task-row[data-task-order-row="${it.card.id}"]`)).toBeVisible();
  await expect(page.locator(".task-repeat-mark:visible")).toHaveCount(0);
  await openCard(page, it.card.id);
  await expect(page.locator("#task-form [data-task-dates-open]")).toBeHidden();
});

// The Repeat row follows the dates and its own two controls. It redrew on each keystroke anywhere
// in the editor, which made typing a long description slow (the 0.23.75 release found it on iPad).
test("typing in the description leaves the Repeat row alone; a date still updates it", async ({ page }) => {
  const it = await seed({ start: null, due: null, start_time: null, due_time: null });
  await page.goto(`${app.base}/#project/${it.project.id}/list`);
  await openCard(page, it.card.id);
  const form = page.locator("#task-form"), unit = form.locator('[data-task-repeat] [name="repeat_unit"]');
  await expect(unit).toBeDisabled();
  await form.evaluate((el) => {
    window.repeatChanges = 0;
    new MutationObserver((records) => (window.repeatChanges += records.length)).observe(el.querySelector("[data-task-repeat]"), { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await form.locator(".inline-rich").fill("A line\nAnother line");
  await form.locator('[name="title"]').fill("Gym again");
  expect(await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(window.repeatChanges))))).toBe(0);
  await openDates(page);
  await form.locator('[name="due"]').fill(DAY);
  await expect(unit).toBeEnabled();
});
