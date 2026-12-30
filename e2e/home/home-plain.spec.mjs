// Owner request, 30 December 2026 (direction 4 of the UI review): Home starts with the date, a panel
// is a heading with a line, and the cards of a Card list are rows with their marks.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { axeViolations } from "../helpers/documents.mjs";

const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return new Intl.DateTimeFormat("en-CA").format(d); };
const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HF" });
  const make = (title, offset, fields = {}) => store.createTask(project.id, { title, due: day(offset), status: "in-progress", priority: "high", ...fields });
  await make("The gate map shows the old entrance", 1, { type: "bug", status: "todo" });
  for (let i = 0; i < 12; i++) await make(`Supplier call ${i + 1}`, 2);
  return { project };
});
const NONE = "rgba(0, 0, 0, 0)";
const panel = (page, type) => page.locator(`.home-panel[data-type="${type}"]`);
const open = async (page) => {
  await page.goto(app.base);
  await expect(panel(page, "tasks").locator(".home-task")).toHaveCount(13);
};
const colour = (page, value) => page.evaluate((value) => {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.backgroundColor = value;
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return computed;
}, value);
const today = (page) => page.evaluate(() => new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }));

onDevices(["desktop", "ipad", "phone"], () => {
  test("Home starts with the date, and a panel is a heading with a line on the page @gate", async ({ page, device }) => {
    await open(page);
    const date = page.getByRole("heading", { level: 1 });
    await expect(date).toHaveText(await today(page));
    await expect(date).toHaveCSS("font-size", device === "phone" ? "22px" : "28px");
    const bottom = await date.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(await page.locator(".home-panel").first().evaluate((el) => el.getBoundingClientRect().top), "the panels start below it").toBeGreaterThanOrEqual(bottom);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => window.PencilsAppearance.write({ look: "default", theme }), theme);
      expect(await page.locator(".home-panel, .home .project-card").evaluateAll((els) => els.map((el) => { const cs = getComputedStyle(el); return [cs.backgroundColor, cs.borderTopWidth, cs.boxShadow].join(" "); })), theme)
        .toEqual(Array(6).fill(`${NONE} 0px none`));
      const heads = page.locator(".home-panel-head");
      for (let i = 0; i < 5; i++) {
        await expect(heads.nth(i)).toHaveCSS("border-bottom-width", "2px");
        await expect(heads.nth(i)).toHaveCSS("border-bottom-color", await colour(page, "var(--rule)"));
      }
      expect(await axeViolations(page, ".home"), theme).toEqual([]);
    }
  });

  test("a card on Home is a row with its icon, status, priority and date, and a line below it @gate", async ({ page }) => {
    await open(page);
    const list = panel(page, "tasks"), rows = list.locator(".home-task"), first = rows.first();
    const count = list.locator(".home-panel-head .home-count");
    await expect(count, "the count is beside the name").toHaveText("13 cards · Harbour");
    await expect(count, "and can be read when the panel has no room for it").toHaveAttribute("title", "13 cards · Harbour");
    await expect(first.locator(".home-task-title")).toHaveText("The gate map shows the old entrance");
    await expect(first.locator(".home-task-status")).toHaveText("To do");
    await expect(first.locator(".home-task-priority")).toHaveAttribute("aria-label", "Priority: High");
    await expect(first.getByRole("img", { name: "Bug" })).toBeVisible();
    await expect(rows.nth(1)).toHaveCSS("border-top-width", "1px");
    // The marks of all rows start at the same places, so the eye goes down one line.
    for (const part of [".home-task-title", ".home-task-status", ".home-task-priority", ".home-task-due"])
      expect(new Set(await list.locator(part).evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)))).size, part).toBe(1);
    const cut = await rows.evaluateAll((els) => els.flatMap((el) => [...el.querySelectorAll(".home-task-status, .home-task-due")].filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent)));
    expect(cut, "the status and the date are whole").toEqual([]);
  });
});

onDevices(["ipad-portrait"], () => test("in a narrow panel the status stays whole and nothing scrolls sideways", async ({ page }) => {
  await open(page);
  const saved = await page.evaluate(async () => (await (await fetch("/api/home")).json()).panels);
  const put = (panels) => page.evaluate((panels) => fetch("/api/home", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ panels }) }), panels);
  for (const w of [4, 2]) {
    await put([{ id: "t", type: "tasks", x: 0, y: 0, w, h: 12, settings: { due: "next7" } }]);
    await page.reload();
    const body = panel(page, "tasks").locator(".home-panel-body"), status = body.locator(".home-task-status").nth(1);
    await expect(status).toHaveText("In progress");
    expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth), `${w} columns: sideways`).toBe(0);
    if (w === 4) expect(await body.locator(".home-task-status").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length), "each status is whole").toBe(0);
  }
  await put(saved);
}));

test("a long status name of the project is whole in a wide row", async ({ page }) => {
  const project = await app.store.createProject({ title: "Long names", key: "LN" });
  const { revision, schema } = (await app.store.snapshot(project.id)).project;
  await app.store.updateProject(project.id, { revision, schema: { ...schema, status_labels: { todo: "Waits for the supplier" } } });
  await app.store.createTask(project.id, { title: "Order the lights", due: day(1), status: "todo" });
  await page.goto(`${app.base}/#project/${project.id}/list`);
  await expect(page.locator(".task-row")).toHaveCount(1);
  await page.goto(app.base);
  const status = panel(page, "tasks").locator(".home-task-status");
  await expect(status).toHaveText("Waits for the supplier");
  expect(await status.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  // The longest name that a project can have leaves the card's name its room.
  const again = (await app.store.snapshot(project.id)).project;
  await app.store.updateProject(project.id, { revision: again.revision, schema: { ...again.schema, status_labels: { todo: "Waits ".repeat(16).trim() } } });
  await page.setViewportSize({ width: 720, height: 800 });
  await page.reload();
  await expect(status).toHaveText(/^(Waits ?){16}$/);
  const row = panel(page, "tasks").locator(".home-task", { hasText: "Order the lights" }), title = row.locator(".home-task-title");
  expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth), "the card's name is whole").toBeLessThanOrEqual(0);
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth), "nothing goes past the row").toBeLessThanOrEqual(0);
});

onDevices(["phone"], () => test("on a phone a panel is as high as its content", async ({ page }) => {
  await open(page);
  const empty = panel(page, "bookmarks");
  await expect(empty.locator(".field-hint")).toBeVisible();
  expect(await empty.evaluate((el) => el.getBoundingClientRect().height), "one line of text needs no empty space below it").toBeLessThan(110);
}));

test("the date on an open Home changes at midnight", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-30T23:58:00Z") });
  await page.goto(app.base);
  const date = page.getByRole("heading", { level: 1 });
  await expect(date).toHaveText("Wednesday 30 December");
  await page.clock.runFor(180_000);
  await expect(date).toHaveText("Thursday 31 December");
});
