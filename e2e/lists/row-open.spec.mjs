// Owner report, 2 January 2027 (F0.25-35): with the card IDs hidden, no click on a List row opened the card. The ID and
// the type icon open it, so a row had nothing that opens the card when the project also has no Type field. Such a row has
// the open button of Table. The title stays a field that a click edits.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const make = async (title, key, off) => {
    const project = await store.createProject({ title, key, schema: { off } });
    const shed = await store.createTask(project.id, { title: "Paint the shed", due: "2026-11-04" });
    await store.createTask(project.id, { title: "Buy the paint", parent: shed.id });
    return { id: project.id, shed };
  };
  return { typed: await make("With types", "WT", []), plain: await make("Without types", "NT", ["type"]) };
});
const VIEWS = ["list", "tree"];
async function open(page, project, view, ids) {
  await page.addInitScript((shown) => { if (localStorage.getItem("pencils:card-ids") === null) localStorage.setItem("pencils:card-ids", shown); }, String(ids));
  await page.goto(`${app.base}/#project/${project.id}/${view}`);
  const row = page.locator(`.task-row${view === "tree" ? ".tree-row" : ":not(.tree-row)"}[data-card="${project.shed.id}"]`); // not the row of the view before
  await expect(row).toBeVisible();
  return row;
}
const button = (row) => row.getByRole("button", { name: "Open Paint the shed", exact: true });
// The class of each control of the row that opens the card and that a person can see.
const openers = (row) => row.locator('[data-action="task-open"]').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => el.classList[0]));

onDevices(["desktop", "ipad", "ipad-portrait", "narrow"], () => {
  for (const view of VIEWS) test(`without types and IDs, a ${view} row has a button that opens the card, and its title stays a field`, async ({ page, device }) => {
    const row = await open(page, app.plain, view, false), press = (el) => (device.hasTouch ? el.tap() : el.click());
    expect(await openers(row)).toEqual(["row-open"]);
    const [box, title] = [await button(row).boundingBox(), await row.locator("input.task-title").boundingBox()];
    const least = device.hasTouch ? 44 : 24;
    expect((await button(row).locator(".icon").boundingBox()).width, "the icon of Table's open button").toBe(13);
    expect(Math.min(box.width, box.height), "the size of its target").toBeGreaterThanOrEqual(least);
    expect(box.x + box.width, "it is before the title").toBeLessThanOrEqual(title.x + 1);
    expect(Math.abs(box.y + box.height / 2 - title.y - title.height / 2), "it is on the line of the title").toBeLessThanOrEqual(1);
    await press(row.locator("input.task-title"));
    await expect(row.locator("input.task-title")).toBeFocused();
    await expect(page.locator("#task-form")).toHaveCount(0);
    await press(button(row));
    await expect(page.locator("#task-form")).toHaveAttribute("data-id", app.plain.shed.id);
  });
});

for (const view of VIEWS) test(`where the fields of a ${view} row have a second line, the button is on the line of the title`, async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  const row = await open(page, app.plain, view, false), box = (el) => el.boundingBox();
  const [opener, title, fields] = [await box(button(row)), await box(row.locator("input.task-title")), await box(row.locator(".row-fields"))];
  expect(opener.x + opener.width).toBeLessThanOrEqual(title.x + 1);
  expect(Math.abs(opener.y + opener.height / 2 - title.y - title.height / 2)).toBeLessThanOrEqual(1);
  expect(fields.y, "the fields are below").toBeGreaterThanOrEqual(title.y + title.height - 1);
});

for (const view of VIEWS) test(`in ${view}, the keyboard opens the card, and the focus comes back to the button`, async ({ page }) => {
  const row = await open(page, app.plain, view, false);
  await row.locator(".task-reorder-handle").focus();
  await page.keyboard.press("Tab");
  await expect(button(row)).toBeFocused();
  expect(await button(row).evaluate((el) => getComputedStyle(el).outlineStyle), "it has a ring").not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(page.locator("#task-form")).toHaveAttribute("data-id", app.plain.shed.id);
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-form")).toHaveCount(0);
  await expect(button(row)).toBeFocused();
});

// As with IDs: a card that leaves the list gives the focus to the button of a row that stays.
for (const [what, leave] of [
  ["the last card is archived in its editor", async (page, row) => {
    await button(row).click();
    await page.locator('#task-form [data-feature="task-archive"]').click();
  }],
  ["a filter takes the row of a new status away", async (page, row) => {
    await page.locator('[data-board-menu="filters"] > summary').click();
    await page.locator("#filter-status").selectOption("todo");
    await page.keyboard.press("Escape");
    const status = row.getByRole("combobox", { name: "Status for Paint the shed" });
    await status.focus();
    await status.selectOption("done");
  }],
]) test(`after ${what}, the focus is on an open button`, async ({ page }) => {
  const { id } = await app.store.createProject({ title: "Leaves", schema: { off: ["type"] } });
  await app.store.createTask(id, { title: "Sharpen the saw" });
  const shed = await app.store.createTask(id, { title: "Paint the shed" });
  const row = await open(page, { id, shed }, "list", false);
  await leave(page, row);
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open Sharpen the saw", exact: true })).toBeFocused();
});

test("the IDs button takes the open button away and brings it back", async ({ page }) => {
  const row = await open(page, app.plain, "list", false), ids = page.locator("[data-card-ids]");
  await expect(button(row)).toBeVisible();
  await ids.click();
  await expect(row.locator(".row-open")).toHaveCount(0);
  expect(await openers(row)).toEqual(["task-id"]);
  await ids.click();
  await expect(button(row)).toBeVisible();
});

test("a row that has its type icon or its ID gets no second button", async ({ page }) => {
  for (const view of VIEWS) expect(await openers(await open(page, app.typed, view, false)), view).toEqual(["task-type"]);
  await page.evaluate(() => localStorage.setItem("pencils:card-ids", "true"));
  await page.reload();
  for (const view of VIEWS) {
    expect(await openers(await open(page, app.typed, view, true)), view).toEqual(["task-type", "task-id"]);
    expect(await openers(await open(page, app.plain, view, true)), view).toEqual(["task-id"]);
  }
});

onDevices(["phone"], () => {
  for (const view of VIEWS) test(`on a phone the line of a ${view} card opens it, with no more buttons`, async ({ page }) => {
    const row = await open(page, app.plain, view, false);
    expect(await openers(row)).toEqual(["phone-task-open"]);
    await row.locator(".phone-task-title").tap();
    await expect(page.locator("#task-form")).toHaveAttribute("data-id", app.plain.shed.id);
  });
});
