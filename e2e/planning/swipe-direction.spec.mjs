// Owner request, 2 January 2027: "on IOS i can move vertical and horizontal at the same time. I only want one, maybe
// capture the first movement and stick to that." A swipe in Week, the Planner and the Timeline has one direction: the first one.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp();
const LAYOUTS = {
  week: { scroll: ".calendar-hours-scroll", day: ".calendar-hours-day:not([inert])" },
  board: { scroll: ".week-board-scroll", day: ".week-board-day-head:not([inert])" },
  timeline: { scroll: ".timeline-scroll", day: ".timeline-track" },
};

async function open(page, mode) {
  const project = await app.store.createProject({ title: "One way" });
  // The Planner has a row for each person, and the Timeline one for each card.
  if (mode !== "week") for (let i = 0; i < 24; i++) await app.store.createTask(project.id, { title: `Bed ${i}`, start: "2026-09-04", due: "2026-12-20", assignee: `Gardener ${i}` });
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${app.base}/#project/${project.id}/${mode === "timeline" ? mode : "calendar"}`);
  if (mode !== "timeline") await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
  const { scroll, day } = LAYOUTS[mode], grid = page.locator(scroll);
  await expect(grid.locator(day).first()).toBeVisible();
  if (mode === "week") await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  // Away from its edges, so the Timeline can go both ways.
  if (mode === "timeline") await expect.poll(() => grid.evaluate((el) => { el.scrollLeft = 600; return el.scrollLeft; })).toBe(600);
  const box = await grid.boundingBox(), width = (await grid.locator(day).first().boundingBox()).width;
  let cdp; // Chromium only
  const touch = async (type, at) => (cdp ??= await page.context().newCDPSession(page)).send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: box.x + box.width * .6 + at[0], y: box.y + box.height * .4 + at[1] }] : [] });
  return {
    grid, width, touch, project, box,
    place: () => grid.evaluate((el) => [Math.round(el.scrollLeft), Math.round(el.scrollTop)]),
    // Between the corners of its way the finger goes in small steps. It rests at the end, so there is no fling.
    async finger(...corners) {
      await touch("touchStart", [0, 0]);
      let from = [0, 0];
      for (const to of corners) { for (let i = 1; i <= 8; i++) await touch("touchMove", from.map((n, axis) => n + (to[axis] - n) * i / 8)); from = to; }
      await page.waitForTimeout(150);
      await touch("touchMove", from);
    },
  };
}

onDevices(["phone", "ipad"], () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Raw touches need Chromium DevTools");
  for (const mode of ["week", "board"]) {
    test(`${mode}: a swipe keeps its first direction, also when the finger turns`, async ({ page }) => {
      const { place, finger, touch, width } = await open(page, mode), [left, top] = await place();
      await finger([-24, -10], [-width - 24, -110]);
      const aside = await place();
      expect(aside[1], "a sideways swipe moves no hours and no rows").toBe(top);
      expect(Math.abs(aside[0] - left - width), "the days go with the finger").toBeLessThan(26);
      await touch("touchEnd");
      await expect.poll(async () => Math.abs((await place())[0] - left - width) < 1.5, "and rest on the next day").toBe(true);

      const [day] = await place();
      await finger([-10, -24], [-width, -110]);
      const down = await place();
      expect(down[0], "a swipe up or down moves no days").toBe(day);
      expect(down[1]).toBeGreaterThan(top + 40);
      await touch("touchEnd");
      await expect.poll(async () => (await place())[0]).toBe(day);
    });

    test(`${mode}: a swipe at an angle moves the days or the rows, not both`, async ({ page }) => {
      const { place, finger, touch, width } = await open(page, mode), [left, top] = await place();
      await finger([-width, -width * .8]);
      expect((await place())[1]).toBe(top);
      expect((await place())[0]).toBeGreaterThan(left);
      await touch("touchEnd");
    });

    test(`${mode}: a fast swipe goes on past the finger, slows down and rests on a day`, async ({ page }) => {
      const { grid, place, touch, width } = await open(page, mode), [left, top] = await place();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await touch("touchStart", [0, 0]);
      for (let i = 1; i <= 8; i++) { await touch("touchMove", [-i * 15, 0]); await page.waitForTimeout(8); }
      await grid.evaluate((el) => {
        el.places = [];
        requestAnimationFrame(function step() { el.places.push(el.scrollLeft); if (el.places.length < 200) requestAnimationFrame(step); });
      });
      await touch("touchEnd");
      await expect.poll(async () => { const way = (await place())[0] - left; return [way > 120, Math.abs(way / width - Math.round(way / width)) < .02]; }).toEqual([true, true]);
      expect((await place())[1]).toBe(top);
      const places = await grid.evaluate((el) => el.places);
      expect(places.every((at, i) => !i || at >= places[i - 1] - 1), "it never turns back").toBe(true);
    });
  }

  test("timeline: a swipe keeps its first direction, and a fast one goes on past the finger", async ({ page }) => {
    const { place, finger, touch } = await open(page, "timeline"), [left, top] = await place();
    await finger([-24, -10], [-124, -110]);
    const aside = await place();
    expect(aside[1], "a sideways swipe moves no rows").toBe(top);
    expect(Math.abs(aside[0] - left - 100), "the days go with the finger").toBeLessThan(26);
    await touch("touchEnd");
    await finger([-10, -24], [-110, -124]);
    const down = await place();
    expect(down[0], "a swipe up or down moves no days").toBe(aside[0]);
    expect(down[1]).toBeGreaterThan(top + 40);
    await touch("touchEnd");
    await touch("touchStart", [0, 0]);
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [-i * 15, 0]); await page.waitForTimeout(8); }
    await touch("touchEnd");
    await expect.poll(async () => (await place())[0]).toBeGreaterThan(aside[0] + 160);
  });

  test("timeline: a bar that a finger holds moves, and the days stay", async ({ page }) => {
    const { grid, place, touch } = await open(page, "timeline"), before = await place();
    await touch("touchStart", [0, 0]);
    await expect(grid.locator(".timeline-armed")).toBeVisible();
    for (let i = 1; i <= 8; i++) await touch("touchMove", [-i * 8, -i]);
    expect(await place()).toEqual(before);
    await touch("touchCancel");
  });

  test("week: a finger that holds an hour selects a range, and the days stay", async ({ page }) => {
    const { place, touch } = await open(page, "week"), before = await place();
    await touch("touchStart", [0, 0]);
    await expect(page.locator(".calendar-time-selection")).toBeVisible();
    for (let i = 1; i <= 8; i++) await touch("touchMove", [-i * 12, -i * 4]);
    expect(await place()).toEqual(before);
    await touch("touchCancel");
  });
});

