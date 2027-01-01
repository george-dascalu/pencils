// Owner request, 30 December 2026: a view stays where it is when it draws again. A change from
// elsewhere, such as a save in another tab, draws the open view again each time. Home has a test of
// its own (e2e/home/home-redraw.spec.mjs), and live-redraw.spec.mjs covers List and Tree.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { chooseProject } from "../helpers/menu-controls.mjs";
import { goToDay } from "../helpers/agenda-range.mjs";

const today = new Intl.DateTimeFormat("en-CA").format(new Date());
const lines = (name, count) => Array.from({ length: count }, (_, i) => `${name} ${i + 1}`).join("\n\n");
const app = useApp(async (store) => {
  const organisation = await store.createOrganisation({ title: "Port", people: [{ id: "alex", name: "Alex" }], teams: [{ id: "crew", name: "Crew", members: ["alex"] }] });
  const seed = async (title, key) => {
    const project = await store.createProject({ title, key, organisation: organisation.id, teams: ["crew"], body: lines("Line", 40) });
    for (let i = 1; i <= 30; i++) await store.createTask(project.id, { title: `Supplier call ${i}`, status: i % 2 ? "todo" : "in-progress", due: today, ...(i < 6 ? { assignee: "Alex" } : {}) });
    for (let i = 1; i <= 12; i++) await store.createTask(project.id, { title: `Later ${i}`, status: "backlog" });
    await store.createTask(project.id, { title: "Ferry times", status: "todo", due: today });
    return project;
  };
  return { project: await seed("Harbour", "HF"), other: await seed("Station", "ST") };
});
async function open(page, view, mode) {
  if (mode) await page.addInitScript((mode) => localStorage.setItem("pencils:calendar-mode", JSON.stringify(mode)), mode);
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
}
// Another tab renames the project; its new name on the page says that the view is drawn again.
let names = 0;
async function changeElsewhere(page) {
  const title = `Harbour ${++names}`, { project } = await app.store.snapshot(app.project.id);
  await app.store.updateProject(app.project.id, { title, revision: project.revision });
  await expect(page.locator(".hero h1")).toHaveText(title);
}
// Scrolls an element, and waits until the view has settled there.
async function scroll(target, left, top) {
  await target.evaluate((el, [left, top]) => el.scrollTo(left, top), [left, top]);
  let last;
  await expect.poll(async () => { const now = String(await place(target)), same = now === last; last = now; return same; }, { intervals: [200] }).toBe(true);
}
const place = (target) => target.evaluate((el) => [Math.round(el.scrollLeft), Math.round(el.scrollTop)]);
const page = (p) => p.locator("html"), content = (p) => p.locator("#view-content");

onDevices(["desktop", "ipad", "phone"], (device) => {
  // A desktop scrolls the window in Overview and Capacity; the other devices scroll the view.
  for (const [name, view, mode, scroller, left, top] of [
    ["Overview", "overview", null, device === "desktop" ? page : content, 0, 150],
    ["Capacity", "capacity", null, device === "desktop" ? page : content, 0, 150],
    ["Table", "table", null, (p) => p.locator(".table-scroll"), 60, 150],
    ["Agenda", "calendar", "agenda", (p) => p.locator(".calendar-agenda"), 0, 150],
    ...(device === "phone" ? [["Capacity's table", "capacity", null, (p) => p.locator(".capacity-view .table-scroll"), 210, 0]] : []),
    ...(device === "desktop" ? [] : [["Kanban", "kanban", null, (p) => p.locator(".kanban"), 330, 0]]),
  ])
    test(`${name} keeps its place after a change from elsewhere`, async ({ page }) => {
      await open(page, view, mode);
      const target = scroller(page);
      await expect.poll(() => target.evaluate((el, top) => (top ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth), top)).toBeGreaterThan(top || 200);
      await scroll(target, left, top);
      const before = await place(target);
      expect(before[0] + before[1], "it is scrolled").toBeGreaterThan(100);
      await changeElsewhere(page);
      expect(await place(target)).toEqual(before);
    });

  // Month adds weeks above and below, so its place is the first week on the screen.
  test("Month keeps its week after a change from elsewhere", async ({ page }) => {
    await open(page, "calendar", "month");
    const month = page.locator(".calendar-scroll"), week = () => month.evaluate((el) => {
      const top = el.getBoundingClientRect().top + 60, first = [...el.querySelectorAll(".calendar-week")].find((w) => w.getBoundingClientRect().bottom > top);
      return [first.dataset.week, Math.round(first.getBoundingClientRect().top - top), Math.round(el.scrollLeft)];
    });
    await month.locator(".calendar-week").first().waitFor();
    const opened = await week();
    await scroll(month, 60, (await place(month))[1] + 70); // only a phone has room to go sideways
    const before = await week();
    expect(before).not.toEqual(opened);
    await changeElsewhere(page);
    await expect.poll(week).toEqual(before);
  });
});

