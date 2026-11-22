// Owner request F0.23-48: the card menu opens on a right click in every Calendar layout and on
// Timeline too, and its Dates row opens the card's date editor beside the card.
import { test, expect, useApp } from "../fixtures.mjs";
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

test("every Calendar layout and Timeline open the card menu on a right click", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-03T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  for (const [mode, selector] of [["month", ".calendar-task"], ["week", ".calendar-timed-card"], ["board", ".week-board-card"], ["agenda", ".agenda-row"]]) {
    await layout(page, mode);
    await rightClick(page, page.locator(`${selector}[data-calendar-card="${app.timed.id}"]`).first());
    await expect(menu(page).getByRole("button", { name: /^Status\s/ }), mode).toBeVisible();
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
