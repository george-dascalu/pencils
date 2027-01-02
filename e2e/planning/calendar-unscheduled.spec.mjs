// Owner request, 2 January 2027 (F0.25-19): the cards with no date are in a list that floats over the days. "I can move the week
// horizontally", so it stays open, and "let me resize it". The full row takes a card to a day, and the most important card is first.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

test.use({ allowErrors: [/status of 403/] }); // the refused card below
const seed = async (store, title) => {
  const project = await store.createProject({ title });
  const cards = {};
  for (const [name, priority] of [["Order paper bags", "medium"], ["Repair the cold store", "urgent"], ["Choose the spring menu", "high"], ["Draw the herb map", "none"]]) cards[name] = await store.createTask(project.id, { title: name, priority });
  for (let i = 1; i <= 14; i++) await store.createTask(project.id, { title: `Later ${i}`, priority: "low" });
  return { project, cards };
};
// A test that changes cards makes a project of its own.
const app = useApp(async (store) => ({ place: await seed(store, "Garden café") }));
const toggle = (page) => page.locator("[data-calendar-unscheduled]"), list = (page) => page.locator(".calendar-unscheduled");
const row = (page, card) => list(page).locator(`[data-calendar-card="${card.id}"]`), names = (page) => list(page).locator(".agenda-task > span:last-child").allTextContents();
const grip = (page) => page.getByRole("button", { name: "Resize Unscheduled", exact: true });
const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }; });
const saved = async (seeded, card) => (await app.store.snapshot(seeded.project.id)).tasks.find((t) => t.id === card.id);
async function open(page, seeded, mode = "week") {
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.goto(`${app.base}/#project/${seeded.project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  await expect(page.locator(mode === "week" ? ".calendar-hours-scroll" : mode === "month" ? ".calendar-week" : ".calendar-agenda").first()).toBeVisible();
}
async function show(page) { await (await reveal(toggle(page))).click(); await expect(list(page)).toBeVisible(); }
async function drag(page, from, dx, dy) {
  const b = await from.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 6 }); await page.mouse.up();
}
// A place on the title of the list, clear of its buttons.
const head = (page) => list(page).locator("h2");
const hour = (page, at, day = 0) => page.locator(".calendar-hours-day:not([inert])").nth(day).locator(`[data-hour="${at}"]`);

onDevices(["desktop", "ipad"], () => test("the list floats over the week and stays while the days move and cards go to them @gate", async ({ page }) => {
  const seeded = await seed(app.store, "Herb workshop"), { cards } = seeded;
  await open(page, seeded);
  await show(page);
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  expect((await names(page)).slice(0, 3).map((name) => name.replace(/^\S+-\d+ /, "")), "the most important cards are first").toEqual(["Repair the cold store", "Choose the spring menu", "Order paper bags"]);
  const first = page.locator(".calendar-hours-day:not([inert])").first(), before = await box(list(page));
  const day = await first.getAttribute("data-calendar-date");
  await page.getByRole("button", { name: "Next period", exact: true }).click();
  await expect.poll(() => first.getAttribute("data-calendar-date")).not.toBe(day);
  expect(await box(list(page)), "the days move under it").toEqual(before);
  await page.getByRole("button", { name: "Previous period", exact: true }).click();
  await expect.poll(() => first.getAttribute("data-calendar-date")).toBe(day);
  for (const [name, at] of [["Repair the cold store", 9], ["Choose the spring menu", 11]]) {
    const from = await row(page, cards[name]).locator(".agenda-task").boundingBox();
    await page.mouse.move(from.x + 60, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y + from.height / 2, { steps: 3 });
    await expect(list(page), "still over the list").not.toHaveAttribute("data-drag", "");
    const to = await hour(page, at).boundingBox();
    await page.mouse.move(to.x + to.width / 2, to.y + 1, { steps: 8 });
    await expect(list(page), "the days under it can be seen and take the card").toHaveCSS("opacity", "0.15");
    await expect(list(page)).toHaveCSS("pointer-events", "none");
    await expect(page.locator(".calendar-placement")).toBeVisible();
    const copy = page.locator(".calendar-drag-preview .calendar-plan-row");
    await expect(copy, "the copy under the pointer has its new time").toContainText(at === 9 ? "09:00 – 10:00" : "11:00 – 12:00");
    expect(await copy.evaluate((el) => { const [name, mark, time] = [...el.children].map((part) => part.getBoundingClientRect()); return [mark.left - name.right <= 12, time.top >= name.bottom - 1, Math.abs(time.left - name.left) <= 2]; })).toEqual([true, true, true]);
    await page.mouse.up();
    await expect(page.locator(`.calendar-timed-card[data-id="${cards[name].id}"]`)).toBeVisible();
    await expect(list(page), "it stays for the next card").toHaveCSS("opacity", "1");
    await expect(row(page, cards[name])).toHaveCount(0);
    expect(await box(list(page))).toEqual(before);
  }
  await expect.poll(async () => { const t = await saved(seeded, cards["Choose the spring menu"]); return [t.start, t.start_time, t.due_time]; }).toEqual([day, "11:00", "12:00"]);
  await expect(toggle(page)).toHaveAttribute("aria-label", "Cards with no date: 16");
  await expect(head(page)).toContainText("16");
}));

onDevices(["desktop"], () => test("a card that goes back to the list keeps no date, and a day under the list takes a card", async ({ page }) => {
  const seeded = await seed(app.store, "Herb beds"), card = seeded.cards["Draw the herb map"];
  await open(page, seeded);
  await show(page);
  await row(page, card).scrollIntoViewIfNeeded();
  await drag(page, row(page, card).locator(".agenda-task"), 30, -30);
  await expect(page.locator(".calendar-drag-preview")).toHaveCount(0);
  await expect(row(page, card)).toBeVisible();
  expect((await saved(seeded, card)).due).toBeNull();
  // Out of the list, and back to a place that the list covers.
  const from = await row(page, card).locator(".agenda-task").boundingBox(), panel = await box(list(page)), target = { x: panel.left + 40, y: panel.top + 200 };
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(panel.right + 60, target.y, { steps: 6 });
  await expect(list(page)).toHaveAttribute("data-drag", "");
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await expect(page.locator(".calendar-placement")).toBeVisible();
  await page.mouse.up();
  await expect(row(page, card)).toHaveCount(0);
  await expect.poll(async () => (await saved(seeded, card)).start_time).toBeTruthy();
}));

onDevices(["ipad", "ipad-portrait"], () => test("a finger changes the size of the list and its place, and they stay @gate", async ({ page }) => {
  await open(page, app.place);
  await show(page);
  const first = await box(list(page)), size = await box(grip(page)), view = page.viewportSize(), area = await box(page.locator("#view-content")), bar = await box(page.locator(".topbar .tabs"));
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
  expect([size.right, size.bottom].map((edge, i) => Math.abs(edge - [first.right, first.bottom][i]) <= 2), "the handle is at the corner").toEqual([true, true]);
  await expect(grip(page)).toHaveCSS("touch-action", "none");
  await drag(page, grip(page), 90, -120);
  expect(await box(list(page))).toEqual({ ...first, right: first.right + 90, bottom: first.bottom - 120, width: first.width + 90, height: first.height - 120 });
  await drag(page, head(page), -60, 70);
  const moved = await box(list(page));
  expect([moved.left, moved.top, moved.width, moved.height]).toEqual([first.left - 60, first.top + 70, first.width + 90, first.height - 120]);
  // Past each edge it stops on the page, above the bottom bar.
  await drag(page, head(page), view.width, view.height);
  const end = await box(list(page));
  expect(end.right).toBe(area.right - 8);
  expect(end.bottom).toBeLessThanOrEqual(bar.top);
  await drag(page, grip(page), -view.width, -view.height);
  const least = await box(list(page));
  expect([least.width, least.height], "its buttons and two cards have room").toEqual([240, 176]);
  await drag(page, head(page), -view.width, -view.height);
  expect(await box(list(page))).toMatchObject({ left: area.left + 8, top: area.top + 8 });
  await drag(page, grip(page), 130, 200);
  const kept = await box(list(page));
  expect([kept.width, kept.height]).toEqual([370, 376]);
  await page.reload();
  await expect(list(page), "a new page starts with the days").toHaveCount(0);
  await show(page);
  expect(await box(list(page))).toEqual(kept);
  // The other way up, it still fits.
  await drag(page, head(page), view.width, 0);
  await page.setViewportSize({ width: view.height, height: view.width });
  await expect.poll(async () => (await box(list(page))).right).toBeLessThanOrEqual(view.height - 8);
  expect((await box(list(page))).bottom).toBeLessThanOrEqual((await box(page.locator(".topbar .tabs"))).top);
}));

onDevices(["ipad", "phone"], () => test("a finger pulls a row out of the list, scrolls it, and holds a card to take it up", async ({ page }) => {
  const seeded = await seed(app.store, "Market stall"), { cards } = seeded, cdp = await page.context().newCDPSession(page);
  const send = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const swipe = async (from, to, steps = 12) => { for (let i = 1; i <= steps; i++) await send("touchMove", [from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]); };
  const at = async (card) => { const b = await row(page, card).locator(".agenda-task").boundingBox(); return [b.x + b.width * 0.5, b.y + b.height / 2]; };
  await open(page, seeded);
  await show(page);
  await expect(list(page).locator(".calendar-move"), "no dots: the full row is the handle").toHaveCount(0);
  const scroller = list(page).locator(".calendar-unscheduled-list");
  // Up: the list scrolls, and nothing is taken.
  let from = await at(cards["Order paper bags"]);
  await send("touchStart", from); await swipe(from, [from[0] + 4, from[1] - 80]); await send("touchEnd");
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(20);
  await expect(page.locator(".calendar-drag-preview")).toHaveCount(0);
  await scroller.evaluate((el) => { el.scrollTop = 0; });
  // To the side: the card comes along at once.
  const slot = async (time) => { const b = await hour(page, time).boundingBox(); return [b.x + b.width / 2, b.y + 2]; };
  from = await at(cards["Repair the cold store"]);
  await send("touchStart", from); await swipe(from, [from[0] - 40, from[1] - 4], 6);
  await expect(page.locator(".calendar-drag-preview")).toBeVisible();
  let to = await slot(8);
  await swipe([from[0] - 40, from[1] - 4], to); await expect(page.locator(".calendar-placement")).toBeVisible(); await send("touchEnd");
  await expect.poll(async () => (await saved(seeded, cards["Repair the cold store"])).start_time).toBe("08:00");
  await expect(list(page)).toBeVisible();
  // Held first, it goes in any direction.
  from = await at(cards["Choose the spring menu"]);
  await send("touchStart", from);
  await expect(row(page, cards["Choose the spring menu"])).toHaveClass(/calendar-armed/);
  to = await slot(9);
  await swipe(from, to); await expect(page.locator(".calendar-placement")).toBeVisible(); await send("touchEnd");
  await expect.poll(async () => (await saved(seeded, cards["Choose the spring menu"])).start_time).toBe("09:00");
}));

test("Month moves the list away from the days that it covers, and the arrow keys do all of it", async ({ page }) => {
  await open(page, app.place, "month");
  await show(page);
  const first = await box(list(page)), view = page.viewportSize();
  await drag(page, head(page), view.width, 0);
  expect((await box(list(page))).right).toBe((await box(page.locator("#view-content"))).right - 8);
  await drag(page, head(page), -view.width, 0);
  await grip(page).focus();
  for (const key of ["ArrowRight", "ArrowDown", "Alt+ArrowRight", "Alt+ArrowDown", "Alt+ArrowDown"]) await page.keyboard.press(key);
  expect(await box(list(page))).toMatchObject({ width: first.width + 16, height: first.height + 16, left: (await box(page.locator("#view-content"))).left + 24, top: first.top + 32 });
  await expect(grip(page)).toBeFocused();
  // The list is open in two tabs (F0.25-34). One gives it a new size, and a move in the other does not take that size away.
  await page.evaluate(() => localStorage.setItem("pencils:calendar-unscheduled-box", JSON.stringify({ x: 24, y: 40, w: 300, h: 320 })));
  await page.keyboard.press("Alt+ArrowRight");
  expect(await box(list(page))).toMatchObject({ width: 300, height: 320 });
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
});

test("the list has its own search and sort", async ({ page }) => {
  await open(page, app.place);
  await show(page);
  await list(page).getByRole("button", { name: "Search", exact: true }).click();
  const field = list(page).getByRole("searchbox");
  await expect(field).toBeFocused();
  const look = await list(page).getByRole("button", { name: "Search", exact: true }).evaluate((el) => { const probe = document.createElement("i"); probe.style.background = "var(--selected)"; el.append(probe); const same = getComputedStyle(probe).backgroundColor === getComputedStyle(el).backgroundColor; probe.remove(); return same; });
  expect(look, "the pressed button has the selected look").toBe(true);
  await field.fill("HERB");
  await expect(list(page).locator("[data-calendar-card]")).toHaveCount(1);
  await field.fill("no such card");
  await expect(list(page)).toContainText("No card has this text.");
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(list(page).locator("[data-calendar-card]")).toHaveCount(18);
  const sort = list(page).getByRole("button", { name: /^Sort: / });
  await expect(sort).toHaveAccessibleName("Sort: Priority");
  await expect(list(page).locator("header .control-label")).toBeHidden();
  await sort.click();
  await page.getByRole("option", { name: "Name", exact: true }).click();
  await expect(sort).toHaveAccessibleName("Sort: Name");
  await expect(sort).toBeFocused();
  expect((await names(page))[0]).toContain("Choose the spring menu");
  await page.reload();
  await show(page);
  await expect(sort, "this browser keeps it").toHaveAccessibleName("Sort: Name");
});

onDevices(["desktop", "phone"], () => test("the last line adds cards with no date, one after the other", async ({ page }) => {
  const seeded = await seed(app.store, "Bakery");
  await open(page, seeded);
  await show(page);
  const field = list(page).getByRole("textbox", { name: "Add a card with no date", exact: true }), count = async () => (await app.store.snapshot(seeded.project.id)).tasks.length, before = await count();
  const made = ["Buy jars", "Wash jars"];
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await expect(field, "the last line has no box").toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  }
  await field.click();
  for (const name of made) {
    await field.fill(name);
    await field.press("Enter");
    await expect(list(page).getByText(name)).toBeInViewport();
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
  }
  expect(await count()).toBe(before + 2);
  const planned = (await app.store.snapshot(seeded.project.id)).tasks.filter((t) => made.includes(t.title)).map((t) => t.start || t.due || "no date");
  expect(planned).toEqual(["no date", "no date"]);
  // A refused card keeps its name.
  await page.route(`**/api/projects/${seeded.project.id}/tasks`, (route) => route.request().method() === "POST" ? route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "No new cards now" }) }) : route.continue());
  await field.fill("Label jars");
  await field.press("Enter");
  await expect(page.getByText("No new cards now")).toBeVisible();
  await expect(field).toHaveValue("Label jars");
  await field.fill("");
}));

test("the last line says when the filters hide the new card, and a changed name after a lost answer is a new card", async ({ page }) => {
  const seeded = await seed(app.store, "Jam kitchen"), titles = async () => (await app.store.snapshot(seeded.project.id)).tasks.map((t) => t.title);
  await open(page, seeded);
  await show(page);
  const field = list(page).getByRole("textbox", { name: "Add a card with no date", exact: true });
  // The server makes the card, and its answer does not come back.
  let lost = false;
  await page.route(`**/api/projects/${seeded.project.id}/tasks`, async (route) => {
    if (route.request().method() !== "POST" || lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "The answer is lost" }) });
  });
  await field.fill("Label jars");
  await field.press("Enter");
  await expect(page.getByText("The answer is lost")).toBeVisible();
  await field.press("Enter");
  await expect(field, "the same name is the same card").toHaveValue("");
  expect((await titles()).filter((title) => title === "Label jars")).toHaveLength(1);
  lost = false;
  await field.fill("Boil jars");
  await Promise.all([page.waitForResponse((answer) => answer.request().method() === "POST" && answer.status() === 403), field.press("Enter")]);
  await expect(field).toHaveValue("Boil jars");
  await field.fill("Order lids");
  await field.press("Enter");
  await expect(list(page).getByText("Order lids")).toBeVisible();
  expect(await titles()).toContain("Order lids");
  // The search of the view hides the next one.
  await page.getByRole("searchbox", { name: "Search cards", exact: true }).fill("Order paper");
  await expect(list(page).locator("[data-calendar-card]")).toHaveCount(1);
  await field.fill("Cut labels");
  await field.press("Enter");
  await expect(page.getByText("“Cut labels” is added. The search or the filters hide it.")).toBeVisible();
  await expect(field).toHaveValue("");
  expect(await titles()).toContain("Cut labels");
});

test("Escape closes the list after a drop, and the keyboard stays in the list after a date", async ({ page }) => {
  const seeded = await seed(app.store, "Seed shop"), { cards } = seeded;
  await open(page, seeded);
  await show(page);
  const dates = row(page, cards["Repair the cold store"]).locator("[data-calendar-dates]");
  await dates.focus();
  await page.keyboard.press("Enter");
  await page.locator(".task-dates-popover").getByLabel("Start date", { exact: true }).fill("2026-11-04");
  await expect.poll(async () => (await saved(seeded, cards["Repair the cold store"])).start).toBe("2026-11-04");
  await expect(row(page, cards["Repair the cold store"])).toHaveCount(0);
  await expect(page.locator(".task-dates-popover")).toHaveCount(0);
  await expect(list(page).locator("[data-calendar-dates]").first(), "the next card has the focus").toBeFocused();
  const from = await row(page, cards["Order paper bags"]).locator(".agenda-task").boundingBox(), to = await hour(page, 10).boundingBox();
  await page.mouse.move(from.x + 60, from.y + 10); await page.mouse.down(); await page.mouse.move(to.x + 30, to.y + 1, { steps: 8 }); await page.mouse.up();
  await expect(row(page, cards["Order paper bags"])).toHaveCount(0);
  // The card in the days has the focus now.
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
});

test("with motion, the list comes in, goes faint for a drag and goes out", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const seeded = await seed(app.store, "Tea room"), card = seeded.cards["Choose the spring menu"];
  await open(page, seeded);
  await show(page);
  await expect(list(page)).not.toHaveAttribute("data-opening", "");
  await expect(list(page)).toHaveCSS("opacity", "1");
  const from = await row(page, card).locator(".agenda-task").boundingBox(), to = await hour(page, 10).boundingBox();
  await page.mouse.move(from.x + 60, from.y + 10); await page.mouse.down(); await page.mouse.move(to.x + 30, to.y + 1, { steps: 8 });
  await expect(list(page)).toHaveCSS("opacity", "0.15");
  await page.mouse.up();
  await expect(list(page)).toHaveCSS("opacity", "1");
  await expect(row(page, card)).toHaveCount(0);
  await toggle(page).click();
  await expect(list(page)).toHaveCount(0);
  await toggle(page).click();
  await expect(list(page)).toHaveCSS("opacity", "1");
});

onDevices(["phone"], () => test("on a phone the hours stay in view above the list, and nothing lies over it", async ({ page }) => {
  await open(page, app.place);
  await show(page);
  const panel = await box(list(page)), area = await box(page.locator("#view-content")), bar = await box(page.locator(".topbar .tabs"));
  expect([panel.left, panel.right]).toEqual([area.left + 8, area.right - 8]);
  expect(panel.top, "half of the page is free").toBeGreaterThan(area.top + area.height * 0.35);
  expect(panel.bottom).toBeLessThanOrEqual(bar.top);
  const free = await list(page).evaluate((el) => { const r = el.getBoundingClientRect(); return [[4, 30], [r.width - 30, 30], [30, r.height - 20], [r.width - 12, r.height - 12]].every(([x, y]) => el.contains(document.elementFromPoint(r.left + x, r.top + y))); });
  expect(free, "the New button and the bar leave it free").toBe(true);
  await list(page).getByRole("button", { name: "Close Unscheduled", exact: true }).click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".phone-new-task")).toBeVisible();
}));

test("a card opens over the list, and its dates can be set there", async ({ page }) => {
  const { cards } = app.place, card = cards["Order paper bags"];
  await open(page, app.place, "agenda");
  await show(page);
  await row(page, card).locator(".agenda-task").click();
  await expect(page.locator("dialog.task-dialog")).toBeVisible();
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.task-dialog")).toHaveCount(0);
  const dates = row(page, card).locator("[data-calendar-dates]");
  await expect(dates).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await dates.click();
  await expect(page.locator(".task-dates-popover")).toBeVisible();
});
