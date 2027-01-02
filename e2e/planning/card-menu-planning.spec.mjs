// Owner request F0.23-48: the card menu opens on a right click in every Calendar layout and on
// Timeline too, and its Dates row opens the card's date editor beside the card.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Planning menu", key: "PM" });
  const timed = await store.createTask(project.id, { title: "Timed review", status: "todo", start: "2026-11-03", due: "2026-11-03", start_time: "09:00", due_time: "11:00" });
  const dated = await store.createTask(project.id, { title: "Dated task", status: "todo", start: "2026-11-02", due: "2026-11-04" });
  return { project, timed, dated };
});
test.use({ viewportSize: { width: 1400, height: 900 } });

const menu = (page) => page.getByRole("dialog", { name: "Card actions" });
const saved = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id);
async function rightClick(page, target) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await page.mouse.click(box.x + Math.min(20, box.width / 2), box.y + Math.min(12, box.height / 2), { button: "right" });
  await expect(menu(page)).toBeVisible();
}
async function layout(page, mode) {
  await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
}

async function eveningCard(page) {
  const card = await app.store.createTask(app.project.id, {
    title: "Evening review", status: "todo", priority: "medium", tags: ["planning"],
    start: "2026-11-07", due: "2026-11-07", start_time: "19:00", due_time: "20:00",
  });
  await page.clock.setFixedTime(new Date("2026-11-03T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await layout(page, "week");
  const hours = page.locator(".calendar-hours-scroll");
  await expect.poll(() => hours.evaluate(el => el.scrollTop)).toBe(7 * 64);
  const target = page.locator(`.calendar-timed-card[data-calendar-card="${card.id}"]`);
  return { card, hours, target };
}

test("Week keeps the same hours after status and priority edits at different zoom levels", { tag: "@gate" }, async ({ page }) => {
  const { card, hours, target } = await eveningCard(page);
  for (const [field, choice, value] of [["Status", "In progress", "in-progress"], ["Priority", "High", "high"]]) {
    if (field === "Priority") await page.getByRole("button", { name: "Zoom in hours" }).click();
    const top = await hours.evaluate(el => el.scrollTop = el.scrollHeight - el.clientHeight - 17);
    await expect(target).toBeInViewport();
    await rightClick(page, target);
    await menu(page).getByRole("button", { name: new RegExp(`^${field} `) }).click();
    await menu(page).getByRole("group", { name: field }).getByRole("button", { name: choice }).click();
    await expect.poll(async () => (await saved(card.id))[field.toLowerCase()]).toBe(value);
    await expect(page.locator("[data-calendar-zoom-value]")).toHaveText(field === "Priority" ? "150%" : "100%");
    expect(await hours.evaluate(el => el.scrollTop)).toBe(top);
    await expect(target).toBeInViewport();
  }
});

test("Week keeps the date editor beside an evening card when its end time changes", { tag: "@gate" }, async ({ page }) => {
  const { card, hours, target } = await eveningCard(page);
  const top = await hours.evaluate(el => el.scrollTop = el.scrollHeight - el.clientHeight);
  await rightClick(page, target);
  await menu(page).getByRole("button", { name: /^Dates/ }).click();
  const editor = page.locator("#task-dates-popover");
  const before = await editor.boundingBox();
  await editor.getByLabel("End time").fill("20:30");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await saved(card.id)).due_time).toBe("20:30");
  await expect(target.locator(".calendar-event-time")).toContainText("20:30");
  // The date editor follows its anchor on each frame, including after a redraw.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await hours.evaluate(el => el.scrollTop)).toBe(top);
  expect((await editor.boundingBox()).y).toBeCloseTo(before.y, 0);
});

test("Unschedule clears both dates and times in one action and keeps the Week in place", { tag: "@gate" }, async ({ page }) => {
  const { card, hours, target } = await eveningCard(page);
  const top = await hours.evaluate(el => el.scrollTop = el.scrollHeight - el.clientHeight);
  await rightClick(page, target);
  const unschedule = menu(page).getByRole("button", { name: "Unschedule", exact: true });
  await expect(unschedule).toBeVisible();
  await unschedule.click();
  await expect(menu(page)).toBeHidden();
  await expect(target).toHaveCount(0);
  await expect.poll(() => saved(card.id)).toMatchObject({
    title: card.title, status: card.status, priority: card.priority, tags: card.tags,
    start: null, due: null, start_time: null, due_time: null,
  });
  await expect.poll(() => hours.evaluate(el => el.scrollTop)).toBe(top);
  await page.locator("[data-calendar-unscheduled]").click();
  await expect(page.locator(`.calendar-unscheduled [data-calendar-card="${card.id}"]`)).toBeVisible();
});

