// UX review, 29 December 2026: in late December every due date carried its year ("23 Jan 2027"),
// and the field box cut it to "23 Jan…". A card's date in a row or tile uses one short form that
// fits: day and month, or month and a two-digit year for a date more than 2 months back or 9 ahead.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Short dates", key: "SD" });
  const near = await store.createTask(project.id, { title: "Next month", due: "2027-01-23", status: "todo", assignee: "George", priority: "high" });
  const far = await store.createTask(project.id, { title: "Far away", due: "2028-03-05", status: "todo", assignee: "George", priority: "high" });
  return { project, near, far };
});
const open = async (page, view) => {
  await page.clock.setFixedTime(new Date("2026-12-29T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
};
// The text of each visible date, and whether its box cuts it.
const shown = (page, id) => page.locator(`[data-row-dates="${id}"]:visible .due`).first();
const cut = (locator) => locator.evaluate((el) => el.scrollWidth > el.clientWidth);

onDevices(["desktop", "ipad", "phone"], () => {
  test("a List row shows a short date that its box does not cut", async ({ page }) => {
    await open(page, "list");
    await expect(shown(page, app.near.id)).toHaveText("23 Jan");
    await expect(shown(page, app.far.id)).toHaveText("Mar '28");
    for (const id of [app.near.id, app.far.id]) expect(await cut(shown(page, id)), "the date shows whole").toBe(false);
    await expect(page.locator(`[data-row-dates="${app.near.id}"]:visible`).first(), "the tooltip keeps the whole date").toHaveAttribute("title", /2027-01-23/);
    await expect(page.locator(`[data-row-dates="${app.far.id}"]:visible`).first(), "the name says the day and the year that the text leaves out").toHaveAccessibleName(/Due 5 Mar 2028/);
  });
});

// A Kanban card on iPad has no room: four 44px targets fill its box, so the date still gives way
// there (the UX review's Density option B, which leaves the status out, is the owner's to choose).
onDevices(["desktop"], () => {
  // @gate: the rule is inside `@media not (pointer: coarse)`, which engines took up at different times.
  test("a Kanban card shows a short date that its box does not cut", { tag: "@gate" }, async ({ page }) => {
    await open(page, "kanban");
    await expect(shown(page, app.near.id)).toHaveText("23 Jan");
    await expect(shown(page, app.far.id)).toHaveText("Mar '28");
    for (const id of [app.near.id, app.far.id]) expect(await cut(shown(page, id)), "the date shows whole").toBe(false);
    const box = await page.locator(`[data-drag-task="${app.far.id}"] .field-box`).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(box, "and the fields stay inside the box").toBeLessThanOrEqual(0);
  });
});
