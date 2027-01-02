// A card with one time (F0.25-20): it starts and ends at that minute, such as a flight or a call. The dates panel
// offers it, each view writes the time once, and Week gives the card a place that a person can read and press.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";
import { openDates } from "../helpers/card-fields.mjs";

const app = useApp();
const AT = { start: "2026-11-03", due: "2026-11-03", start_time: "15:45", due_time: "15:45" };
async function week(page, dates, mode = "week") {
  const project = await app.store.createProject({ title: "One time" }), card = await app.store.createTask(project.id, { title: "Call the vet", ...dates });
  await page.clock.setFixedTime(new Date("2026-11-03T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  const saved = async () => { const { start, start_time, due, due_time } = (await app.store.snapshot(project.id)).tasks[0]; return [start, start_time, due, due_time]; };
  return { card, saved, tile: page.locator(`[data-calendar-date="2026-11-03"] [data-calendar-card="${card.id}"]`).first() };
}

onDevices(["desktop", "ipad", "phone"], () => test("the end can be the start: the card, Week and the Planner write the time once @gate", async ({ page, device }) => {
  const { card, saved, tile } = await week(page, { ...AT, due_time: "16:45" });
  const press = (locator) => (device === "desktop" ? locator.click() : locator.tap());
  await tile.scrollIntoViewIfNeeded();
  await press(tile.locator(".calendar-card-title"));
  const panel = await openDates(page);
  await press(panel.getByLabel("End time", { exact: true }));
  const first = page.locator("#shared-time-list [data-time]").first();
  await expect(first).toHaveText(/15:45\s*One time/);
  await press(first);
  await expect(panel.locator("[data-date-length]")).toHaveText("One time");
  await expect.poll(saved).toEqual(["2026-11-03", "15:45", "2026-11-03", "15:45"]);
  await press(panel.getByRole("button", { name: "Done", exact: true }));
  await expect(page.locator("#task-form [data-task-dates-open]")).toHaveText(/15:45$/);
  await expect(page.locator("#task-form [data-task-dates-open]")).not.toContainText("–");
  await page.locator('#task-form .task-editor-header-row > [data-action="dialog-close"]').click();
  await expect(tile.locator(".calendar-event-time")).toHaveText("15:45");
  // Its height says nothing about a length, so it shows its time. A day on a phone has space for the name only.
  await expect(tile.locator(".calendar-event-time")).toBeVisible({ visible: device !== "phone" });
  const day = await page.locator('.calendar-hours-day[data-calendar-date="2026-11-03"]').boundingBox(), box = await tile.boundingBox();
  expect(box.height, "as high as half an hour").toBeCloseTo(day.height / 48, 0);
  expect(box.y - day.y, "at its time").toBeCloseTo(day.height * 945 / 1440, 0);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("board");
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  const planned = page.locator(`.week-board-card[data-calendar-card="${card.id}"]`).first();
  await expect(planned).toContainText("15:45");
  await expect(planned).not.toContainText("15:45 – 15:45");
}));

test("in Week a card with one time moves as it is, and its lower edge gives it a length @gate", async ({ page }) => {
  const { saved, tile } = await week(page, AT);
  await tile.scrollIntoViewIfNeeded();
  const box = await tile.boundingBox(), hour = (await page.locator('.calendar-hours-day[data-calendar-date="2026-11-03"] [data-hour="15"]').boundingBox()).height;
  await page.mouse.move(box.x + 40, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 6 - hour, { steps: 8 });
  await expect(page.locator(".calendar-drag-preview .calendar-event-time")).toHaveText("14:45");
  await page.mouse.up();
  await expect.poll(saved).toEqual(["2026-11-03", "14:45", "2026-11-03", "14:45"]);
  await expect(tile.locator(".calendar-event-time")).toHaveText("14:45");
  await expect(tile.locator(".calendar-event-time")).toBeVisible();
  const title = tile.locator(".calendar-card-title"), texts = await title.evaluate((el) => [...el.children].filter((child) => child.getClientRects().length).map((child) => child.getBoundingClientRect().toJSON()));
  expect(texts.length, "the name, and the time beside it").toBe(2);
  expect(Math.round(texts[0].right)).toBeLessThanOrEqual(Math.round(texts[1].left));
  for (const [width, visible] of [[96, true], [92, false]]) { // cards side by side are narrow
    await tile.evaluate((el, width) => el.style.setProperty("width", `${width}px`, "important"), width);
    expect((await tile.boundingBox()).width).toBeCloseTo(width, 0);
    await expect(tile.locator(".calendar-event-time")).toBeVisible({ visible });
  }
  await tile.evaluate((el) => el.style.removeProperty("width"));
  await title.focus();
  const edge = tile.locator('[data-calendar-time-end="due"]');
  await edge.focus();
  await page.keyboard.press("ArrowUp"); // the end cannot go before the start, and it does not go the other way
  await expect(edge).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect.poll(saved).toEqual(["2026-11-03", "14:45", "2026-11-03", "15:00"]);
  await expect(tile.locator(".calendar-event-time")).toHaveText("14:45 – 15:00");
});
