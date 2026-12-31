// Owner request F0.23-48: on touch screens a long press opens the card menu as the finger lifts, as
// in the document list, while a long press then a move still drags the card. Phones show a field's
// choices in place of the menu, with a row back to it.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Touch menu", key: "TM" });
  const first = await store.createTask(project.id, { title: "First card", status: "todo" });
  const second = await store.createTask(project.id, { title: "Second card", status: "todo" });
  // A longer list, so a card sits low on the screen.
  const tall = await store.createProject({ title: "Tall list", key: "TL" });
  const cards = [];
  for (let i = 1; i <= 9; i++) cards.push(await store.createTask(tall.id, { title: `Card ${i}`, status: "todo" }));
  return { project, first, second, tall, middle: cards[4] };
});
const menu = (page) => page.getByRole("dialog", { name: "Card actions" });
const saved = async (t) => (await app.store.snapshot(app.project.id)).tasks.find((x) => x.id === t.id);
const centre = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
async function longPress(page, touch, target) {
  const at = centre(await target.boundingBox());
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  // Nothing in the page marks the hold until the finger lifts: wait past the long press.
  await page.waitForTimeout(650);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

onDevices(["ipad"], () => test("a long press on a Kanban card opens its menu as the finger lifts, and moves nothing", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/kanban`);
  const card = page.locator(`[data-drag-task="${app.first.id}"]`);
  await card.waitFor();
  const touch = await page.context().newCDPSession(page);
  await longPress(page, touch, card.locator(".card-top"));
  await expect(menu(page)).toBeVisible();
  await expect(page.locator(".kanban-drag-image")).toHaveCount(0);
  await expect(page.locator("#task-form"), "letting go doesn't open the card").toHaveCount(0);
  // Rows keep the 44px touch target.
  expect((await menu(page).getByRole("button", { name: /^Status\s/ }).boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect((await saved(app.first)).status).toBe("todo");
}));

onDevices(["phone"], () => test("on phones a field's choices replace the menu, with a row back to it", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const row = page.locator(`.task-row[data-task-order-row="${app.second.id}"]`);
  await row.waitFor();
  const touch = await page.context().newCDPSession(page);
  await longPress(page, touch, row.locator(".phone-task-title"));
  await expect(menu(page)).toBeVisible();
  const m = await menu(page).boundingBox(), viewport = page.viewportSize();
  expect(m.x >= 0 && m.x + m.width <= viewport.width, "within the screen").toBe(true);
  await menu(page).getByRole("button", { name: /^Status\s/ }).tap();
  const back = menu(page).getByRole("button", { name: "Back to card actions" });
  await expect(back).toBeVisible();
  await expect(menu(page).getByRole("button", { name: /^Priority\s/ }), "the choices replace the menu").toHaveCount(0);
  await back.tap();
  await expect(menu(page).getByRole("button", { name: /^Priority\s/ })).toBeVisible();
  // Only a tap on the filter field opens the keyboard.
  await menu(page).getByRole("button", { name: /^Assignee\s/ }).tap();
  await expect(menu(page).getByRole("searchbox", { name: "Filter people" })).toBeVisible();
  await expect(menu(page).getByRole("searchbox", { name: "Filter people" })).not.toBeFocused();
  await expect(menu(page).getByRole("button", { name: "Unassigned" })).toBeFocused();
  await back.tap();
  await menu(page).getByRole("button", { name: /^Status\s/ }).tap();
  await menu(page).getByRole("group", { name: "Status" }).getByRole("button", { name: "In progress" }).tap();
  await expect(menu(page)).toBeHidden();
  await expect.poll(async () => (await saved(app.second)).status).toBe("in-progress");
}));

// The card list of Timeline has no room for a date button on phones, so this menu is the way to the dates.
onDevices(["phone"], () => test("a long press on a card in Timeline opens its menu, which has its dates", async ({ page }) => {
  const dated = await app.store.createTask(app.project.id, { title: "Dated card", due: new Date().toISOString().slice(0, 10) });
  await page.goto(`${app.base}/#project/${app.project.id}/timeline`);
  const name = page.locator(`[data-timeline-row="${dated.id}"] .timeline-task-open`);
  await name.waitFor();
  await longPress(page, await page.context().newCDPSession(page), name);
  await menu(page).getByRole("button", { name: /^Dates/ }).tap();
  await expect(page.locator("#task-dates-popover")).toBeVisible();
}));

// UX review, 29 December 2026: the menu opened below the finger with only the room left there, so
// Duplicate, Archive and Delete were below its edge with no sign of more rows. A menu at the
// pointer now slides up to show whole, and still ends above the bottom bar.
onDevices(["phone", "ipad"], () => test("the card menu shows all its rows above the bottom bar", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touch needs Chromium DevTools");
  await page.goto(`${app.base}/#project/${app.tall.id}/list`);
  const row = page.locator(`[data-task-order-row="${app.middle.id}"]`).first();
  await row.waitFor();
  // Mid-screen, where neither the room above the finger nor the room below holds the whole menu.
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const touch = await page.context().newCDPSession(page);
  await longPress(page, touch, row.locator('.phone-task-title:visible, [aria-label^="Open TL-"]:visible').first());
  await expect(menu(page)).toBeVisible();
  const remove = menu(page).getByRole("button", { name: "Delete", exact: true });
  await expect(remove).toBeVisible();
  const [panel, last, bar] = await Promise.all([menu(page).boundingBox(), remove.boundingBox(), page.locator(".topbar .tabs").boundingBox()]);
  expect(await menu(page).evaluate((el) => el.scrollHeight - el.clientHeight), "no row waits below the edge").toBeLessThanOrEqual(0);
  expect(last.y + last.height, "Delete is inside the menu").toBeLessThanOrEqual(panel.y + panel.height);
  expect(panel.y + panel.height, "and the menu ends above the bottom bar").toBeLessThanOrEqual(bar.y);
  expect(panel.y).toBeGreaterThanOrEqual(8);
  // The menu may open under the finger: the lift that ended the long press runs none of its rows.
  expect((await app.store.snapshot(app.tall.id)).tasks.find((t) => t.id === app.middle.id).archived).toBeFalsy();
}));
