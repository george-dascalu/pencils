// UX review, 29 December 2026: Calendar and Timeline had no Today button (Capacity has This week),
// Month on a phone opened with today below the screen, and Timeline opened at the first day of its
// range, with today marked by a small triangle in the header only.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";
import { goToDay } from "../helpers/agenda-range.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Today", key: "TD" });
  await store.createTask(project.id, { title: "Long work", start: "2026-10-01", due: "2026-12-20" });
  await store.createTask(project.id, { title: "This week", start: "2026-11-26", due: "2026-11-27" });
  return { project };
});
const NOW = "2026-11-26"; // a Thursday, in the fifth week row of November
const open = async (page, view) => {
  await page.clock.setFixedTime(new Date(`${NOW}T12:00:00`));
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
};
const heading = (page) => page.locator(".planning-period h2");
const press = async (locator) => (await reveal(locator)).click();
// Phones keep the layout choice in View options, which covers the period while open.
const layout = async (page, mode) => {
  await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
};
// Whether an element shows whole, above the bottom bar where there is one.
const inView = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect(), bar = document.querySelector(".topbar .tabs")?.getBoundingClientRect();
  const floor = bar && bar.top > innerHeight / 2 ? bar.top : innerHeight;
  const head = el.closest(".calendar-scroll")?.querySelector(".calendar-weekdays")?.getBoundingClientRect().bottom || 0;
  return r.top >= head - 1 && r.bottom <= floor + 1;
});

onDevices(["desktop", "ipad", "phone"], () => {
  test("Month opens with the week of today in view", async ({ page }) => {
    await open(page, "calendar");
    await layout(page, "month");
    await expect(heading(page)).toHaveText("November 2026");
    const today = page.locator(`.calendar-week:has(.calendar-day[data-calendar-date="${NOW}"])`);
    await expect.poll(() => inView(today)).toBe(true);
  });
});

onDevices(["phone"], () => {
  // Closing a card draws the view twice in one task. The second draw measured the first one's
  // grid before it was scrolled into place, so Month jumped to the first week it had loaded.
  test("Month keeps its place when a card opens and closes", async ({ page }) => {
    await open(page, "calendar");
    await layout(page, "month");
    const week = page.locator(`.calendar-week:has(.calendar-day[data-calendar-date="${NOW}"])`);
    await expect.poll(() => inView(week)).toBe(true);
    await week.locator(".calendar-task", { hasText: "This week" }).locator('[data-action="task-open"]').click();
    await expect(page.locator("dialog[open] [name=title]")).toHaveValue("This week");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(heading(page)).toHaveText("November 2026");
    await expect.poll(() => inView(week)).toBe(true);
  });
});

onDevices(["desktop", "phone"], () => {
  test("Today returns every Calendar layout to the period of today", async ({ page, device }) => {
    await open(page, "calendar");
    for (const mode of ["month", "week", "board", "agenda"]) {
      await layout(page, mode);
      await expect(page.locator(mode === "agenda" ? ".calendar-agenda" : `[data-layout="${mode}"], .week-board`).first()).toBeVisible();
      const start = await heading(page).innerText();
      if (device === "phone" && mode !== "agenda") await goToDay(page, "2027-01-20");
      else for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Next period", exact: true }).click();
      await expect(heading(page), mode).not.toHaveText(start);
      await press(page.getByRole("button", { name: "Today", exact: true }));
      await expect(heading(page), mode).toHaveText(start);
    }
    // Month puts the week of today back in view.
    await layout(page, "month");
    await expect.poll(() => inView(page.locator(`.calendar-week:has(.calendar-day[data-calendar-date="${NOW}"])`))).toBe(true);
  });
});

// Review, 29 December 2026: with Tomorrow, Next week or Next month chosen, Today showed that range again.
test("Today in Agenda shows the days with today when the chosen range starts after today", async ({ page }) => {
  await open(page, "calendar");
  await layout(page, "agenda");
  const menu = page.locator(".agenda-range-menu"), today = page.locator(`.agenda-day[data-calendar-date="${NOW}"]`);
  await expect(today).toBeVisible();
  await menu.locator("summary").click();
  await menu.locator("[data-range-quick]", { hasText: "Next week" }).click();
  await expect(page.locator('.agenda-day[data-calendar-date="2026-11-30"]')).toBeVisible();
  await expect(today).toHaveCount(0);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(today).toBeVisible();
});

