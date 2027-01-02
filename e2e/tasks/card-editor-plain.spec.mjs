// Owner request, 30 December 2026 (F0.24-23): the card editor looks like the preview of the interface
// review. Its header holds the type, the ID and the star; the title has a line of its own; each field is
// a plain value, beside its name since F0.24-74; the description is one box; and the card's row shows which card is open.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { expectFieldRows, openDates } from "../helpers/card-fields.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Plain editor", key: "PLAIN" });
  await store.createDocument(project.id, { title: "Programme outline", body: "Slots" });
  const card = await store.createTask(project.id, { title: "Confirm the two headline acts for the opening night", body: "See [[Programme outline]] for the slots.", assignee: "George", status: "in-progress", priority: "high", start: "2026-12-26", due: "2026-12-31" });
  const other = await store.createTask(project.id, { title: "Collect artist riders", status: "todo" });
  return { project, card, other };
});
const form = (page) => page.locator("#task-form");
async function open(page, card = app.card) {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await expect(form(page)).toBeVisible();
}
const box = (locator) => locator.boundingBox();
const middle = (b) => b.y + b.height / 2;
// The value of a colour token, as the browser computes it.
const token = (page, name) => page.evaluate((name) => {
  const el = document.body.appendChild(Object.assign(document.createElement("span"), { style: `background: var(${name})` }));
  const value = getComputedStyle(el).backgroundColor;
  el.remove();
  return value;
}, name);

onDevices(["desktop", "ipad", "phone"], (device) => {
  test("the type, the ID and the star share a line above the title, which has its own @gate", async ({ page, device }) => {
    await open(page);
    const parts = [];
    for (const selector of ['[data-task-picker="type"]', ".task-key", "[data-bookmark]"]) parts.push(await box(form(page).locator(selector)));
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i].x).toBeGreaterThanOrEqual(parts[i - 1].x + parts[i - 1].width);
      expect(Math.abs(middle(parts[i]) - middle(parts[0]))).toBeLessThanOrEqual(2);
    }
    const title = form(page).locator('[name="title"]'), t = await box(title), close = await box(form(page).locator('[data-action="dialog-close"]'));
    expect(t.y, "the title is below them").toBeGreaterThanOrEqual(Math.max(...parts.map((p) => p.y + p.height)));
    expect(t.x + t.width, "as wide as the editor").toBeGreaterThanOrEqual(close.x + close.width - 2);
    await expect(title).toHaveCSS("font-weight", "600");
    await expect(title).toHaveCSS("font-size", device === "desktop" ? "20px" : "18px");
    if (device === "desktop") expect(Math.abs(middle(close) - middle(parts[0])), "on the header's one line with Close").toBeLessThanOrEqual(2);
  });

  test("each field is a plain value beside its name @gate", async ({ page }) => {
    await open(page);
    for (const [name, value] of [["Assignee", ".task-assignee-choice"], ["Status", 'select[name="status"]'], ["Priority", '[data-task-picker="priority"] .task-picker-trigger'], ["Dates", "[data-task-dates-open]"]]) {
      const label = form(page).locator(".task-metadata .field-name", { hasText: name });
      await expect(label).toBeVisible();
      expect(await form(page).locator(value).evaluate((el) => { const s = getComputedStyle(el); return s.borderTopWidth === "0px" || s.borderTopColor === "rgba(0, 0, 0, 0)"; }), `${name} has no border`).toBe(true);
    }
    await expectFieldRows(page, ["Assignee", "Status", "Priority", "Dates", "Tags"]);
    await expect(form(page).locator('[data-task-picker="priority"] [data-picker-label]'), "the priority says its name").toHaveText("High");
    await expect(form(page).locator('[data-task-picker="priority"] [data-picker-label]')).toBeVisible();
    // All day is on, in the colour of each other switch.
    await expect((await openDates(page)).locator("[data-task-allday]")).toHaveCSS("background-color", await token(page, "--green"));
  });

  // Owner request (F0.23-17): the status does not take the whole row. It is as wide as its menu (F0.24-81).
  if (device !== "phone") test("the status is as wide as its menu, and not the whole row @gate", async ({ page }) => {
    await open(page);
    const fields = form(page).locator(".task-fields"), status = fields.locator('select[name="status"]'), width = async (locator) => Math.round((await box(locator)).width);
    await status.click();
    expect(await width(status)).toBe(await width(page.locator(".select-menu")));
    expect(await width(status)).toBeLessThan(await width(fields) / 2);
  });

  test("the description's text and tools share one box, and a link stays in its sentence @gate", async ({ page }) => {
    await open(page);
    const tools = await box(form(page).locator(".task-description > .task-rich-tools")), text = form(page).locator(".task-description :is(.inline-rich, .inline-preview):visible").first(), t = await box(text);
    expect(Math.abs(t.y + t.height - tools.y), "no gap between them").toBeLessThanOrEqual(1);
    expect(Math.abs(tools.x - t.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(tools.width - t.width)).toBeLessThanOrEqual(1);
    await expect(text).toHaveCSS("border-top-width", "0px");
    const link = text.locator(".text-link");
    await expect(link).toHaveText("Programme outline");
    const [size, own] = await link.evaluate((el) => [getComputedStyle(el.parentElement).fontSize, getComputedStyle(el).fontSize]);
    expect(own, "in the sentence's size").toBe(size);
    expect(await text.locator("p").first().evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round((r.top + r.bottom) / 2 / 6))).size;
    }), "on the sentence's line").toBe(1);
  });
});

test("the open card's row has the selected look until the editor closes @gate", async ({ page }) => {
  await open(page);
  const row = (card) => page.locator(`.task-row[data-card="${card.id}"]`), selected = await token(page, "--selected");
  await expect(row(app.card)).toHaveCSS("background-color", selected);
  await expect(row(app.other)).not.toHaveCSS("background-color", selected);
  // Another card from the list takes it over, also after the list is drawn again.
  await row(app.other).locator('[data-action="task-open"]').first().click();
  await expect(form(page)).toHaveAttribute("data-id", app.other.id);
  await expect(row(app.other)).toHaveCSS("background-color", selected);
  await expect(row(app.card)).not.toHaveCSS("background-color", selected);
  await form(page).locator('[name="title"]').fill("Collect the artist riders");
  await expect(row(app.other).locator('[name="title"], .task-title').first()).toHaveValue("Collect the artist riders");
  await expect(row(app.other)).toHaveCSS("background-color", selected);
  await form(page).locator('[data-action="dialog-close"]').click();
  await expect(form(page)).toBeHidden();
  await expect(row(app.other)).not.toHaveCSS("background-color", selected);
});

test("the section tabs have no frame @gate", async ({ page }) => {
  await open(page);
  await expect(form(page).locator(".task-section-tabs")).toHaveCSS("box-shadow", "none");
  const chosen = form(page).locator('.task-section-tabs [aria-selected="true"]'), selected = await token(page, "--selected");
  await expect(chosen).toHaveCSS("background-color", selected);
  await chosen.hover();
  await expect(chosen, "also with the pointer on it").toHaveCSS("background-color", selected);
});
