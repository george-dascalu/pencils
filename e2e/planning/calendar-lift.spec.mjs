// Owner request, 1 January 2027: "I want to move a card by pressing down on it first." In Week a press
// lifts the card, and then the card follows the pointer from the place where it was pressed. A swipe that
// starts on a card without that press scrolls.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp();
async function open(page, device) {
  const project = await app.store.createProject({ title: `Lift ${device}` });
  const add = (title, more) => app.store.createTask(project.id, { title, ...more });
  const cards = {
    long: await add("Pond survey", { start: "2026-11-02", due: "2026-11-02", start_time: "09:00", due_time: "11:00" }),
    short: await add("Short call", { start: "2026-11-03", due: "2026-11-03", start_time: "09:00", due_time: "09:15" }),
    bar: await add("Open week", { start: "2026-11-02", due: "2026-11-03" }),
  };
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("week");
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await expect.poll(() => page.locator(".calendar-hours-scroll").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const at = (card) => page.locator(`:is(.calendar-timed-card, .calendar-task)[data-id="${card.id}"]`);
  const saved = async (card) => (await app.store.snapshot(project.id)).tasks.find((t) => t.id === card.id);
  return { cards, at, saved };
}
// Whether the card, or its title box, has the shadow of a lifted thing.
const lifted = (card) => card.evaluate((el) => {
  const probe = document.body.appendChild(Object.assign(document.createElement("i"), { style: "box-shadow: var(--shadow-popover)" })), want = getComputedStyle(probe).boxShadow;
  probe.remove();
  return [el, el.querySelector(".calendar-card-title")].some((one) => getComputedStyle(one).boxShadow === want);
});
const centre = async (card) => { const b = await card.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test("a press lifts a timed card, a short card and an all-day bar, and a short click still opens the card", { tag: "@gate" }, async ({ page, device }) => {
  const { cards, at } = await open(page, device);
  for (const card of Object.values(cards)) {
    const p = await centre(at(card));
    await page.mouse.move(p.x, p.y);
    expect(await lifted(at(card)), card.title).toBe(false);
    await page.mouse.down();
    await expect(at(card), card.title).toHaveClass(/calendar-armed/);
    await expect(at(card), card.title).toHaveCSS("cursor", "grabbing");
    await expect.poll(() => lifted(at(card)), card.title).toBe(true);
    await page.mouse.up();
    await expect(at(card)).not.toHaveClass(/calendar-armed/);
    await expect(page.locator("#task-form [name=title]")).toHaveValue(card.title);
    await page.keyboard.press("Escape");
    await expect(page.locator("#task-form")).toHaveCount(0);
  }
});

test("the lifted card follows the pointer from the place of the press, and its old place fades", { tag: "@gate" }, async ({ page, device }) => {
  await page.setViewportSize({ width: 1600, height: 900 }); // a day as wide as the copy of the card, or wider
  const { cards, at, saved } = await open(page, device);
  const b = await at(cards.long).boundingBox(), grab = { x: 40, y: 90 };
  await page.mouse.move(b.x + grab.x, b.y + grab.y);
  await page.mouse.down();
  await page.mouse.move(b.x + grab.x + 240, b.y + grab.y + 32, { steps: 6 });
  const copy = page.locator(".calendar-drag-preview .calendar-timed-card");
  await expect.poll(async () => { const c = await copy.boundingBox(); return [Math.round(c.x - b.x), Math.round(c.y - b.y)]; }).toEqual([240, 32]);
  await expect(at(cards.long)).toHaveCSS("opacity", "0.4");
  await page.mouse.up();
  await expect.poll(async () => { const t = await saved(cards.long); return [t.start, t.start_time, t.due_time]; }).toEqual(["2026-11-03", "09:30", "11:30"]);
});

test("a press on a grip changes the length and does not lift the card", async ({ page, device }) => {
  const { cards, at } = await open(page, device);
  await at(cards.long).hover();
  const grip = await centre(at(cards.long).locator('[data-calendar-time-end="due"]'));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await expect(at(cards.long)).not.toHaveClass(/calendar-armed/);
  await page.mouse.move(grip.x, grip.y + 32, { steps: 4 });
  await expect(page.locator(".calendar-drag-preview")).toContainText("09:00 – 11:30");
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

onDevices(["ipad", "phone"], () => test("a held finger lifts a card with the same look, and then the card moves", async ({ page, device, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
  const { cards, at, saved } = await open(page, device);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const p = await centre(at(cards.long));
  await touch("touchStart", p);
  await expect(at(cards.long)).toHaveClass(/calendar-armed/);
  await expect.poll(() => lifted(at(cards.long))).toBe(true);
  for (let i = 1; i <= 8; i++) await touch("touchMove", { x: p.x, y: p.y + 4 * i });
  await expect(page.locator(".calendar-drag-preview .calendar-event-time")).toHaveText("09:30 – 11:30");
  await touch("touchEnd");
  await expect.poll(async () => (await saved(cards.long)).start_time).toBe("09:30");
}));