// Where today is in the part of the chart that shows, as a share of its width (the card list is sticky).
const todayAt = (page) => page.evaluate(() => {
  const scroll = document.querySelector(".timeline-scroll").getBoundingClientRect(), line = document.querySelector(".timeline-today-line").getBoundingClientRect();
  const left = document.querySelector(".timeline-header > .timeline-task-label").getBoundingClientRect().right;
  return (line.left + line.width / 2 - left) / (scroll.right - left);
});

onDevices(["phone"], () => {
  test("Timeline opens with today a quarter of the way in, on a line down the rows, and Today returns to it", async ({ page }) => {
    await open(page, "timeline");
    const line = page.locator(".timeline-today-line");
    await expect(line).toBeVisible();
    expect(await line.evaluate((el) => getComputedStyle(el).width)).toBe("2px");
    expect((await line.boundingBox()).height, "the line runs down the rows").toBeGreaterThan(80);
    await expect.poll(() => todayAt(page)).toBeCloseTo(0.25, 1);
    await page.locator(".timeline-scroll").evaluate((el) => { el.scrollLeft = 0; });
    await expect.poll(() => todayAt(page)).toBeGreaterThan(1);
    await press(page.locator("[data-timeline-today]"));
    await expect.poll(() => todayAt(page)).toBeCloseTo(0.25, 1);
    // A change of the days shown moves every date: the chart opens at today again, not at the old distance.
    await page.locator(".timeline-scroll").evaluate((el) => { el.scrollLeft = 0; });
    await expect.poll(() => todayAt(page)).toBeGreaterThan(1);
    const weekends = await page.locator("[data-timeline]").first().getAttribute("data-weekends");
    await press(page.locator("[data-weekends-toggle]"));
    await expect(page.locator("[data-timeline]").first()).not.toHaveAttribute("data-weekends", weekends);
    await expect.poll(() => todayAt(page)).toBeCloseTo(0.25, 1);
  });
});

onDevices(["phone"], () => {
  // Review, 29 December 2026: the chart went back to the place kept for This month, not to today.
  test("Today on a range without today goes to today, not to the place kept for This month", async ({ page }) => {
    await open(page, "timeline");
    const chart = page.locator("[data-timeline]").first(), range = page.locator("#timeline-range-popover");
    await press(page.locator("[data-timeline-range]"));
    await range.locator("[data-range-quick]", { hasText: "This month" }).click();
    await expect(chart).toHaveAttribute("data-range-choice", "this-month");
    await expect.poll(() => todayAt(page)).toBeCloseTo(0.25, 1);
    await page.locator(".timeline-scroll").evaluate((el) => { el.scrollLeft = 0; });
    await expect.poll(() => todayAt(page)).toBeGreaterThan(1);
    await press(page.locator("[data-timeline-range]"));
    await range.locator('input[name="from"]').fill("2026-10-01");
    await range.locator('input[name="to"]').fill("2026-10-20");
    await range.getByRole("button", { name: "Show dates", exact: true }).click();
    await expect(chart).toHaveAttribute("data-range-end", "2026-10-20");
    await press(page.locator("[data-timeline-today]"));
    await expect(chart).toHaveAttribute("data-range-choice", "this-month");
    await expect.poll(() => todayAt(page)).toBeCloseTo(0.25, 1);
  });
});

test("Today on a Timeline range without today shows This month", async ({ page }) => {
  await open(page, "timeline");
  await page.locator("[data-timeline-range]").click();
  await page.locator('#timeline-range-popover input[name="from"]').fill("2026-10-01");
  await page.locator('#timeline-range-popover input[name="to"]').fill("2026-10-20");
  await page.getByRole("button", { name: "Show dates", exact: true }).click();
  await expect(page.locator("[data-timeline]").first()).toHaveAttribute("data-range-end", "2026-10-20");
  await expect(page.locator(".timeline-today-line")).toBeHidden();
  await page.locator("[data-timeline-today]").click();
  await expect(page.locator("[data-timeline]").first()).toHaveAttribute("data-range-choice", "this-month");
  await expect(page.locator("[data-timeline-range]")).toContainText("This month");
  await expect(page.locator(".timeline-today-line")).toBeVisible();
  await expect(page.locator("[data-timeline-today]"), "the keyboard stays on Today after the chart draws again").toBeFocused();
});
