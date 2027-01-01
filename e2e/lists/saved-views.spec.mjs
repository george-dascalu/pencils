// Saved views (F0.24-59): one view over the cards of several projects, its data sources. Each card keeps the rules of its own project,
// and each change goes there.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const savedView = (app, store, title, dataSources, rest = {}) => store.createProject({ title, saved_view: { data_sources: dataSources, new_cards: dataSources[0]?.project || null }, ...rest });
const app = useApp(async (store) => {
  const village = await store.createOrganisation({ title: "Village", people: [{ id: "person-zoe", name: "Zoe" }] });
  const garden = await store.createProject({ title: "Garden", key: "GAR", color: "#5b8c5a" });
  const house = await store.createProject({ title: "House", key: "HOU", color: "#b0653a", organisation: village.id, people: ["person-zoe"], schema: { statuses: ["idea", "todo", "built"], types: ["task", "room"], done: ["built"], fields: [] } });
  const cards = {
    dig: await store.createTask(garden.id, { title: "Dig the bed", status: "todo", order: 1 }),
    beans: await store.createTask(garden.id, { title: "Plant the beans", status: "in-progress" }),
    seeds: await store.createTask(garden.id, { title: "Order seeds", status: "done" }),
    kitchen: await store.createTask(house.id, { title: "Kitchen", status: "idea", type: "room" }),
    paint: await store.createTask(house.id, { title: "Paint the wall", status: "todo", assignee: "Zoe" }),
  };
  const week = await savedView(app, store, "My week", [{ project: garden.id, show: "open" }, { project: house.id, show: "all" }]);
  return { garden, house, cards, week };
});
const stored = async (project, title) => (await app.store.snapshot(project.id)).tasks.find((card) => card.title === title);
const open = (page, view) => page.goto(`${app.base}/#project/${app.week.id}/${view}`);
const row = (page, title) => page.locator(".task-row", { has: page.locator(`[data-row-field="title"][value="${title}"]`) });
const newCard = async (page) => {
  await page.locator(".new-menu > summary:visible").first().click();
  await page.locator('[data-action="task-new"]:visible').first().click();
  await expect(page.locator(".task-dialog")).toBeVisible();
};

test("a person makes a saved view from the sidebar, and it shows the open cards of the projects that they choose", async ({ page }) => {
  await page.goto(app.base);
  await page.locator(".mobile-menu").first().click();
  await page.getByRole("button", { name: "New view" }).click();
  const form = page.locator("#saved-view-form");
  await form.getByLabel("View name").fill("Weekend");
  await form.getByRole("button", { name: "Create view" }).click();
  await expect(form.getByRole("alert")).toHaveText("Choose one project or more.");
  await form.getByLabel("Garden").selectOption("open");
  await form.getByLabel("House").selectOption("all");
  await form.getByRole("button", { name: "Create view" }).click();
  await expect(page.locator(".task-row")).toHaveCount(4);
  await expect(row(page, "Order seeds")).toHaveCount(0);
  await expect(page.locator(".tabs").getByRole("button", { name: /Documents|Boards/ })).toHaveCount(0);
  await page.locator(".mobile-menu").first().click();
  await expect(page.locator("#saved-view-select option:checked")).toHaveText("Weekend");
  await expect(page.locator("#project-select option", { hasText: "Weekend" })).toHaveCount(0);
});

test("a row offers the statuses and the people of the card's own project, and the change goes there", async ({ page }) => {
  await open(page, "list");
  const paint = row(page, "Paint the wall"), status = paint.locator('[data-row-field="status"]');
  await expect(status.locator("option")).toHaveText(["Idea", "To do", "Built"]);
  expect(await paint.locator('[data-row-field="assignee"] option').allTextContents()).toEqual(expect.arrayContaining(["Zoe"]));
  expect(await row(page, "Dig the bed").locator('[data-row-field="assignee"] option').allTextContents()).not.toContain("Zoe");
  await status.selectOption("built");
  await expect.poll(async () => (await stored(app.house, "Paint the wall")).status).toBe("built");
  await status.selectOption("todo");
  await expect.poll(async () => (await stored(app.house, "Paint the wall")).status).toBe("todo");
});

test("a card opens with its project, and its edits and its history are those of that project", async ({ page }) => {
  await open(page, "list");
  await row(page, "Kitchen").locator(".task-type").click();
  const card = page.locator(".task-dialog");
  await expect(card.locator(".task-project")).toHaveText("House");
  await card.locator('[name="title"]').fill("Large kitchen");
  await expect.poll(async () => (await stored(app.house, "Large kitchen"))?.status).toBe("idea");
  await card.getByRole("button", { name: "Relationships" }).or(card.getByRole("tab", { name: "Relationships" })).click();
  await card.locator('[name="title"]').fill("Kitchen");
  await expect.poll(async () => !!(await stored(app.house, "Kitchen"))).toBe(true);
  await card.locator(".task-project").click();
  await expect(page).toHaveURL(new RegExp(`project/${app.house.id}`));
});

