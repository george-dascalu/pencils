// The motion rules (F0.24-30): three times and three curves for the whole app. A thing comes from what
// opened it, and leaves one step faster than it came; the next days come in from the side of their
// arrow; a press shows a circle at the finger. With reduced motion, as the fixtures ask for, nothing
// moves. test/motion.test.js keeps every stylesheet on the shared times.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSidebar, reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Motion", key: "MO" });
  const cards = [];
  for (let i = 1; i <= 6; i++) cards.push(await store.createTask(project.id, { title: `Card ${i}`, status: "todo" }));
  return { project, cards };
});
const open = (page, view, reducedMotion = "no-preference") => page.emulateMedia({ reducedMotion }).then(() => page.goto(`${app.base}/#project/${app.project.id}/${view}`));
// The time and curve of an element's motion, as the browser reads them.
const motion = (el) => el.evaluate((node) => {
  const css = getComputedStyle(node);
  return `${css.transitionDuration.split(",")[0]} ${css.transitionTimingFunction.match(/cubic-bezier\([^)]*\)|\w+/)[0]}`;
});
const ENTER = "cubic-bezier(0, 0, 0.2, 1)", LEAVE = "cubic-bezier(0.4, 0, 1, 1)";

onDevices(["desktop", "phone"], () => {
  test("a card grows from the row that opened it, and goes back faster", { tag: "@gate" }, async ({ page }) => {
    await open(page, "list");
    const row = page.locator(`[data-action="task-open"][data-id="${app.cards[3].id}"]:visible`).first();
    await row.waitFor();
    const at = await row.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(at.x, at.y);
    const card = page.locator("#dialogs > dialog");
    await expect(card).toHaveCSS("opacity", "1");
    expect(await motion(card)).toBe(`0.24s ${ENTER}`);
    // Where the card grows from, in the page's own coordinates.
    const from = await card.evaluate((el) => { const [x, y] = getComputedStyle(el).transformOrigin.split(" ").map(parseFloat); return { x: x + el.offsetLeft, y: y + el.offsetTop }; });
    expect(Math.abs(from.x - at.x), "across").toBeLessThanOrEqual(2);
    expect(Math.abs(from.y - at.y), "down").toBeLessThanOrEqual(2);
    const leaving = await page.getByRole("button", { name: "Close card", exact: true }).evaluate((el) => {
      el.click();
      const css = getComputedStyle(document.querySelector("#dialogs > dialog"));
      return `${css.transitionDuration.split(",")[0]} ${css.transitionTimingFunction.match(/cubic-bezier\([^)]*\)/)[0]}`;
    });
    expect(leaving).toBe(`0.16s ${LEAVE}`);
    await expect(card).toHaveCount(0);
  });

  test("the sidebar comes in at the time of a panel and leaves faster", async ({ page }) => {
    await open(page, "list");
    await openSidebar(page);
    const side = page.locator(".sidebar");
    expect(await motion(side)).toBe(`0.24s ${ENTER}`);
    await page.keyboard.press("Escape");
    await expect(side).not.toHaveClass(/open/);
    expect(await motion(side)).toBe(`0.16s ${LEAVE}`);
    await expect(side).toBeHidden();
  });

  test("the next days come in from the right, and the days before from the left", async ({ page, device }) => {
    await open(page, "calendar");
    // A phone has no arrows in Month, Week and the Planner (F0.24-85).
    if (device === "phone") await (await reveal(page.locator("#calendar-mode"))).selectOption("agenda");
    const next = page.locator('[data-feature="month-next"]:visible');
    await next.waitFor();
    // Each step as the page starts it: which days moved, from where, and for how long.
    await page.evaluate(() => {
      const animate = Element.prototype.animate;
      window.steps = [];
      Element.prototype.animate = function (frames, timing) { if (timing?.id === "step") window.steps.push([this.isConnected, frames[0].translate, timing.duration]); return animate.call(this, frames, timing); };
    });
    const steps = () => page.evaluate(() => window.steps.splice(0));
    const heading = page.locator(".planning-period h2, .planning-period .range-trigger").first();
    const step = async (feature) => {
      const before = await heading.textContent();
      await page.locator(`[data-feature="${feature}"]:visible`).click();
      await expect(heading).not.toHaveText(before);
    };
    await step("month-next");
    expect(await steps()).toEqual([[true, "24px", 160]]);
    await step("month-prev");
    expect(await steps()).toEqual([[true, "-24px", 160]]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await step("month-next");
    expect(await steps(), "reduced motion").toEqual([]);
    // Capacity steps through its weeks the same way.
    await open(page, "capacity");
    await step("capacity-next");
    expect(await steps()).toEqual([[true, "24px", 160]]);
  });

  test("a press shows a circle that grows from the finger", { tag: "@gate" }, async ({ page }) => {
    await open(page, "list");
    const button = page.locator('.topbar .tabs [data-view="board"]');
    await button.waitFor();
    // At 10 and 12px inside the control, in the control's own pixels (a board draws its cards smaller).
    const press = (scale = 1) => button.evaluate((el, scale) => {
      el.parentElement.style.scale = scale;
      const r = el.getBoundingClientRect(), x = r.left + 10 * scale, y = r.top + 12 * scale;
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y, button: 0, isPrimary: true }));
      const circle = el.getAnimations().find((a) => a.id === "press");
      if (!circle) return null;
      circle.pause();
      const at = (time) => { circle.currentTime = time; return getComputedStyle(el).backgroundImage; };
      const start = at(1), later = at(120);
      el.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
      return { start, later, duration: circle.effect.getTiming().duration };
    }, scale);
    const circle = await press();
    const place = (image) => image.match(/at ([\d.]+)px ([\d.]+)px/).slice(1).map((n) => Math.round(n));
    expect(place(circle.start)).toEqual([10, 12]);
    // The circle's edge, the last length of the gradient.
    const edge = (image) => parseFloat(image.match(/([\d.]+)px\)?$/)[1]);
    expect(edge(circle.later)).toBeGreaterThan(edge(circle.start) + 5);
    expect(circle.duration).toBe(240);
    await expect(button, "a scroll that starts on the button takes it away").toHaveCSS("background-image", "none");
    await expect.poll(() => button.getAttribute("style"), "nothing stays on the control").toBe(null);
    expect(place((await press(0.5)).start), "on a control that shows at half its size").toEqual([10, 12]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await press(), "reduced motion").toBe(null);
  });
});

