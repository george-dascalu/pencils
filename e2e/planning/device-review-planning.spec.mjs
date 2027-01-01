// Owner request, 31 December 2026 (review on a real iPhone and iPads): Calendar has a small Today
// button on phones and a "no date" button that does not look like Sort; a phone Timeline gives an
// undated card its full list column; the line of today ends at the last row.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HF" });
  const day = new Date().toLocaleDateString("en-CA");
  const dated = await store.createTask(project.id, { title: "Dated card", start: day, due: day, priority: "high" });
  const undated = await store.createTask(project.id, { title: "Write the flow plan for the gate" });
  const empty = await store.createProject({ title: "Undated", key: "UD" });
  await store.createTask(empty.id, { title: "Only undated" });
  const long = await store.createProject({ title: "Long", key: "LG" });
  for (let i = 0; i < 30; i++) await store.createTask(long.id, { title: `Card ${i}`, start: day, due: day });
  return { project, dated, undated, empty, long };
});
const open = (page, view, project = app.project) => page.goto(`${app.base}/#project/${project.id}/${view}`);
const rect = (locator) => locator.evaluate((el) => el.getBoundingClientRect().toJSON());
const today = (page) => page.locator('[data-feature="calendar-today"]');

onDevices(["phone", "small"], () => test("a phone Calendar has a square Today icon, and the period row fits @gate", async ({ page }) => {
  for (const width of [320, 375, 393]) {
    await page.setViewportSize({ width, height: 700 });
    await open(page, "calendar");
    await expect(today(page)).toHaveAccessibleName("Today");
    await expect(today(page)).toHaveAttribute("title", "Today");
    await expect(today(page).locator(".today-word")).toBeHidden();
    await expect(today(page).locator("svg")).toBeVisible();
    await expect(today(page).locator("svg text")).toHaveText(String(new Date().getDate()));
    const box = await rect(today(page));
    expect([box.width, box.height], `${width}: a square target`).toEqual([44, 44]);
    for (const part of await page.locator(".planning-period > *").all()) {
      const r = await rect(part);
      expect(r.left, `${width}`).toBeGreaterThanOrEqual(0);
      expect(r.right, `${width}`).toBeLessThanOrEqual(width);
    }
  }
}));

onDevices(["desktop", "ipad"], () => test("a wide Calendar keeps the word Today", async ({ page }) => {
  await open(page, "calendar");
  await expect(today(page).locator(".today-word")).toBeVisible();
  await expect(today(page).locator(".today-word")).toHaveText("Today");
  await expect(today(page).locator("svg")).toBeHidden();
}));

onDevices(["phone"], () => test("the period row of a Calendar in an Obsidian tab starts on the screen", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 700 });
  await open(page, "calendar");
  await today(page).waitFor();
  expect((await rect(today(page))).left).toBeGreaterThanOrEqual(0);
  // How far the search starts from the left edge of its toolbar.
  await reveal(page.locator("#search"));
  const start = () => page.locator("#view-toolbar .toolbar-left").evaluate((el) => Math.round(el.getBoundingClientRect().left - el.parentElement.getBoundingClientRect().left));
  expect(await start(), "under the menu button").toBeLessThan(0);
  await page.evaluate(() => document.documentElement.setAttribute("data-tab", ""));
  expect(await start(), "at the page's edge in a tab").toBe(0);
  expect((await rect(today(page))).left).toBeGreaterThanOrEqual(0);
}));

onDevices(["desktop", "phone"], () => test("the button for cards with no date says so and has no clock", async ({ page }) => {
  await open(page, "calendar");
  const button = await reveal(page.locator("[data-calendar-unscheduled]"));
  await expect(button).toHaveAccessibleName("Cards with no date: 1");
  await expect(button).toHaveText("1");
  // The calendar with a minus: Lucide calendar-minus.
  await expect(button.locator("path")).toHaveAttribute("d", /^M16 19h6/);
}));

onDevices(["phone"], () => test("a phone Timeline gives an undated card its column, and a tap or the menu sets its dates @gate", async ({ page }) => {
  await open(page, "timeline");
  const row = page.locator(`.timeline-unplanned[data-card="${app.undated.id}"]`);
  await expect(row.locator(".timeline-title")).toBeVisible();
  await expect(row.locator(".timeline-schedule-hint")).toBeHidden();
  await expect(row.locator(".timeline-schedule")).toBeHidden();
  const [label, title] = [await rect(row.locator(".timeline-task-label")), await rect(row.locator(".timeline-title"))];
  expect(title.width, "the title has the column").toBeGreaterThan(label.width * 0.7);
  // The hint is also away when the list has only the numbers.
  await page.evaluate(() => localStorage.setItem("pencils:timeline-list", '"number"'));
  await page.reload();
  await expect(row.locator(".timeline-key-number")).toBeVisible();
  await expect(row.locator(".timeline-schedule-hint")).toBeHidden();
  await page.evaluate(() => localStorage.removeItem("pencils:timeline-list"));
  await page.reload();
  // The card menu has Dates.
  await row.locator(".timeline-title").dispatchEvent("contextmenu");
  await page.locator('[data-card-action="dates"]').click();
  await expect(page.locator("#task-dates-form")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-dates-form")).toBeHidden();
  // Two taps in the row set the start and the end.
  // The chart is scrolled to today: tap in the part of the row that shows, after the card list.
  const track = await rect(row.locator(".timeline-track")), list = await rect(row.locator(".timeline-task-label"));
  for (const x of [40, 120]) await page.touchscreen.tap(list.right + x, track.top + track.height / 2);
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === app.undated.id).start).toBeTruthy();
  // Leave the card undated for the next test.
  const now = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === app.undated.id);
  await app.store.updateTask(app.project.id, now.id, { revision: now.revision, start: "", due: "" });
}));

// The bottom of the line and of the last row, in the chart.
const ends = (page) => page.evaluate(() => {
  const line = document.querySelector(".timeline-today-line").getBoundingClientRect(), rows = [...document.querySelectorAll(".timeline-row")];
  return { line: line.bottom, row: rows.at(-1).getBoundingClientRect().bottom, height: line.height };
});
onDevices(["desktop", "phone"], () => test("the line of today ends at the last row @gate", async ({ page }) => {
  for (const [project, group] of [[app.project, "none"], [app.project, "status"], [app.empty, "none"], [app.long, "none"]]) {
    await open(page, "timeline", project);
    await page.locator(".timeline-row").first().waitFor();
    if (group !== "none") await page.locator("[data-timeline-group]").first().selectOption(group, { force: true });
    const note = `${project.key} ${group}`;
    await expect(page.locator(".timeline-today-line"), note).toBeVisible();
    await expect.poll(async () => { const e = await ends(page); return e.height > 30 && Math.abs(e.line - e.row) <= 1; }, note).toBe(true);
  }
}));