onDevices(["phone"], () => test("a swipe from the left edge opens the sidebar, and the days stay", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Raw touches need Chromium DevTools");
  const { grid, place, touch } = await open(page, "week"), before = await place(), edge = 8 - (await grid.boundingBox()).x - (await grid.boundingBox()).width * .6;
  await touch("touchStart", [edge, 0]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [edge + i * 15, 0]);
  await touch("touchEnd");
  await expect(page.locator(".sidebar")).toBeInViewport();
  expect(await place()).toEqual(before);
}));

// iOS can start its own scroll up and down during a sideways swipe, and only a touch that the page takes stops that.
// Made by script, so Safari's engine runs it too.
onDevices(["phone"], () => { for (const mode of ["week", "board", "timeline"]) test(`${mode}: the page takes the touches of a sideways swipe, and leaves the others to the browser`, async ({ page }) => {
  const { grid } = await open(page, mode);
  await expect(grid).toHaveCSS("touch-action", "pan-y");
  const taken = (...ways) => grid.evaluate((el, ways) => {
    const box = el.getBoundingClientRect(), x = box.x + box.width * .6, y = box.y + box.height * .4, target = document.elementFromPoint(x, y);
    const pointer = (type, [dx, dy]) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 7, pointerType: "touch", clientX: x + dx, clientY: y + dy }));
    pointer("pointerdown", [0, 0]);
    const all = ways.map((way) => { pointer("pointermove", way); return !target.dispatchEvent(Object.assign(new Event("touchmove", { bubbles: true, cancelable: true }), { touches: [{ clientX: x + way[0], clientY: y + way[1] }] })); });
    pointer("pointercancel", ways.at(-1));
    return all;
  }, ways);
  expect(await taken([-4, 0], [-20, -12], [-60, -90])).toEqual([false, true, true]);
  expect(await taken([0, -4], [-12, -20], [-90, -60])).toEqual([false, false, false]);
}); });

onDevices(["ipad"], () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Raw touches and a pen need Chromium DevTools");
  test("week: an Apple Pencil that swipes from a card or an empty hour moves the days only", async ({ page }) => {
    const { place, project, box, width } = await open(page, "week"), card = await app.store.createTask(project.id, { title: "Pond survey", start: "2026-11-05", due: "2026-11-05", start_time: "10:00", due_time: "11:00" });
    const tile = page.locator(`.calendar-timed-card[data-id="${card.id}"]`), cdp = await page.context().newCDPSession(page);
    await expect(tile).toBeVisible();
    const pen = (type, x, y) => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "pen" });
    const swipe = async (x, y) => {
      const [left] = await place();
      await pen("mousePressed", x, y);
      for (let i = 1; i <= 8; i++) await pen("mouseMoved", x - (width + 10) * i / 8, y);
      await page.waitForTimeout(150);
      await pen("mouseReleased", x - width - 10, y);
      await expect.poll(async () => Math.abs((await place())[0] - left - width) < 1.5).toBe(true);
    };
    const at = await tile.boundingBox();
    await swipe(at.x + at.width / 2, at.y + at.height / 2);
    await swipe(box.x + box.width * .6, box.y + box.height * .7);
    await expect(page.locator(".calendar-week-draft, .calendar-time-selection, .calendar-drag-preview")).toHaveCount(0);
    expect((await app.store.snapshot(project.id)).tasks[0]).toMatchObject({ start: "2026-11-05", start_time: "10:00" });
  });

  test("a tap directly after a swipe works, and so does a swipe after the calendar was drawn again", async ({ page }) => {
    const { grid, place, finger, touch, project, width } = await open(page, "week"), [left] = await place();
    await finger([-width - 10, 0]);
    await touch("touchEnd");
    await page.locator('[data-feature="calendar-today"]').tap();
    await expect.poll(async () => Math.abs((await place())[0] - left) < 1.5, "Today brings the first day back").toBe(true);
    // Another device saves a card while the finger is down.
    await finger([-30, 0]);
    await grid.evaluate((el) => { el.dataset.before = ""; });
    await app.store.createTask(project.id, { title: "Pond survey", due: "2026-11-05" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator(".calendar-hours-scroll:not([data-before])")).toHaveCount(1);
    await touch("touchEnd");
    const [from] = await place();
    await finger([-width - 10, 0]);
    await touch("touchEnd");
    await expect.poll(async () => (await place())[0] - from).toBeGreaterThan(width - 2);
  });
});
