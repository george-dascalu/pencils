// All day is a switch in the dates panel of a card (F0.25-15): it takes the times away, keeps the dates, and gives
// the old times back.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { newCard } from "../helpers/new-card.mjs";
import { openDates } from "../helpers/card-fields.mjs";

const app = useApp();
async function seed(page) {
  const project = await app.store.createProject({ title: "All day switch" });
  const card = await app.store.createTask(project.id, { title: "Scheduled card", start: "2026-11-02", due: "2026-11-04", start_time: "13:15", due_time: "14:30" });
  await page.goto(`${app.base}/#project/${project.id}/list`);
  return { card, saved: async () => { const t = (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id); return [t.start, t.start_time, t.due, t.due_time]; } };
}
const TIMED = ["2026-11-02", "13:15", "2026-11-04", "14:30"], DAYS = ["2026-11-02", null, "2026-11-04", null];
onDevices(["desktop", "ipad", "phone"], (device) => {
  test("All day in the card: the keyboard and a press on its name switch it, and the times come back @gate", async ({ page }) => {
    const { card, saved } = await seed(page);
    await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
    const panel = await openDates(page), allDay = panel.getByRole("switch", { name: "All day", exact: true });
    const times = [panel.getByLabel("Start time", { exact: true }), panel.getByLabel("End time", { exact: true })], length = panel.locator("[data-date-length]");
    await expect(allDay).not.toBeChecked();
    await expect(length).toHaveText("2 days 1 hour 15 min");
    const name = panel.getByText("All day", { exact: true });
    await (device === "desktop" ? name.click() : name.tap());
    await expect(allDay).toBeChecked();
    for (const time of times) await expect(time).toBeHidden();
    await expect(length).toHaveText("3 days");
    await expect.poll(saved).toEqual(DAYS);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => window.PencilsAppearance.write({ theme }), theme);
      const green = await panel.evaluate((el) => { const probe = el.appendChild(document.createElement("i")); probe.style.color = "var(--green)"; const { color } = getComputedStyle(probe); probe.remove(); return color; });
      await expect(allDay, "the switch of the settings").toHaveCSS("background-color", green);
    }
    await allDay.focus();
    await page.keyboard.press("Space");
    await expect(allDay).not.toBeChecked();
    await expect(times[0]).toHaveValue("13:15");
    await expect(times[0], "no keyboard opens on touch").not.toBeFocused();
    await expect.poll(saved).toEqual(TIMED);
    await page.locator('#task-form [data-action="dialog-close"]').click();
    await newCard(page);
    await expect((await openDates(page)).getByRole("switch", { name: "All day", exact: true }), "a new card has no times").toBeChecked();
  });

  test("All day in the dates of a row; Clear dates takes all away @gate", async ({ page }) => {
    const { card, saved } = await seed(page);
    await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).click();
    const panel = page.locator("#task-dates-popover"), allDay = panel.getByRole("switch", { name: "All day", exact: true });
    await allDay.click();
    await expect.poll(saved).toEqual(DAYS);
    await allDay.click();
    await expect.poll(saved).toEqual(TIMED);
    await panel.getByRole("button", { name: "Clear dates", exact: true }).click();
    await expect(allDay).toBeChecked();
    for (const text of await panel.locator("[data-date-text]").all()) await expect(text).toHaveText("Add date");
    await expect(panel.locator("[data-date-length]")).toBeHidden();
    await expect.poll(async () => (await saved()).map((value) => value ?? null)).toEqual([null, null, null, null]);
    // All day off without a date starts today, with the last times.
    await allDay.click();
    await expect(panel.locator("[data-date-length]")).toHaveText("1 hour 15 min");
    await expect.poll(async () => (await saved())[1]).not.toBe(null);
  });
});