// The first card of the list changes, so a button found by its place would open another card.
for (const [name, view, list] of [["Overview", "overview", ".dashboard-deadlines"], ["Capacity", "capacity", ".capacity-backlog"]])
  test(`the button in focus in ${name} still opens its own card after a change from elsewhere`, async ({ page }) => {
    await open(page, view);
    const button = page.locator(`${list} button[data-id]`).nth(3), id = await button.getAttribute("data-id");
    await button.focus();
    const first = await page.locator(`${list} button[data-id]`).first().getAttribute("data-id"), { tasks } = await app.store.snapshot(app.project.id);
    await app.store.updateTask(app.project.id, first, { status: "done", revision: tasks.find((t) => t.id === first).revision });
    await expect(page.locator(`${list} button[data-id="${first}"]`)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement.dataset.id)).toBe(id);
  });

test("Capacity keeps an opened list of cards open", async ({ page }) => {
  await open(page, "capacity");
  const work = page.locator(".capacity-work").first();
  await work.locator("summary").click();
  await expect(work.locator(".capacity-task").first()).toBeVisible();
  await changeElsewhere(page);
  await expect(work.locator(".capacity-task").first()).toBeVisible();
  await page.locator('[data-feature="capacity-next"]').click();
  await expect(page.locator(".capacity-work[open]"), "another week starts with its lists closed").toHaveCount(0);
});

onDevices(["phone"], () => {
  test("another month, week or range starts from its usual place", async ({ page }) => {
    await open(page, "capacity");
    const people = page.locator(".capacity-view .table-scroll");
    await people.waitFor();
    await scroll(people, 210, 0);
    await page.locator('[data-feature="capacity-next"]').click();
    await expect.poll(() => place(people), "Capacity").toEqual([0, 0]);

    await open(page, "calendar", "month");
    await page.reload();
    const month = page.locator(".calendar-scroll"), top = await month.evaluate((el) => el.scrollTop);
    await scroll(month, 60, top);
    await goToDay(page, "2027-02-10");
    await expect.poll(async () => (await place(month))[0], "Month").toBe(0);
  });

  test("the next range of Agenda starts from the top", async ({ page }) => {
    await open(page, "calendar", "agenda");
    const agenda = page.locator(".calendar-agenda");
    await agenda.locator(".agenda-row").first().waitFor();
    await scroll(agenda, 0, 150);
    await page.locator('[data-feature="month-next"]').click();
    await page.locator('[data-feature="month-prev"]').click();
    await expect.poll(() => place(agenda)).toEqual([0, 0]);
  });

  test("Today in Agenda starts from the top", async ({ page }) => {
    await open(page, "calendar", "agenda");
    const agenda = page.locator(".calendar-agenda");
    await agenda.locator(".agenda-row").first().waitFor();
    await scroll(agenda, 0, 150);
    await page.locator('[data-feature="calendar-today"]').click();
    await expect.poll(() => place(agenda)).toEqual([0, 0]);
  });
});

test("Table keeps its place when a column gets another width", async ({ page }) => {
  await open(page, "table");
  const table = page.locator(".table-scroll"), handle = table.locator("[data-resize-column]").first();
  await handle.waitFor();
  await scroll(table, 60, 150);
  const width = await table.locator(".task-table").evaluate((el) => el.offsetWidth);
  await handle.evaluate((el) => el.focus({ preventScroll: true }));
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => table.locator(".task-table").evaluate((el) => el.offsetWidth)).toBeGreaterThan(width);
  expect(await place(table)).toEqual([60, 150]);
});

for (const [name, view, mode, scroller] of [["Table", "table", null, ".table-scroll"], ["Agenda", "calendar", "agenda", ".calendar-agenda"]])
  test(`${name} keeps its place after a search, as Tree and Kanban do`, async ({ page }) => {
    await open(page, view, mode);
    const target = page.locator(scroller);
    const { id } = (await app.store.snapshot(app.project.id)).tasks.find((t) => t.title === "Ferry times");
    const ferry = target.locator(`:is([data-card="${id}"], [data-calendar-card="${id}"])`).first();
    await ferry.waitFor();
    await scroll(target, 0, 150);
    await page.locator("#search").fill("Supplier");
    await expect(ferry).toHaveCount(0);
    expect(await place(target)).toEqual([0, 150]);
  });

test("the place of one project does not go to the same view of another project", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.other.id}/table`);
  await page.locator(".table-scroll").waitFor(); // its last view, so the sidebar opens it there
  await open(page, "table");
  await expect(page.locator(".hero h1")).toHaveText(/^Harbour/);
  await scroll(page.locator(".table-scroll"), 60, 150);
  await chooseProject(page, app.other.id);
  await expect(page.locator(".hero h1")).toHaveText("Station");
  expect(await place(page.locator(".table-scroll"))).toEqual([0, 0]);
});
