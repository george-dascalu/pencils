// Owner request, 1 January 2027: "While hovering with the mouse I want to see a faint line where the
// card would be made - every 15 minutes." The line takes the place of the shade of the whole hour, and a
// click makes the card at the line.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Quarter lines" });
  const card = await store.createTask(project.id, { title: "Pond survey", start: "2026-11-04", due: "2026-11-04", start_time: "10:00", due_time: "11:00" });
  return { project, card };
});
const DAY = '.calendar-hours-day[data-calendar-date="2026-11-03"]';
const line = (page) => page.locator(".calendar-quarter-line");
async function open(page) {
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await expect.poll(() => page.locator(".calendar-hours-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
}
const hour = (page, at, day = DAY) => page.locator(`${day} [data-hour="${at}"]`).boundingBox();

test("the mouse shows a faint line with its time at the quarter under it, and a click makes the card there", { tag: "@gate" }, async ({ page }) => {
  await open(page);
  const nine = await hour(page, 9);
  await page.mouse.move(nine.x + 80, nine.y + nine.height * 40 / 60);
  await expect(line(page)).toHaveText("09:30");
  const box = await line(page).boundingBox();
  expect(box.y).toBeCloseTo(nine.y + nine.height / 2, 0);
  expect(box.width, "the line goes across the day").toBeGreaterThan(nine.width - 8);
  await expect(line(page)).toHaveCSS("pointer-events", "none");
  await expect(line(page)).toHaveAttribute("aria-hidden", "true");
  expect(await line(page).evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth))).toBe(1);
  await expect(page.locator(`${DAY} [data-hour="9"]`), "no shade of the whole hour").toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await page.mouse.move(nine.x + 80, nine.y + nine.height * 46 / 60);
  await expect(line(page)).toHaveText("09:45");
  await expect(line(page)).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.up();
  const draft = page.locator(".calendar-week-draft");
  await expect(draft).toContainText("09:45 – 10:45");
  expect((await draft.boundingBox()).y).toBeCloseTo(nine.y + nine.height * 0.75, 0);
  await expect(line(page)).toHaveCount(0);
});

test("the line stays away from cards, and from a drag, a resize and a chosen range", async ({ page }) => {
  await open(page);
  const nine = await hour(page, 9), card = page.locator(`.calendar-timed-card[data-id="${app.card.id}"]`), c = await card.boundingBox();
  const empty = async () => { await page.mouse.move(nine.x + 80, nine.y + 20, { steps: 2 }); };
  await empty();
  await expect(line(page)).toHaveCount(1);
  await page.mouse.move(c.x + 60, c.y + 30);
  await expect(line(page), "over a card").toHaveCount(0);
  await page.mouse.down();
  await empty();
  await expect(page.locator(".calendar-placement")).toBeVisible();
  await expect(line(page), "while a card moves").toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await empty();
  await expect(line(page)).toHaveCount(1);
  await card.hover();
  const grip = await card.locator('[data-calendar-time-end="due"]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 4);
  await expect(line(page), "on a grip, which reaches past the card").toHaveCount(0);
  await page.mouse.down();
  await page.mouse.move(c.x + 60, c.y + 200, { steps: 4 });
  await expect(page.locator(".calendar-drag-preview")).toBeVisible();
  await expect(line(page), "while a card gets another length").toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await empty();
  await expect(line(page)).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(nine.x + 80, nine.y + 60, { steps: 3 });
  await expect(page.locator(".calendar-time-selection")).toBeVisible();
  await expect(line(page), "while a range is chosen").toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await empty();
  await expect(line(page)).toHaveCount(1);
  await page.mouse.move(nine.x + 80, 20);
  await expect(line(page), "outside the hours").toHaveCount(0);
});

test("the line keeps to the mouse while the hours scroll under it", async ({ page }) => {
  await open(page);
  const nine = await hour(page, 9);
  await page.mouse.move(nine.x + 80, nine.y + 4);
  await expect(line(page)).toHaveText("09:00");
  await page.locator(".calendar-hours-scroll").evaluate((el) => { el.scrollTop += 64; });
  await expect(line(page)).toHaveText("10:00");
});

test("zoomed out, the line, a click and a drag still go by 15 minutes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 760 });
  await open(page);
  const out = page.getByRole("button", { name: "Zoom out hours", exact: true });
  for (let i = 0; i < 12 && await out.isEnabled(); i++) await out.click();
  await expect(out).toBeDisabled();
  const nine = await hour(page, 9);
  expect(nine.height, "an hour too small for a quarter of 8 px").toBeLessThan(32);
  await page.mouse.move(nine.x + 80, nine.y + nine.height * 0.8);
  await expect(line(page)).toHaveText("09:45");
  await page.mouse.down();
  await page.mouse.move(nine.x + 80, nine.y + nine.height * 1.4, { steps: 3 });
  await expect(page.locator(".calendar-time-selection")).toHaveText("09:45 – 10:30");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.mouse.click(nine.x + 80, nine.y + nine.height * 0.8);
  await expect(page.locator(".calendar-week-draft")).toContainText("09:45 – 10:45");
});

onDevices(["ipad"], () => test("a finger shows no line", async ({ page }) => {
  await open(page);
  const slot = page.locator(`${DAY} [data-hour="9"]`);
  await page.evaluate(() => {
    window.lines = 0;
    new MutationObserver((all) => { for (const one of all) for (const el of one.addedNodes) if (el.matches?.(".calendar-quarter-line")) window.lines++; }).observe(document.body, { childList: true, subtree: true });
  });
  await slot.tap({ position: { x: 20, y: 40 } });
  await expect(page.locator(".calendar-week-draft")).toContainText("09:30 – 10:30");
  expect(await page.evaluate(() => window.lines)).toBe(0);
}));