onDevices(["phone"], () => {
  test.use({ viewportSize: null });
  test("Unscheduling a due-only card keeps the day columns, all-day list and midnight in view", async ({ page }) => {
    const project = await app.store.createProject({ title: "Busy week" });
    for (let i = 0; i < 12; i++) await app.store.createTask(project.id, { title: `Reminder ${i}`, due: "2026-11-07" });
    await page.clock.setFixedTime(new Date("2026-11-03T12:00:00"));
    await page.goto(`${app.base}/#project/${project.id}/calendar`);
    await layout(page, "week");
    if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options" }).click();
    const hours = page.locator(".calendar-hours-scroll"), saturday = page.locator('.calendar-hours-day[data-calendar-date="2026-11-07"]'), strip = page.locator(".calendar-all-day-scroll");
    await expect.poll(() => hours.evaluate(el => el.scrollTop)).toBe(7 * 64);
    await hours.evaluate(el => { el.scrollTop = 0; });
    await hours.evaluate(el => { el.scrollLeft += 4 * el.querySelector(".calendar-hours-day").offsetWidth; });
    await expect(page.locator(".planning-period h2")).toHaveText("6 Nov – 12 Nov 2026");
    await strip.evaluate(el => { el.scrollTop = 120; });
    const target = strip.locator(".calendar-card-title").nth(5);
    await expect(target).toBeInViewport();
    const id = await target.getAttribute("data-id");
    await target.press("Shift+F10");
    const left = (await saturday.boundingBox()).x;
    const action = menu(page).getByRole("button", { name: "Unschedule", exact: true });
    await expect(action).toHaveCSS("height", "44px");
    await action.tap();
    await expect.poll(async () => (await app.store.snapshot(project.id)).tasks.find(t => t.id === id).due).toBeNull();
    await expect(strip.locator(`[data-calendar-card="${id}"]`)).toHaveCount(0);
    await expect.poll(() => strip.evaluate(el => el.scrollTop)).toBe(120);
    await expect.poll(async () => Math.round((await saturday.boundingBox()).x)).toBe(Math.round(left));
    expect(await hours.evaluate(el => el.scrollTop)).toBe(0);
  });
});

test("every Calendar layout and Timeline open the card menu on a right click", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-03T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  for (const [mode, selector] of [["month", ".calendar-task"], ["week", ".calendar-timed-card"], ["board", ".week-board-card"], ["agenda", ".agenda-row"]]) {
    await layout(page, mode);
    await rightClick(page, page.locator(`${selector}[data-calendar-card="${app.timed.id}"]`).first());
    await expect(menu(page).getByRole("button", { name: /^Status\s/ }), mode).toBeVisible();
    await expect(menu(page).getByRole("button", { name: "Unschedule", exact: true }), mode).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
  }
  await layout(page, "board");
  await rightClick(page, page.locator(`.week-board-card[data-calendar-card="${app.dated.id}"]`).first());
  await menu(page).getByRole("button", { name: /^Priority\s/ }).click();
  await menu(page).getByRole("group", { name: "Priority" }).getByRole("button", { name: "High" }).click();
  await expect.poll(async () => (await saved(app.dated.id)).priority).toBe("high");
  await page.goto(`${app.base}/#project/${app.project.id}/timeline`);
  await rightClick(page, page.locator(`.timeline-row[data-timeline-row="${app.dated.id}"] .timeline-task-label`));
  await expect(menu(page).getByRole("button", { name: /^Status\s/ })).toBeVisible();
});

test("Dates opens the card's date editor", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-03T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await layout(page, "agenda");
  await rightClick(page, page.locator(`.agenda-row[data-calendar-card="${app.dated.id}"]`).first());
  await expect(menu(page).getByRole("button", { name: /^Dates/ })).toHaveText(/2 Nov/);
  await menu(page).getByRole("button", { name: /^Dates/ }).click();
  await expect(menu(page)).toBeHidden();
  const editor = page.locator("#task-dates-popover");
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute("aria-label", /Dated task/);
});
