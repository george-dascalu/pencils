// Owner's report (F0.25-12): with a warning at the top, the week of the Calendar had a third of the height of the phone, the
// Timeline had none, and the bar of the view was not in its place. A notice takes only its own room, in every view.
import fs from "node:fs/promises";
import path from "node:path";
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal, selectProjectView } from "../helpers/menu-controls.mjs";

const odd = (project, id) => `---\nid: ${id}\nproject: ${project}\ntitle: Odd\n---\n`; // each in a file with the ID of another card
const app = useApp(async (store) => {
  const sound = await store.createProject({ title: "Sound", key: "SD" }), broken = await store.createProject({ title: "Broken", key: "BR" });
  for (const { id } of [sound, broken]) for (let i = 0; i < 12; i++) await store.createTask(id, { title: `Card ${i}`, start: "2026-11-02", due: `2026-11-0${2 + (i % 5)}` });
  for (let i = 10; i < 50; i++) await fs.writeFile(path.join(store.projectDir(broken.id), "tasks", `t-deadbe${i}.md`), odd(broken.id, `t-0badca${i}`));
  return { sound, broken };
});
const VIEWS = ["list", "tree", "table", "kanban", "timeline", "documents", "board", "calendar", "capacity", "overview", "settings"];

// Where the view and its bar are, and how far the page itself scrolls.
const places = (page) => page.evaluate(() => {
  const box = (one) => { const { x, y, width, bottom } = one.getBoundingClientRect(); return { x, y, width, bottom }; }, main = document.querySelector(".main");
  const bar = box(document.querySelector("#view-toolbar")), view = box(document.querySelector("#view-content")), notice = document.querySelector(".page-notices > *");
  return { bar: bar.bottom > bar.y && [bar.x, bar.width], lower: bar.y, view: [view.x, view.width], top: view.y, bottom: Math.round(view.bottom), scrolls: main.scrollHeight > main.clientHeight, notice: notice && box(notice) };
});
const open = async (page, project, view, layout) => {
  await page.goto(`${app.base}/#project/${project.id}/${view}`);
  await expect(page.locator(`#view-content[data-layout-view^="${view}"] > :not([role="status"])`).first()).toBeAttached(); // not "Opening view…"
  await expect(page.getByText("40 vault issues need attention")).toBeVisible({ visible: project === app.broken });
  if (layout) await (await reveal(page.locator("#calendar-mode"))).selectOption(layout);
  if (view === "board") await expect(page.locator("#canvas")).toBeVisible();
  if (layout === "week") await expect(page.locator(".calendar-hours-scroll")).toBeAttached();
};

onDevices(["phone", "ipad", "desktop"], (device) => {
  test.beforeEach(({ page }) => page.clock.setFixedTime(new Date("2026-11-04T12:00:00")));

  for (const [part, views] of [["cards", VIEWS.slice(0, 5)], ["the rest", VIEWS.slice(5)]]) test(`a warning takes only its own room: ${part}`, async ({ page }) => {
    for (const view of views) for (const layout of view === "calendar" ? ["week", "month"] : [null]) {
      await open(page, app.sound, view, layout);
      const without = await places(page);
      await open(page, app.broken, view, layout);
      const now = await places(page), name = [view, layout].filter(Boolean).join(" ");
      expect.soft(now.bar, `${name}: the bar has its place and its width`).toEqual(without.bar);
      expect.soft(now.lower - without.lower, `${name}: the bar is above the warning, or directly below it`).toBeLessThanOrEqual(64);
      expect.soft(now.view, `${name}: the view has its width`).toEqual(without.view);
      expect.soft(now.top - without.top, `${name}: the view moves down by the warning only`).toBeLessThanOrEqual(64);
      if (!without.scrolls && without.bottom === page.viewportSize().height) expect.soft([now.bottom, now.scrolls], `${name}: the view goes to the end of the page`).toEqual([without.bottom, false]);
    }
  });

  test("the list of the documents opens over the page, and the warning stays in its row", async ({ page }) => {
    await open(page, app.sound, "documents");
    const list = page.locator("#list-panel"), width = async () => { await expect(list).toBeVisible(); return (await list.boundingBox()).width; };
    const show = async () => { if (await list.isHidden()) await page.locator('.tabs [data-view="documents"]').click(); };
    await show();
    const before = await width(), without = await places(page);
    await open(page, app.broken, "documents");
    await show();
    expect(await width()).toBe(before);
    expect((await places(page)).view).toEqual(without.view);
  });

  test("the line for a server that does not answer takes only its own room", async ({ page }) => {
    await open(page, app.sound, "timeline");
    const without = await places(page), line = page.getByText("The local server is not available.").first();
    await page.route("**/api/**", (route) => route.abort());
    const failed = page.waitForEvent("requestfailed");
    await selectProjectView(page, "list");
    app.store.changed(); // the page asks for the change, and gets no answer
    await failed;
    await selectProjectView(page, "timeline");
    await expect(page.locator(".task-timeline")).toBeVisible();
    await expect(line).toBeVisible();
    const now = await places(page);
    expect([now.bottom, now.scrolls, now.view]).toEqual([without.bottom, false, without.view]);
  });

  test("a long list of issues scrolls in its own box, and the view stays in use", async ({ page }) => {
    await open(page, app.broken, "calendar", "week");
    await page.getByText("40 vault issues need attention").click();
    await expect(page.getByText("tasks/t-deadbe10.md", { exact: false })).toBeVisible();
    const { top, bottom, scrolls } = await places(page), { height } = page.viewportSize();
    expect([bottom, scrolls]).toEqual([height, false]);
    expect(bottom - top, "the calendar keeps more than a third of the page").toBeGreaterThan(height / 3);
    await page.locator(".page-notices").evaluate((one) => { one.scrollTop = one.scrollHeight; });
    await expect(page.getByText("tasks/t-deadbe49.md", { exact: false })).toBeInViewport();
  });
});

test("one issue needs attention, and the line of an archived project has its own room too", async ({ page }) => {
  const project = await app.store.createProject({ title: "Old", key: "OL" });
  await app.store.createTask(project.id, { title: "Card" });
  await fs.writeFile(path.join(app.store.projectDir(project.id), "tasks", "t-deadbeef.md"), odd(project.id, "t-0badcafe"));
  await app.store.updateProject(project.id, { archived: true, revision: (await app.store.snapshot(project.id)).project.revision });
  await page.goto(`${app.base}/#project/${project.id}/timeline`);
  await expect(page.getByText("1 vault issue needs attention")).toBeVisible();
  const line = page.getByText("This project is archived.");
  await expect(line).toHaveCount(1);
  const { top, bottom } = await places(page), { y, height } = await line.boundingBox();
  expect(top).toBeGreaterThanOrEqual(y + height);
  expect(bottom).toBe(page.viewportSize().height);
});
