// Compact dates and times (owner request F0.23-11): the card editor and the List row open the same panel
// of dates (F0.24-74), with each time beside its date, the due date under the start date, no labelled
// row of times (the names stay for screen readers), and fields as wide as what they hold; touch keeps
// 44px targets.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { newCard } from "../helpers/new-card.mjs";
import { openDates } from "../helpers/card-fields.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Compact dates" }) }));
const seed = () => app.store.createTask(app.project.id, { title: "Timed card", start: "2026-11-11", due: "2026-11-13", start_time: "09:00", due_time: "17:30" });
const rects = (scope) => scope.evaluate((el) => {
  const box = (selector) => { const r = el.querySelector(selector)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, mid: r.y + r.height / 2 }; };
  const visibleText = [...el.querySelectorAll("label, span, p")].filter((n) => n.getClientRects().length && n.getBoundingClientRect().height > 1 && !n.closest(".sr-only")).map((n) => n.textContent.trim());
  return { group: box("[data-date-range]"), start: box('[name="start"]'), from: box('[name="start_time"]'), due: box('[name="due"]'), to: box('[name="due_time"]'), arrow: box("[data-date-range] > [aria-hidden]"), allDay: box("[data-task-allday]"), visibleText };
});
const sameLine = (a, b, what) => expect(Math.abs(a.mid - b.mid), what).toBeLessThanOrEqual(2);
async function compact(panel, device) {
  const r = await rects(panel);
  sameLine(r.start, r.from, "start time beside its date");
  sameLine(r.due, r.to, "end time beside its date");
  expect(Math.abs(r.start.y - r.from.y)).toBeLessThan(1);
  expect(Math.abs(r.due.y - r.to.y)).toBeLessThan(1);
  expect(r.from.x).toBeGreaterThanOrEqual(r.start.right - 1);
  // Start sits above due, with their left edges in line, and All day does not start to the right of them.
  expect(r.start.y + r.start.h).toBeLessThanOrEqual(r.due.y + 1);
  expect(Math.abs(r.start.x - r.due.x)).toBeLessThan(1);
  expect(r.allDay.x).toBeLessThanOrEqual(r.start.x);
  expect(r.allDay.y + r.allDay.h).toBeLessThan(r.start.y);
  // F0.23-50: stacked, the times line up; F0.23-57: a click on a date opens the calendar, with no button.
  expect(Math.abs(r.from.x - r.to.x), "start and end times line up").toBeLessThanOrEqual(1);
  await expect(panel.getByRole("button", { name: "Choose start and due dates", exact: true })).toBeHidden();
  expect(r.visibleText.filter((t) => /^(Start|Due) date$|Start time|End time/.test(t)), "no visible field labels").toEqual([]);
  expect(r.allDay.y + r.allDay.h, "All day leads, above the dates").toBeLessThanOrEqual(r.group.y + 1);
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), "no sideways overflow").toBeLessThanOrEqual(1);
  for (const key of ["start", "from", "due", "to"]) {
    expect(r[key].x, key).toBeGreaterThanOrEqual(r.group.x - 1);
    expect(r[key].right, key).toBeLessThanOrEqual(r.group.right + 1);
    expect(r[key].w, `${key} is sized to its value`).toBeLessThan(150);
    if (device !== "desktop") expect(r[key].h, `${key} keeps a 44px target`).toBeGreaterThanOrEqual(44);
  }
  await expect(panel.locator("[data-date-range] > [aria-hidden]")).toHaveCSS("rotate", "90deg");
  await expect(panel.locator('[name="start_time"]')).toHaveCSS("border-top-width", "0px");
}

