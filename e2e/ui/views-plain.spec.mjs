// The new look in the views that the UI review did not draw (F0.24-23): a day of Agenda and a part of
// Capacity are headings with a line, as a group in List is; their rows lie on the page with a thin line
// between them; the header rows of Table and Timeline have the same line; and today has its yellow mark
// in the Timeline too.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";
import { axeViolations } from "../helpers/documents.mjs";

const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return new Intl.DateTimeFormat("en-CA").format(d); };
const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Views", key: "VW" });
  for (let i = 0; i < 3; i++) await store.createTask(project.id, { title: `Supplier call ${i + 1}`, due: day(0), assignee: i ? "Mara Lind" : null });
  await store.createTask(project.id, { title: "Rain plan" });
  return { project };
});
const NONE = "rgba(0, 0, 0, 0)";
const open = (page, view) => page.goto(`${app.base}/#project/${app.project.id}/${view}`);
const token = (page, value) => page.evaluate((value) => {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.backgroundColor = value;
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return computed;
}, value);

onDevices(["desktop", "phone"], () => {
  test("Agenda: a day is a heading with a line, and its cards lie on the page", async ({ page }) => {
    await open(page, "calendar");
    await (await reveal(page.locator("#calendar-mode"))).selectOption("agenda");
    const heading = page.locator(".agenda-day.today > h3"), rows = page.locator(".agenda-day.today .agenda-row");
    await expect(rows).toHaveCount(3);
    await expect(heading).toHaveCSS("border-bottom-width", "2px");
    await expect(heading).toHaveCSS("border-bottom-color", await token(page, "var(--rule)"));
    await expect(heading).toHaveCSS("color", await token(page, "var(--ink)"));
    for (const row of await rows.all()) await expect(row).toHaveCSS("background-color", NONE);
    await expect(rows.first()).toHaveCSS("border-bottom-width", "1px");
    // The heading and the marks of the cards start at one line.
    const left = (el) => el.evaluate((node) => node.getBoundingClientRect().left);
    expect(await left(heading.locator("time"))).toBeLessThanOrEqual(await left(rows.first().locator(".agenda-task > span").first()) + 1);
    expect(await axeViolations(page, "#view-content")).toEqual([]);
  });

  test("Capacity: its lists are headings with a line, and the people are plain names", async ({ page }) => {
    await open(page, "capacity");
    const lists = page.locator(".capacity-backlog h3");
    await expect(lists).toHaveCount(2);
    for (const list of await lists.all()) {
      await expect(list).toHaveCSS("border-bottom-width", "2px");
      await expect(list).toHaveCSS("border-bottom-color", await token(page, "var(--rule)"));
    }
    const card = page.locator(".capacity-task").filter({ hasText: "Supplier call 2" });
    await expect(card).toHaveCSS("border-bottom-width", "1px");
    const name = card.locator(".task-color-badge");
    await expect(name).toHaveText("Mara Lind");
    await expect(name).toHaveCSS("border-top-width", "0px");
    await expect(name).toHaveCSS("background-color", NONE);
    await expect(name, "and not in the person's own colour").toHaveCSS("color", await token(page, "var(--muted)"));
    expect(await axeViolations(page, "#view-content")).toEqual([]);
  });
});

test("Table and Timeline: the header row is flat with the same line, and today has its mark in the Timeline", async ({ page }) => {
  await open(page, "table");
  const head = page.locator(".spreadsheet thead th").nth(2);
  await expect(head).toHaveCSS("background-color", await token(page, "var(--surface)"));
  expect(await head.evaluate((el) => getComputedStyle(el).boxShadow)).toContain("0px -2px 0px 0px inset");
  await open(page, "timeline");
  const header = page.locator(".timeline-header");
  await expect(header).toHaveCSS("background-color", await token(page, "var(--surface)"));
  await expect(header).toHaveCSS("border-bottom-width", "2px");
  await expect(header).toHaveCSS("border-bottom-color", await token(page, "var(--rule)"));
  expect(await header.evaluate((el) => el.querySelector(".timeline-ticks").getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom - 2), "the weekend shade ends above the line").toBe(true);
  const today = page.locator(`.timeline-ticks > [data-date="${day(0)}"] > span`);
  await expect(today).toHaveCSS("background-color", await token(page, "var(--hl)"));
  await expect(page.locator(`.timeline-ticks > [data-date="${day(1)}"] > span`)).toHaveCSS("background-color", NONE);
  expect(await axeViolations(page, "#view-content")).toEqual([]);
});