test("a menu grows from the edge at its button and leaves faster", async ({ page }) => {
  await open(page, "list");
  await page.locator('[data-board-menu="filters"] > summary').click();
  await page.locator("#filter-status").click();
  const menu = page.locator("#shared-select-menu");
  await expect(menu).toHaveCSS("opacity", "1");
  expect(await motion(menu)).toBe(`0.16s ${ENTER}`);
  expect(await menu.evaluate((el) => {
    const b = document.querySelector("#filter-status").getBoundingClientRect(), m = el.getBoundingClientRect(), [, y] = getComputedStyle(el).transformOrigin.split(" ").map(parseFloat);
    return m.top >= b.bottom ? y === 0 : Math.abs(y - el.offsetHeight) < 1;
  }), "from its button").toBe(true);
  expect(await page.evaluate(() => {
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return getComputedStyle(document.querySelector(".select-menu")).transitionDuration.split(",")[0];
  })).toBe("0.1s");
  await expect(page.locator(".select-menu")).toHaveCount(0);
});

test("the line through the title draws in when you mark a card done", async ({ page }) => {
  await open(page, "kanban");
  const card = page.locator(`[data-drag-task="${app.cards[0].id}"]`);
  await card.waitFor();
  await page.evaluate(() => {
    window.struck = [];
    document.addEventListener("animationstart", (e) => { if (e.animationName === "title-strike") window.struck.push([e.target.textContent.trim(), getComputedStyle(e.target).animationDuration]); });
  });
  // A Kanban card has no status field: its menu has one.
  await card.locator(".task-title").click({ button: "right" });
  await page.locator('[data-card-field="status"]').click();
  await page.locator('[data-card-set="status"][data-value="done"], [data-card-set="done"]').first().click();
  await expect(card).toHaveClass(/card-done/);
  await expect.poll(() => page.evaluate(() => window.struck)).toContainEqual(["Card 1", "0.16s"]);
  // Later changes of the view draw the line at once.
  await expect(card.locator(".task-title")).toHaveCSS("animation-name", "none");
});

test("each of several cards marked done draws its line, also in the Calendar", async ({ page }) => {
  const [, , , , one, two] = app.cards;
  for (const card of [one, two]) await app.store.mutate(async () => app.store.updateTask(app.project.id, card.id, { revision: (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === card.id).revision, start: "2026-12-29", due: "2026-12-29", status: "done" }));
  await page.clock.setFixedTime(new Date("2026-12-30T12:00:00"));
  await open(page, "calendar");
  for (const layout of ["month", "board"]) {
    await (await reveal(page.locator("#calendar-mode"))).selectOption(layout);
    const titles = [one, two].map((c) => page.locator(`#view-content [data-card="${c.id}"] :is(.calendar-card-title, .week-board-title)`).first());
    for (const title of titles) await title.waitFor();
    await page.evaluate(async (ids) => { const { strikeTitle } = await import("/motion.js"); ids.forEach(strikeTitle); }, [one.id, two.id]);
    for (const title of titles) expect(await title.evaluate((el) => getComputedStyle(el).animationName), layout).toBe("title-strike");
    await expect(titles[1]).toHaveCSS("animation-name", "none");
  }
});
