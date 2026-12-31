// Owner request, 30 December 2026 (direction 4 of the UI review): a Kanban column is a heading with a
// line in the colour of its status, and its cards are entries on the page with a line between two.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HF" });
  const cards = [];
  for (const [title, status, assignee, due] of [["Confirm the two headline acts", "in-progress", "Mara", "2028-05-28"], ["Write the flow plan", "in-progress", "", "2027-01-01"], ["Site walk", "todo", "Mara", "2026-12-28"]])
    cards.push(await store.createTask(project.id, { title, status, priority: "high", due, assignee }));
  return { project, cards };
});
const NONE = "rgba(0, 0, 0, 0)";
const open = async (page) => {
  await page.goto(`${app.base}/#project/${app.project.id}/kanban`);
  await page.locator(".kanban-card").first().waitFor();
};
// What a CSS colour computes to on this page.
const colour = (page, value) => page.evaluate((value) => {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.backgroundColor = value;
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return computed;
}, value);
const box = (locator) => locator.evaluateAll((els) => els.map((el) => {
  const cs = getComputedStyle(el);
  return { fill: cs.backgroundColor, sides: [cs.borderLeftWidth, cs.borderRightWidth, cs.borderBottomWidth], top: cs.borderTopWidth, radius: cs.borderTopLeftRadius, shadow: cs.boxShadow };
}));
async function showsWhole(page) {
  for (const part of [".field-chip-status", ".row-due > .due"]) {
    const texts = page.locator(`.kanban-card ${part}`);
    await expect(texts).toHaveCount(3);
    expect(await texts.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => `${el.textContent.trim()}: ${el.scrollWidth} in ${el.clientWidth}`)), part).toEqual([]);
  }
}
const plain = (top) => ({ fill: NONE, sides: ["0px", "0px", "0px"], top, radius: "0px", shadow: "none" });

onDevices(["ipad-portrait"], () => test("a status name and a date show whole on a Kanban card in portrait @gate", async ({ page }) => {
  await open(page);
  await showsWhole(page);
}));

onDevices(["desktop", "ipad", "phone"], () => {
  test("a column is a heading with a line in its status's colour, and its cards are entries @gate", async ({ page }) => {
    await open(page);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => window.PencilsAppearance.write({ look: "default", theme }), theme);
      const column = page.locator('.kanban-column[data-drop-status="in-progress"]'), heading = column.locator(".column-header");
      expect(await box(column), theme).toEqual([plain("0px")]);
      expect(await box(column.locator(".kanban-card")), theme).toEqual([plain("0px"), plain("1px")]);
      const status = await heading.evaluate((el) => getComputedStyle(el).getPropertyValue("--task-field-color"));
      expect(status).not.toBe("");
      await expect(heading).toHaveCSS("border-bottom-width", "2px");
      await expect(heading).toHaveCSS("border-bottom-color", await colour(page, `color-mix(in srgb, ${status} 38%, var(--paper))`));
      await expect(heading, "cards scroll under it").toHaveCSS("background-color", await colour(page, "var(--paper)"));
    }
  });

  test("a status name and a date show whole on a Kanban card @gate", async ({ page, device }) => {
    await open(page);
    await showsWhole(page);
    if (device === "ipad") expect(await page.locator(".kanban").evaluate((el) => [...el.children].map((one) => one.getBoundingClientRect()).filter(({ left, right }) => left >= 0 && right <= innerWidth).length), "columns in view").toBe(4);
    const starts = await page.locator('.kanban-column[data-drop-status="in-progress"] .row-priority').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(starts[1], "the marks of two cards line up").toBe(starts[0]);
  });

  // Owner request, 31 December 2026: the text touched the edges of the card.
  test("all content of a card, and the heading of its column, has 12px at the left and at the right @gate", async ({ page }) => {
    await open(page);
    const column = page.locator('.kanban-column[data-drop-status="in-progress"]');
    const edges = await column.evaluate((el) => {
      const { left, right } = el.getBoundingClientRect(), one = (s, side) => el.querySelector(s).getBoundingClientRect()[side];
      return { icon: one(".kanban-card .task-type", "left") - left, fields: one(".kanban-card .card-bottom", "left") - left, dot: one(".column-header > .status-dot", "left") - left, title: right - one(".kanban-card .task-title", "right"), date: right - one(".kanban-card .card-bottom", "right") };
    });
    for (const [part, space] of Object.entries(edges)) expect(Math.abs(space - 12), `${part}: ${space}`).toBeLessThanOrEqual(1);
  });

  test("swimlanes have the same headings and entries, with a line between two lanes @gate", async ({ page }) => {
    await open(page);
    await (await reveal(page.locator("#kanban-group"))).selectOption("assignee");
    await expect(page.locator(".kanban-lane")).toHaveCount(2);
    for (const look of await box(page.locator(".kanban-lane-row > .kanban-column"))) expect(look).toEqual(plain("0px"));
    for (const look of await box(page.locator(".kanban-lane .kanban-card"))) expect(look).toEqual(plain("0px"));
    const headings = page.locator(".kanban-lanes-header > .column-header");
    await expect(headings).toHaveCount(5);
    expect(await headings.evaluateAll((els) => els.map((el) => [getComputedStyle(el).borderBottomWidth, getComputedStyle(el).borderTopWidth, getComputedStyle(el).backgroundColor]))).toEqual(Array(5).fill(["2px", "0px", await colour(page, "var(--paper)")]));
    await expect(page.locator(".kanban-lane").nth(1)).toHaveCSS("border-top-width", "1px");
    // The lane names the assignee, so the status is first in the row: its dot starts below the card's icon.
    const inset = await page.locator(".kanban-lane .kanban-card").first().evaluate((el) => {
      const chip = el.querySelector(".field-chip-status");
      return chip.getBoundingClientRect().left + parseFloat(getComputedStyle(chip).paddingLeft) - el.querySelector(".task-type").getBoundingClientRect().left;
    });
    expect(inset).toBeGreaterThanOrEqual(0);
    expect(inset).toBeLessThan(5);
  });
});

test("the copy of a dragged card has a box, and the first card left in the column has no line above it", async ({ page }) => {
  await open(page);
  const [one, two] = app.cards.map(({ id }) => page.locator(`.kanban-card[data-drag-task="${id}"]`).first());
  const from = await one.boundingBox();
  await page.mouse.move(from.x + 40, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 40, { steps: 4 });
  await expect(page.locator(".kanban-drag-source")).toHaveCount(1);
  await expect(two).toHaveCSS("border-top-width", "0px");
  await page.mouse.up();
  await expect(page.locator(".kanban-drag-source")).toHaveCount(0);
  await expect(two).toHaveCSS("border-top-width", "1px");
});
