// A calendar link is a data source (F0.24-61): a person adds it in Settings → Data sources, and its events show in the Calendar of
// each project that chooses it, read-only.
import http from "node:http";
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";

const event = (uid, ...lines) => ["BEGIN:VEVENT", `UID:${uid}`, ...lines, "END:VEVENT"];
let extra = []; // what another person adds to the calendar later
const feed = () => ["BEGIN:VCALENDAR", ...extra,
  ...event("call", "SUMMARY:Team call", "DTSTART:20261102T100000", "DTEND:20261102T110000", "RRULE:FREQ=DAILY;COUNT=3", "LOCATION:Room 4", "DESCRIPTION:Bring <b>notes</b>", "URL:https://meet.example/abc"),
  ...event("fair", "SUMMARY:Trade fair", "DTSTART;VALUE=DATE:20261104", "DTEND;VALUE=DATE:20261106"),
  ...event("next", "SUMMARY:Next year", "DTSTART;VALUE=DATE:20270505"),
  "END:VCALENDAR"].join("\r\n");
let remote, status = 200;
const app = useCustomApp({
  seed: async (store) => {
    remote = http.createServer((_req, res) => res.writeHead(status, { "content-type": "text/calendar" }).end(feed()));
    await new Promise((done) => remote.listen(0, "127.0.0.1", done));
    const garden = await store.createProject({ title: "Garden", key: "GAR" });
    await store.createTask(garden.id, { title: "Dig the bed", status: "todo", start: "2026-11-02", due: "2026-11-02", start_time: "10:00", due_time: "11:00" });
    await store.createTask(garden.id, { title: "Order seeds", status: "todo", due: "2026-11-03" });
    const week = await store.createProject({ title: "My week", data_sources: [{ id: garden.id, show: "open" }] });
    return { garden, week, link: `http://127.0.0.1:${remote.address().port}/private-7781/basic.ics` };
  },
  server: () => ({ dataSources: { allowPrivate: true } }),
});
test.afterAll(() => new Promise((done) => { remote.closeAllConnections(); remote.close(done); }));
test.describe.configure({ mode: "serial" }); // the last test deletes the calendar that the others show
// Each engine needs the calendar, and WebKit runs only the phone and the iPad tests.
test.beforeAll(async () => {
  const send = async (method, url, body) => (await fetch(`${app.base}/api${url}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const { id } = await send("POST", "/organisations/o-default/data-sources", { kind: "calendar", title: "Work", link: app.link });
  await send("PATCH", `/projects/${app.week.id}`, { data_sources: [{ id: app.garden.id, show: "open" }, { id }], revision: app.week.revision });
});
const event_ = (page, title) => page.locator(".calendar-event", { hasText: title });
async function calendar(page, mode) {
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.addInitScript((value) => localStorage.setItem("pencils:calendar-mode", JSON.stringify(value)), mode);
  await page.goto(`${app.base}/#project/${app.week.id}/calendar`);
  await expect(page.locator("[data-calendar-announcement]")).toBeAttached();
}

test("a person adds a calendar by its link in Settings → Data sources, a project chooses it, and a wrong link says why", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.week.id}/settings/data-sources`);
  await page.getByRole("button", { name: "Add a calendar" }).click();
  const form = page.locator("#data-source-form");
  await form.getByLabel("Calendar name").fill("Private");
  status = 404;
  await form.getByLabel("Calendar link").fill(app.link);
  await form.getByRole("button", { name: "Add the calendar" }).click();
  await expect(form.getByRole("alert")).toContainText("no calendar at this link");
  status = 200;
  await form.getByRole("button", { name: "Add the calendar" }).click();
  await expect(form).toHaveCount(0);
  const row = page.locator("[data-source]", { hasText: "Private" }), own = page.getByRole("switch", { name: "Private" }), shown = async () => (await app.store.snapshot(app.week.id)).project.data_sources.length;
  await expect(row).toContainText("No project");
  await page.locator(".settings-navigation a", { hasText: "Project sources" }).click();
  await expect(own).not.toBeChecked();
  await own.click();
  await expect.poll(shown).toBe(3);
  await expect(page.locator("[data-settings-save]")).toHaveText("Saved");
  await page.locator(".settings-navigation a", { hasText: /^Data sources/ }).click();
  await expect(row).toContainText("1 project");
  await page.locator(".settings-navigation a", { hasText: "Project sources" }).click();
  await own.click(); // the other tests count the events of one calendar
  await expect.poll(shown).toBe(2);
});

// A planned card had a coloured bar at its left that said the same as its fill (until F0.24-94). Now the bar means "from another calendar".
test("a card is a pastel fill with a thin line, and only an event from another calendar has a bar at its left", { tag: "@gate" }, async ({ page }) => {
  const look = (el) => el.evaluate((node) => { const css = getComputedStyle(node); return { left: css.borderLeftWidth, right: css.borderRightWidth, oneLine: css.borderLeftColor === css.borderTopColor, fill: css.backgroundColor }; });
  const fill = (el) => el.evaluate((node) => { const probe = node.appendChild(document.createElement("i")); probe.style.background = "color-mix(in srgb, var(--task-field-color) var(--plan-fill), var(--surface))"; const value = getComputedStyle(probe).backgroundColor; probe.remove(); return value; });
  for (const [mode, card, event] of [
    ["week", ".calendar-timed-card:not(.calendar-event) > .calendar-card-title", ".calendar-event.calendar-timed-card > .calendar-card-title"],
    ["week", ".calendar-all-day .calendar-task:not(.calendar-event)", ".calendar-all-day .calendar-event"],
    ["month", ".calendar-task:not(.calendar-event)", ".calendar-event.calendar-task"],
  ]) {
    await calendar(page, mode);
    await page.reload();
    const own = page.locator(card).first(), other = page.locator(event).first();
    await expect(other, "the events are there, so the view is not drawn again").toBeVisible();
    expect(await look(own), `${mode}: a card`).toEqual({ left: "1px", right: "1px", oneLine: true, fill: await fill(own) });
    expect(await look(other), `${mode}: an event`).toMatchObject({ left: "3px", right: "1px", oneLine: false });
  }
  await page.goto(`${app.base}/#project/${app.garden.id}/timeline`);
  const bar = page.locator(".timeline-bar[data-task-color]", { hasText: "Dig the bed" });
  await expect(bar).toBeVisible();
  expect(await look(bar), "a Timeline bar").toEqual({ left: "1px", right: "1px", oneLine: true, fill: await fill(bar) });
});
test.describe("the events", () => {
  test("Week shows an event at its hour beside a card, and a press shows its details and not a card", async ({ page }) => {
    await calendar(page, "week");
    const call = page.locator('[data-calendar-date="2026-11-02"] .calendar-event', { hasText: "Team call" });
    await expect(call).toContainText("10:00 – 11:00");
    const boxes = await Promise.all([call, page.locator(".calendar-timed-card", { hasText: "Dig the bed" })].map((one) => one.boundingBox()));
    expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(2);
    expect(boxes[0].x + boxes[0].width <= boxes[1].x + 1 || boxes[1].x + boxes[1].width <= boxes[0].x + 1).toBe(true);
    await expect(page.locator(".calendar-all-day .calendar-event")).toHaveText(["Trade fair"]);
    await call.getByRole("button").click();
    const panel = page.getByRole("dialog", { name: "Team call" });
    await expect(panel).toContainText("Room 4");
    await expect(panel).toContainText("Bring <b>notes</b>");
    await expect(panel.getByRole("link")).toHaveAttribute("href", "https://meet.example/abc");
    await expect(page.locator(".task-dialog")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  });
  test("nobody can drag an event", async ({ page }) => {
    await calendar(page, "week");
    const call = page.locator('[data-calendar-date="2026-11-02"] .calendar-event'), before = await call.boundingBox();
    await page.mouse.move(before.x + 20, before.y + 20);
    await page.mouse.down();
    await page.mouse.move(before.x + 20, before.y + 140, { steps: 6 });
    await expect(page.locator(".calendar-placement, .calendar-week-draft, .calendar-time-selection")).toHaveCount(0);
    await page.mouse.up();
    await page.keyboard.press("Escape");
    expect(await call.boundingBox()).toEqual(before);
    await expect(call.locator(".calendar-time-resize")).toHaveCount(0);
  });
  test("Month, Agenda and the Planner show the events, and the other views have only cards", async ({ page }) => {
    await calendar(page, "month");
    await expect(event_(page, "Team call")).toHaveCount(3);
    await expect(event_(page, "Trade fair")).toHaveCount(1);
    await page.locator("#calendar-mode").selectOption("agenda", { force: true });
    await expect(page.locator('.agenda-day[data-calendar-date="2026-11-02"]')).toContainText("10:00 – 11:00 Team call");
    await page.locator("#calendar-mode").selectOption("board", { force: true });
    const events = page.locator(".week-board[data-events] .week-board-row").first();
    await expect(events.getByRole("rowheader")).toHaveText("Events");
    await expect(events.locator(".calendar-event")).toHaveCount(4);
    await page.goto(`${app.base}/#project/${app.week.id}/list`);
    await expect(page.locator(".task-row")).toHaveCount(2);
  });
  test("in the Planner the focus stays on an event of several days while the days move", async ({ page }) => {
    await calendar(page, "board");
    const fair = (day) => page.locator(`.week-board-cell[data-day="${day}"] .calendar-event`, { hasText: "Trade fair" }).getByRole("button");
    await expect(page.locator(".week-board-cell:not([data-cards])")).toHaveCount(0); // the board is complete
    await fair("2026-11-04").focus();
    for (const days of ["3 Nov – 9 Nov", "4 Nov – 10 Nov", "5 Nov – 11 Nov"]) {
      await page.keyboard.press("ArrowRight");
      await expect(page.locator(".planning-period h2")).toHaveText(`${days} 2026`);
    }
    await expect(fair("2026-11-05")).toBeFocused();
  });
  test("a long movement of the Planner holds the row of the events and the height of each row", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await calendar(page, "board");
    const events = page.locator('.week-board-row[data-row="events"] .calendar-event');
    await expect(events).toHaveCount(4); // the answer of the calendar draws the bar again
    await page.locator("#week-board-rows").selectOption("priority", { force: true });
    const board = page.locator(".week-board-scroll"), box = await board.boundingBox();
    await expect(events).toHaveCount(4);
    await page.evaluate(() => {
      window.rows = new Set();
      (function look() { const sc = document.querySelector(".week-board-scroll[data-gliding]"); if (sc) window.rows.add([...sc.querySelectorAll(".week-board-row")].map((el) => `${el.dataset.row} ${Math.round(el.getBoundingClientRect().height)}`).join()); requestAnimationFrame(look); })();
    });
    await page.mouse.move(box.x + box.width / 2, box.y + 200);
    await page.keyboard.down("Shift");
    for (let i = 0; i < 45; i++) await page.mouse.wheel(0, 120);
    await page.keyboard.up("Shift");
    await expect(page.locator(".week-board-row").first()).not.toHaveAttribute("data-row", "events"); // at rest no event is in view
    expect(await page.evaluate(() => [...window.rows])).toHaveLength(1);
  });
  test("Search finds an event by its name", async ({ page }) => {
    await calendar(page, "month");
    await expect(event_(page, "Trade fair")).toHaveCount(1);
    await page.locator("#view-toolbar input[type=search]").fill("trade");
    await expect(event_(page, "Team call")).toHaveCount(0);
    await expect(event_(page, "Trade fair")).toHaveCount(1);
  });
  test("the Calendar can leave the calendar out, and the List says that its events show only in the Calendar", async ({ page }) => {
    const menu = page.locator('[data-board-menu="data-sources"]'), work = menu.getByRole("switch", { name: "Work" });
    await calendar(page, "month");
    await expect(event_(page, "Trade fair")).toHaveCount(1);
    await menu.locator("summary").click();
    await work.click();
    await expect(event_(page, "Trade fair")).toHaveCount(0);
    await work.click();
    await expect(event_(page, "Trade fair")).toHaveCount(1);
    await page.goto(`${app.base}/#project/${app.week.id}/list`);
    await menu.locator("summary").click();
    await expect(menu.locator(".source-switch", { hasText: "Work" })).toContainText("Shows only in the Calendar");
    await expect(work).toHaveCount(0);
  });
  test("other months get their events too", async ({ page }) => {
    await calendar(page, "month");
    await expect(event_(page, "Trade fair")).toHaveCount(1);
    for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Next period" }).click();
    await expect(event_(page, "Next year")).toHaveCount(1);
  });
  test("an open page gets the new events by itself, and keeps the keyboard focus", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-11-02T12:00:00") });
    await page.addInitScript(() => localStorage.setItem("pencils:calendar-mode", '"month"'));
    await page.goto(`${app.base}/#project/${app.week.id}/calendar`);
    const call = event_(page, "Team call").first().getByRole("button"), now = Date.now;
    await call.focus();
    extra = event("new", "SUMMARY:Dentist", "DTSTART:20261105T090000", "DTEND:20261105T100000");
    Date.now = () => now() + 16 * 60_000; // the server is in this process: its copy is then old
    try {
      await page.clock.fastForward("16:00");
      await page.clock.resume();
      await expect(event_(page, "Dentist")).toHaveCount(1);
      await expect(call).toBeFocused();
    } finally { Date.now = now; extra = []; }
  });
  test("a new link shows the events of the other calendar at once", async ({ page }) => {
    await calendar(page, "month");
    await expect(event_(page, "Team call")).toHaveCount(3);
    await page.evaluate((id) => { location.hash = `project/${id}/settings/data-sources`; }, app.week.id);
    await page.getByLabel("More for Work").click();
    await page.getByRole("button", { name: "Change the calendar" }).click();
    extra = event("other", "SUMMARY:Choir", "DTSTART:20261105T190000", "DTEND:20261105T200000");
    await page.locator("#data-source-form").getByLabel("Calendar link").fill(`${app.link}?other`);
    await page.locator("#data-source-form").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#data-source-form")).toHaveCount(0);
    await page.evaluate((id) => { location.hash = `project/${id}/calendar`; }, app.week.id);
    await expect(event_(page, "Choir")).toHaveCount(1);
    extra = [];
  });
  onDevices(["phone", "ipad"], () => {
    test("the Agenda and the form of a calendar fit", async ({ page }) => {
      await calendar(page, "agenda");
      await expect(event_(page, "Trade fair")).toBeVisible();
      for (const box of await event_(page, "Team call").getByRole("button").all()) expect((await box.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await page.goto(`${app.base}/#project/${app.week.id}/settings/data-sources`);
      await page.getByRole("button", { name: "Add a calendar" }).click();
      await expect(page.locator("#data-source-form")).toBeVisible();
      expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".dialog-body, .settings-content")].filter((el) => el.scrollWidth > el.clientWidth + 1).length)).toBe(0);
    });
  });
});

test("a deleted calendar leaves its projects, and the rest of their settings still save", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.week.id}/settings/data-sources`);
  await page.getByLabel("More for Work").click();
  await page.getByRole("button", { name: "Delete the calendar" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Delete the calendar" }).click();
  await expect(page.locator("[data-source]", { hasText: "Work" })).toHaveCount(0);
  await page.locator(".settings-navigation a", { hasText: "Project sources" }).click();
  await page.getByLabel("Garden").first().selectOption("all");
  await expect.poll(async () => (await app.store.snapshot(app.week.id)).project.data_sources).toEqual([{ id: app.garden.id, show: "all" }]);
  await expect(page.locator("[data-settings-save]")).toHaveText("Saved");
});
