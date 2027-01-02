// Owner request, 30 December 2026: the Planner looks like the preview of the interface review. The number of
// a day leads its column, today has a pale mark, and a card in a cell is an entry: no box, a line between two.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Plain Planner", key: "PP" });
  const T = (fields) => store.createTask(project.id, { assignee: "Ann", ...fields });
  const first = await T({ title: "Confirm the two headline acts for the harbour stage", status: "in-progress", priority: "high", due: "2026-12-31" });
  const second = await T({ title: "Supplier call", status: "todo", type: "bug", start: "2026-12-31", due: "2026-12-31", start_time: "14:00", due_time: "15:00" });
  return { project, first, second };
});
async function open(page, layout = "board") {
  await page.clock.setFixedTime(new Date("2026-12-31T12:00:00"));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator("#calendar-mode"))).selectOption(layout);
  if (await page.locator(".mobile-view-options[open]").count()) await page.getByRole("button", { name: "Close view options", exact: true }).click();
}
const head = (page, day) => page.locator(`.week-board-day-head[data-calendar-date="${day}"]`);
const card = (page, { id }) => page.locator(`.week-board-cell [data-calendar-card="${id}"]`);
const css = (locator, ...names) => locator.evaluate((el, names) => names.map((name) => getComputedStyle(el)[name]), names);
// A token's value as the page paints it.
const paint = (page, name) => page.evaluate((name) => {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.color = `var(${name})`;
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}, name);
const NONE = "rgba(0, 0, 0, 0)";

onDevices(["desktop", "ipad", "phone"], () => {
  test("a day's number leads its column, and the month shows on its first day only @gate", async ({ page, device }) => {
    await open(page);
    await expect(head(page, "2026-12-30").locator("time")).toHaveText(/^Wed\s*30$/);
    await expect(head(page, "2026-12-31").locator("time")).toHaveText(/^Thu\s*31\s*Today$/);
    await expect(head(page, "2027-01-01").locator("time")).toHaveText(/^Fri\s*1\s*Jan$/);
    await expect(head(page, "2027-01-01")).toHaveAccessibleName("Friday 1 January");
    await expect(head(page, "2026-12-31")).toHaveAttribute("aria-current", "date");
    const number = head(page, "2026-12-30").locator(".week-board-number"), name = head(page, "2026-12-30").locator(".week-board-weekday");
    expect(await css(number, "fontSize", "fontWeight")).toEqual(["20px", "700"]);
    const [above, below] = [await name.boundingBox(), await number.boundingBox()];
    if (device === "phone") expect(above.x + above.width, "the weekday is before the number").toBeLessThanOrEqual(below.x);
    else expect(above.y + above.height, "the weekday is above the number").toBeLessThanOrEqual(below.y + 2);
    expect(await css(head(page, "2026-12-30"), "borderBottomWidth", "borderBottomColor")).toEqual(["2px", await paint(page, "--control-border")]);
    // The names of the rows and the days sit on the page.
    for (const selector of [".week-board-corner", ".week-board-row-head", ".week-board-day-head:not(.today, .weekend)"])
      expect(await css(page.locator(selector).first(), "backgroundColor"), selector).toEqual([await paint(page, "--paper")]);
  });

  test("today has a pale mark in light and dark, and its column a wash @gate", async ({ page }) => {
    await open(page);
    for (const [look, theme] of [["default", "light"], ["monokai", "light"], ["monokai", "dark"]]) {
      await page.evaluate((choice) => window.PencilsAppearance.write(choice), { look, theme });
      const [mark, text, wash] = [await paint(page, "--hl"), await paint(page, "--on-hl"), await paint(page, "--hl-wash")];
      expect(new Set([mark, wash, await paint(page, "--paper")]).size, `${look} ${theme}: three fills`).toBe(3);
      expect(await css(head(page, "2026-12-31").locator(".week-board-number"), "backgroundColor", "color")).toEqual([mark, text]);
      expect(await css(head(page, "2026-12-31"), "backgroundColor")).toEqual([wash]);
      expect(await css(page.locator('.week-board-cell[data-calendar-date="2026-12-31"]').first(), "backgroundColor")).toEqual([wash]);
      expect(await css(head(page, "2026-12-30").locator(".week-board-number"), "backgroundColor")).toEqual([NONE]);
    }
  });

  test("a card in a cell is an entry without a box, and a line separates two entries @gate", async ({ page }) => {
    await open(page);
    const [one, two] = [card(page, app.first), card(page, app.second)];
    await expect(one).toBeVisible();
    expect(await css(one, "backgroundColor", "borderTopWidth", "borderLeftWidth", "borderRightWidth", "borderBottomWidth", "boxShadow")).toEqual([NONE, "0px", "0px", "0px", "0px", "none"]);
    expect(await css(two, "backgroundColor", "borderTopWidth", "borderTopColor", "borderLeftWidth")).toEqual([NONE, "1px", await paint(page, "--line"), "0px"]);
    // The status has its dot and its whole name; the hours go to a new line where a narrow column has no room.
    for (const entry of [one, two]) {
      const status = entry.locator(".field-chip-status");
      expect(await status.evaluate((el) => [getComputedStyle(el, "::before").display === "none", el.scrollWidth > el.clientWidth]), "a dot, and a whole name").toEqual([false, false]);
    }
    await expect(two.locator(".row-due")).toContainText("14:00");
    // The type's icon and the ID lead the title, which can take two lines.
    await expect(two.locator(".week-board-type > .icon")).toBeVisible();
    await expect(two.locator(".week-board-title")).toHaveText(/^PP-2\s*Supplier call$/);
    const name = one.locator(".week-board-name"), line = parseFloat((await css(name, "lineHeight"))[0]);
    expect((await name.boundingBox()).height / line, "two lines, no more").toBeCloseTo(2, 1);
  });
});

test("a card names its type, unless the project turned types off", async ({ page }) => {
  await open(page);
  const type = card(page, app.second).locator(".week-board-type");
  await expect(type).toHaveAttribute("aria-label", "Bug");
  await expect(type.locator(".icon")).toBeVisible();
  const { project } = await app.store.snapshot(app.project.id);
  const saved = await app.store.updateProject(project.id, { revision: project.revision, schema: { ...project.schema, off: ["type"] } });
  await page.reload();
  await expect(card(page, app.second)).toBeVisible();
  await expect(type).toBeHidden();
  await app.store.updateProject(project.id, { revision: saved.revision, schema: { ...project.schema, off: [] } });
});

test("the copy of a card that a person drags has a box, with one border colour @gate", async ({ page }) => {
  await open(page);
  const at = await card(page, app.first).locator(".week-board-title").boundingBox(), copy = page.locator(".calendar-drag-preview > .week-board-card");
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 12, at.y + at.height / 2 + 6, { steps: 4 });
  const line = await paint(page, "--line");
  expect(await css(copy, "borderTopWidth", "borderLeftWidth", "borderTopColor", "borderLeftColor", "paddingLeft", "paddingBottom")).toEqual(["1px", "1px", line, line, "8px", "6px"]);
  expect(await css(copy, "backgroundColor")).toEqual([await paint(page, "--surface")]);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});