onDevices(["desktop", "ipad", "phone"], () => {
  test("the dates of the card editor put each time beside its date, without a labelled row, and fields fit what they hold @gate", async ({ page, device }) => {
    const card = await seed();
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
    const form = page.locator("#task-form"), dates = await openDates(page);
    await expect(form.getByLabel("Start time", { exact: true })).toHaveValue("09:00");
    await expect(form.getByLabel("End time", { exact: true })).toHaveValue("17:30");
    await compact(dates, device);
    await page.screenshot({ path: test.info().outputPath(`card-dates-${device}.png`) });
    // All day takes the times away and leaves the dates as they were.
    await form.getByRole("button", { name: "All day", exact: true }).click();
    await expect(form.getByLabel("Start time", { exact: true })).toBeHidden();
    await expect(form.getByLabel("End time", { exact: true })).toBeHidden();
    await expect(form.getByLabel("Start date", { exact: true })).toHaveValue("2026-11-11");
    const saved = async () => { const t = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === card.id); return [t.start, t.start_time, t.due, t.due_time]; };
    await expect.poll(saved).toEqual(["2026-11-11", null, "2026-11-13", null]);
    // Timed again: times come back beside their dates, an hour apart from nine, and save.
    await form.getByRole("button", { name: "All day", exact: true }).click();
    await expect(form.getByLabel("Start time", { exact: true })).toHaveValue("09:00");
    await expect(form.getByLabel("End time", { exact: true })).toHaveValue("10:00");
    await expect.poll(saved).toEqual(["2026-11-11", "09:00", "2026-11-13", "10:00"]);
  });

  test("the List row's date popover shares the compact range, each time beside its date @gate", async ({ page, device }) => {
    const card = await seed();
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await page.locator(`[data-task-order-row="${card.id}"] [data-row-dates]:visible`).click();
    const popover = page.locator("#task-dates-popover");
    await expect(popover).toBeVisible();
    await compact(popover, device);
    await page.screenshot({ path: test.info().outputPath(`popover-dates-${device}.png`) });
    // Times still save from here.
    await popover.getByLabel("End time", { exact: true }).fill("18:15");
    await popover.getByLabel("End time", { exact: true }).blur();
    await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === card.id).due_time).toBe("18:15");
  });
});

// Owner request (F0.23-17): the status is as wide as its longest name, not the whole row.
onDevices(["desktop", "ipad"], () => {
  test("the card editor's status is as wide as its longest name @gate", async ({ page }) => {
    const card = await seed();
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
    const fields = page.locator("#task-form .task-fields");
    await expect(fields).toBeVisible();
    const fit = await fields.evaluate((box) => {
      const select = box.querySelector('select[name="status"]');
      const pen = document.createElement("canvas").getContext("2d");
      pen.font = getComputedStyle(select).font;
      const longest = Math.max(...[...select.options].map((option) => pen.measureText(option.text).width));
      return { status: select.getBoundingClientRect().width, longest };
    });
    expect(fit.status, `status ${JSON.stringify(fit)}`).toBeLessThanOrEqual(fit.longest + 72);
  });
});

// iOS shows nothing in an empty date field (review of the iPhone screens, 31 December 2026).
onDevices(["phone", "ipad"], () => test("an empty date says which one it is, until it has a date", async ({ page, browserName }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await newCard(page);
  await openDates(page);
  const form = page.locator("#task-form"), start = form.locator('[name="start"]'), due = form.locator('[name="due"]');
  const hint = (input) => input.evaluate((el) => { const { content, color } = getComputedStyle(el.parentElement, "::before"); return content === "none" ? "" : [JSON.parse(content), color].join(" "); });
  const grey = await form.evaluate(() => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = "var(--muted)"; const { color } = getComputedStyle(probe); probe.remove(); return color; });
  await expect.poll(() => hint(start)).toBe(`Start ${grey}`);
  expect(await hint(due)).toBe(`Due ${grey}`);
  for (const input of [start, due]) expect((await input.boundingBox()).width).toBeGreaterThanOrEqual(44);
  await due.evaluate((el) => { el.disabled = true; });
  expect(await hint(due), "also a date that a source locks").toMatch(/^Due /);
  await due.evaluate((el) => { el.disabled = false; });
  if (browserName === "chromium") { // the date fields of WebKit on Linux take no typing
    await due.focus();
    await page.keyboard.press("1");
    await expect.poll(() => hint(due), "a date that a keyboard types shows").toBe("");
  }
  await start.fill("2026-11-11");
  expect(await hint(start)).toBe("");
}));