test("a new card goes to the project that the person chooses, with its statuses", async ({ page }) => {
  await open(page, "list");
  await newCard(page);
  const card = page.locator(".task-dialog"), project = card.getByLabel("Project", { exact: true });
  await expect(project.locator("option:checked")).toHaveText("Garden");
  await card.locator('[name="title"]').fill("Fix the roof");
  await project.selectOption({ label: "House" });
  await expect(card.locator('[name="title"]')).toHaveValue("Fix the roof");
  expect(await card.locator('[name="status"] option').allTextContents()).toEqual(["Idea", "To do", "Built"]);
  await card.getByRole("button", { name: "Create card" }).click();
  await expect(row(page, "Fix the roof").locator(".task-id").first()).toHaveText(/^HOU-/);
  expect((await stored(app.house, "Fix the roof")).status).toBe("todo");
});

test("Kanban refuses a column that the card's project does not have, and a move keeps the order of the project", async ({ page }) => {
  await open(page, "kanban");
  const dig = page.locator(".kanban-card", { hasText: "Dig the bed" }), column = (name) => page.locator(`.kanban-column[aria-label="${name}"]`);
  const grip = { sourcePosition: { x: 100, y: 14 } };
  await dig.dragTo(column("Idea"), grip);
  await expect(column("To do").locator(".kanban-card", { hasText: "Dig the bed" })).toBeVisible();
  await dig.dragTo(column("In progress"), grip);
  await expect.poll(async () => (await stored(app.garden, "Dig the bed")).status).toBe("in-progress");
  expect((await stored(app.garden, "Dig the bed")).order).toBe(1);
  await page.getByLabel("Kanban swimlanes").selectOption("project");
  await expect(page.locator(".kanban-lane-heading")).toHaveText([/Garden/, /House/]);
  await page.getByLabel("Kanban swimlanes").selectOption("none");
});

test("the Table has a Project column, and a saved view can filter and group by project", async ({ page }) => {
  await open(page, "table");
  await expect(page.locator('th[data-column-key="project"]')).toBeVisible();
  await expect(page.locator("tbody tr", { hasText: "HOU-" }).first()).toContainText("House");
  await open(page, "list");
  await page.locator('[data-board-menu="filters"] > summary').click();
  await page.getByLabel("Filter by project").selectOption({ label: "Garden" });
  await expect(row(page, "Kitchen")).toHaveCount(0);
  await expect(row(page, "Plant the beans")).toBeVisible();
  await page.getByRole("button", { name: "Remove Project: Garden filter" }).click();
  await expect(row(page, "Kitchen")).toBeVisible();
  await page.locator("#group-by").evaluate((select) => { select.value = "project"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await expect(page.locator(".list-group > h2")).toHaveText([/Garden/, /House/]);
});

test("the settings of a saved view change its data sources, and it has no settings of a workflow", async ({ page }) => {
  const own = await savedView(app, app.store, "Only the garden", [{ project: app.garden.id, show: "open" }]);
  await page.goto(`${app.base}/#project/${own.id}/settings/data-sources`);
  await expect(page.locator(".settings-navigation a", { hasText: /^(Statuses|Card types|People|Tags|Connections)/ })).toHaveCount(0);
  await page.getByLabel("House").selectOption("all");
  await expect.poll(async () => (await app.store.read(app.store.file(own.id, "project"))).data.saved_view.data_sources).toEqual([{ project: app.garden.id, show: "open" }, { project: app.house.id, show: "all" }]);
  await expect(page.getByLabel("New cards go to").locator("option")).toHaveText(["Garden", "House"]);
});

onDevices(["phone", "ipad-portrait"], () => {
  test("a saved view fits a touch screen: its form, its list and the sidebar", async ({ page, device }) => {
    await open(page, "list");
    await expect(row(page, "Plant the beans")).toBeVisible();
    await page.locator(".mobile-menu:visible").first().click();
    await page.getByRole("button", { name: "New view" }).click();
    const form = page.locator("#saved-view-form"), box = await form.getByLabel("Garden").boundingBox(), name = await form.locator(".data-source-row .setting-name").first().boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(box.y + box.height / 2 - (name.y + name.height / 2)), "one row: the name at the left, the choice at the right").toBeLessThan(8);
    expect(await page.locator(".saved-view-dialog .dialog-body").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`new-view-${device}.png`) });
  });
});
