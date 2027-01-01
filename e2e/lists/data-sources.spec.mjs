// The data sources of a project (F0.24-59, F0.24-66 to F0.24-68): a project shows the cards of other projects beside its own, and each
// view has its own choice of them. Each card keeps the rules of its own project, and each change goes there.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const village = await store.createOrganisation({ title: "Village", people: [{ id: "person-zoe", name: "Zoe" }] });
  const garden = await store.createProject({ title: "Garden", key: "GAR", color: "#5b8c5a" });
  const house = await store.createProject({ title: "House", key: "HOU", color: "#b0653a", organisation: village.id, people: ["person-zoe"], schema: { statuses: ["idea", "todo", "built"], types: ["task", "room"], done: ["built"], fields: [] } });
  const make = (project, rest) => store.createTask(project.id, rest);
  await make(garden, { title: "Dig the bed", status: "todo", order: 1 });
  await make(garden, { title: "Plant the beans", status: "in-progress" });
  await make(garden, { title: "Order seeds", status: "done" });
  await make(house, { title: "Kitchen", status: "idea", type: "room" });
  await make(house, { title: "Paint the wall", status: "todo", assignee: "Zoe" });
  const sources = [{ id: garden.id, show: "open" }, { id: house.id, show: "all" }];
  const week = await store.createProject({ title: "My week", key: "WEEK", data_sources: sources });
  await make(week, { title: "Call the plumber", status: "todo" });
  const choice = await store.createProject({ title: "Choice", key: "CHO", data_sources: sources });
  await make(choice, { title: "Buy paint", status: "todo" });
  return { garden, house, week, choice };
});
const stored = async (project, title) => (await app.store.snapshot(project.id)).tasks.find((card) => card.title === title);
const sourcesOf = async (project) => (await app.store.read(app.store.file(project.id, "project"))).data.data_sources;
const open = (page, view, project = app.week) => page.goto(`${app.base}/#project/${project.id}/${view}`);
const row = (page, title) => page.locator(".task-row", { has: page.locator(`[data-row-field="title"][value="${title}"]`) });
const newCard = async (page) => {
  await page.locator(".new-menu > summary:visible").first().click();
  await page.locator('[data-action="task-new"]:visible').first().click();
  await expect(page.locator(".task-dialog")).toBeVisible();
};
const menu = (page) => page.locator('[data-board-menu="data-sources"]');

test("a new project chooses its data sources, and it shows their cards beside its own", async ({ page }) => {
  await page.goto(app.base);
  await page.locator(".mobile-menu").first().click();
  await expect(page.locator(".sidebar .side-label")).toHaveText(["ORGANISATION", "PROJECTS"]);
  await page.getByRole("button", { name: "New project" }).first().click();
  const form = page.locator("#project-form"), next = form.locator('[type="submit"]');
  await form.getByLabel("Project name").fill("Weekend");
  await form.getByLabel("Project key").fill("WKND");
  await next.click();
  await expect(form).toHaveAttribute("data-step", "2");
  await expect(form.getByText("Cards of this project")).toBeVisible();
  await form.getByLabel("Garden").selectOption("open");
  await form.getByLabel("House").selectOption("all");
  await form.getByLabel("House").selectOption("open");
  await next.click();
  await form.getByRole("button", { name: /^Back/ }).click();
  await expect(form.getByLabel("House")).toHaveValue("open");
  await next.click();
  await next.click();
  await next.click();
  await expect(page.locator(".task-row")).toHaveCount(4);
  await expect(row(page, "Order seeds")).toHaveCount(0);
  const made = (await app.store.list()).projects.find((project) => project.title === "Weekend");
  expect(await sourcesOf(made)).toEqual([{ id: app.garden.id, show: "open" }, { id: app.house.id, show: "open" }]);
});

test("a row offers the statuses and the people of the card's own project, and the change goes there", async ({ page }) => {
  await open(page, "list");
  await expect(row(page, "Call the plumber")).toBeVisible();
  const paint = row(page, "Paint the wall"), status = paint.locator('[data-row-field="status"]');
  await expect(status.locator("option")).toHaveText(["Idea", "To do", "Built"]);
  expect(await paint.locator('[data-row-field="assignee"] option').allTextContents()).toEqual(expect.arrayContaining(["Zoe"]));
  for (const title of ["Dig the bed", "Call the plumber"]) expect(await row(page, title).locator('[data-row-field="assignee"] option').allTextContents()).not.toContain("Zoe");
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

test("a new card goes to the open project, or to the one that the person chooses, with its statuses", async ({ page }) => {
  await open(page, "list");
  await newCard(page);
  const card = page.locator(".task-dialog"), project = card.getByLabel("Project", { exact: true });
  await expect(project.locator("option")).toHaveText(["My week", "Garden", "House"]);
  await expect(project.locator("option:checked")).toHaveText("My week");
  await card.locator('[name="title"]').fill("Fix the roof");
  await project.selectOption({ label: "House" });
  await expect(card.locator('[name="title"]')).toHaveValue("Fix the roof");
  expect(await card.locator('[name="status"] option').allTextContents()).toEqual(["Idea", "To do", "Built"]);
  await card.getByRole("button", { name: "Create card" }).click();
  await expect(row(page, "Fix the roof").locator(".task-id").first()).toHaveText(/^HOU-/);
  expect((await stored(app.house, "Fix the roof")).status).toBe("todo");
  await newCard(page);
  await card.locator('[name="title"]').fill("Pay the plumber");
  await card.getByRole("button", { name: "Create card" }).click();
  await expect(row(page, "Pay the plumber").locator(".task-id").first()).toHaveText(/^WEEK-/);
});

// F0.24-79: the Project field is in the box of Assignee, Status and Priority, and went away with them.
for (const [where, schema] of [["the New card form", { create_off: ["assignee", "status", "priority", "dates", "tags"] }], ["its cards", { off: ["assignee", "status", "priority", "start", "due", "tags"] }]])
  test(`a project that leaves the fields out of ${where} keeps the Project field in the form`, async ({ page }) => {
    const bare = await app.store.createProject({ title: "Bare", key: schema.off ? "BAO" : "BAF", schema, data_sources: [{ id: app.garden.id, show: "open" }] });
    await open(page, "list", bare);
    await newCard(page);
    const card = page.locator(".task-dialog"), title = `Buy soil for ${where}`;
    for (const field of ["Assignee", "Status", "Priority"]) await expect(card.locator(".task-metadata").getByText(field, { exact: true }), field).toBeHidden();
    await card.locator('[name="title"]').fill(title);
    await expect(card.locator(".task-project-field")).toBeVisible();
    await card.getByLabel("Project", { exact: true }).selectOption({ label: "Garden" });
    await card.getByRole("button", { name: "Create card" }).click();
    await expect.poll(async () => !!(await stored(app.garden, title))).toBe(true);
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
  await expect(page.locator(".kanban-lane-heading")).toHaveText([/My week/, /Garden/, /House/]);
  await page.getByLabel("Kanban swimlanes").selectOption("none");
});

test("only a card of the open project can move by hand in the manual order", async ({ page }) => {
  await open(page, "table");
  const handle = (title) => page.locator("tbody tr", { has: page.locator(`[value="${title}"]`) }).locator(".task-reorder-handle");
  await expect(handle("Call the plumber")).toHaveCSS("visibility", "visible");
  await expect(handle("Kitchen")).toHaveCSS("visibility", "hidden");
});

test("the Table has a column for the data source, and List can filter and group by it", async ({ page }) => {
  await open(page, "table");
  await expect(page.locator('th[data-column-key="project"]')).toContainText("Data source");
  await expect(page.locator("tbody tr", { hasText: "HOU-" }).first()).toContainText("House");
  await open(page, "list");
  await page.locator('[data-board-menu="filters"] > summary').click();
  await page.getByLabel("Filter by data source").selectOption({ label: "Garden" });
  await expect(row(page, "Kitchen")).toHaveCount(0);
  await expect(row(page, "Plant the beans")).toBeVisible();
  await page.getByRole("button", { name: "Remove Data source: Garden filter" }).click();
  await expect(row(page, "Kitchen")).toBeVisible();
  await page.locator("#group-by").evaluate((select) => { select.value = "project"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await expect(page.locator(".list-group > h2")).toHaveText([/My week/, /Garden/, /House/]);
});

test("each view keeps its own choice of the data sources", async ({ page }) => {
  await open(page, "kanban", app.choice);
  const card = (title) => page.locator(".kanban-card", { hasText: title });
  await expect(card("Kitchen")).toBeVisible();
  await menu(page).locator("summary").click();
  await expect(menu(page)).toContainText("Data sources in Kanban");
  await expect(menu(page).getByRole("switch")).toHaveCount(3);
  const lefts = await menu(page).locator(".source-menu-title, .field-hint, .source-switch").evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)));
  expect(new Set(lefts).size, "the title, the note and the rows start at one edge").toBe(1);
  await menu(page).getByRole("switch", { name: "House" }).click();
  // The menu stays open for the next switch, and the columns of House go with its cards.
  await expect(card("Kitchen")).toHaveCount(0);
  await expect(page.locator('.kanban-column[aria-label="Idea"]')).toHaveCount(0);
  await expect(menu(page).getByRole("switch", { name: "House" })).toBeFocused();
  await menu(page).getByRole("switch", { name: "Cards of this project" }).click();
  await expect(card("Buy paint")).toHaveCount(0);
  await expect(card("Dig the bed")).toBeVisible();
  const kept = [{ id: app.choice.id, off: ["kanban"] }, { id: app.garden.id, show: "open" }, { id: app.house.id, show: "all", off: ["kanban"] }];
  await expect.poll(() => sourcesOf(app.choice)).toEqual(kept);
  await open(page, "list", app.choice);
  for (const title of ["Buy paint", "Dig the bed", "Kitchen"]) await expect(row(page, title)).toBeVisible();
  await page.reload();
  await open(page, "kanban", app.choice);
  await expect(card("Dig the bed")).toBeVisible();
  await expect(card("Kitchen")).toHaveCount(0);
  // The settings of the project keep the choice of each view.
  await open(page, "settings/project-sources", app.choice);
  await page.getByLabel("Garden").selectOption("all");
  kept[1].show = "all";
  await expect.poll(() => sourcesOf(app.choice)).toEqual(kept);
  // Without a source, the view says why it is empty.
  await open(page, "kanban", app.choice);
  await menu(page).locator("summary").click();
  await menu(page).getByRole("switch", { name: "Garden" }).click();
  await expect(page.locator(".kanban-card")).toHaveCount(0);
  await menu(page).getByRole("switch", { name: "House" }).click();
  await menu(page).getByRole("switch", { name: "Cards of this project" }).click();
  await expect(card("Kitchen")).toBeVisible();
  await expect.poll(() => sourcesOf(app.choice)).toEqual([{ id: app.garden.id, show: "all", off: ["kanban"] }, { id: app.house.id, show: "all" }]);
});

test("the Overview counts the cards of the project only, and its numbers open the same cards", async ({ page }) => {
  await open(page, "overview");
  const own = (await app.store.snapshot(app.week.id)).tasks.length;
  await expect(page.locator(".project-overview > .field-hint")).toHaveText(`${own} active cards. Only the cards of this project count here.`);
  await page.locator('[data-feature="overview-open"][data-query="open"]').click();
  await expect(row(page, "Call the plumber")).toBeVisible();
  await expect(page.locator(".task-row")).toHaveCount(own);
  await expect(page.getByRole("button", { name: "Remove Data source: My week filter" })).toBeVisible();
});

test("two fast switches are both kept when the person opens another project at once", async ({ page }) => {
  await page.route(`**/api/projects/${app.week.id}`, async (route) => { if (route.request().method() === "PATCH") await new Promise((done) => setTimeout(done, 300)); await route.continue(); });
  await open(page, "timeline");
  await menu(page).locator("summary").click();
  for (const name of ["Garden", "House"]) await menu(page).getByRole("switch", { name }).click();
  await open(page, "list", app.garden);
  await expect(row(page, "Dig the bed")).toBeVisible();
  await expect.poll(async () => (await sourcesOf(app.week)).map((one) => one.off)).toEqual([["timeline"], ["timeline"]]);
  await open(page, "timeline");
  await expect(menu(page).locator("summary")).toHaveAttribute("aria-label", "Data sources: 1 of 3 on");
  await menu(page).locator("summary").click();
  for (const name of ["Garden", "House"]) await menu(page).getByRole("switch", { name }).click();
  await expect.poll(async () => (await sourcesOf(app.week)).some((one) => one.off)).toBe(false);
});

test("a view without the cards of the project gives a new card to the project that shows there", async ({ page }) => {
  const own = await app.store.createProject({ title: "Porch", key: "POR", data_sources: [{ id: app.house.id, show: "all" }] });
  const set = async (data_sources) => app.store.updateProject(own.id, { revision: (await app.store.read(app.store.file(own.id, "project"))).revision, data_sources });
  await app.store.createTask(own.id, { title: "Sweep", status: "todo" });
  await set([{ id: own.id, off: ["list"] }, { id: app.house.id, show: "all", off: ["calendar"] }]);
  await open(page, "list", own);
  await expect(row(page, "Kitchen")).toBeVisible();
  await newCard(page);
  const card = page.locator(".task-dialog");
  await expect(card.getByLabel("Project", { exact: true })).toHaveValue(app.house.id);
  await card.locator('[name="title"]').fill("Hang the lamp");
  await card.getByRole("button", { name: "Create card" }).click();
  await expect(row(page, "Hang the lamp").locator(".task-id").first()).toHaveText(/^HOU-/);
  // A number of the Overview counts the cards of the project, and this List does not show them.
  await open(page, "overview", own);
  await page.locator('[data-feature="overview-open"][data-query="open"]').click();
  await expect(page.locator(".toast")).toContainText("are off in List");
  await expect(page.locator(".project-overview")).toBeVisible();
});

test("a view with all its data sources off makes no card that it does not show", async ({ page }) => {
  const own = await app.store.createProject({ title: "Shed", key: "SHE" });
  await app.store.updateProject(own.id, { revision: own.revision, data_sources: [{ id: own.id, off: ["calendar"] }, { id: app.house.id, show: "all", off: ["calendar"] }] });
  await open(page, "calendar", own);
  await (await reveal(page.locator("#calendar-mode"))).selectOption("board");
  await page.locator("[data-week-board-add]").first().click();
  await expect(page.locator(".toast")).toContainText("take no new cards");
  await expect(page.locator("[data-calendar-create]")).toHaveCount(0);
  // A title that the person typed before the last data source went off stays in its form.
  const own_cards = menu(page).getByRole("switch", { name: "Cards of this project" });
  await menu(page).locator("summary").click();
  await own_cards.click();
  await page.keyboard.press("Escape");
  await page.locator("[data-week-board-add]").first().click();
  const title = page.locator("[data-calendar-create]").getByLabel("Card title");
  await title.fill("Oil the hinge");
  await menu(page).locator("summary").click();
  await own_cards.click();
  await expect(own_cards).not.toBeChecked();
  await page.keyboard.press("Escape");
  await title.press("Enter");
  await expect(page.locator("[data-calendar-create] [role=alert]")).toContainText("take no new cards");
  await expect(title).toHaveValue("Oil the hinge");
  expect(await stored(own, "Oil the hinge")).toBeUndefined();
});

test("Table keeps its group by data source while a source is off", async ({ page }) => {
  await open(page, "table", app.choice);
  const groups = page.locator('[data-board-menu="table-groups"]'), heads = page.locator(".table-group-row");
  await groups.locator("summary").click();
  await groups.locator('[data-table-group="0"]').selectOption("project");
  await expect(heads).toHaveCount(3);
  await page.keyboard.press("Escape");
  await menu(page).locator("summary").click();
  for (const name of ["Garden", "House"]) await menu(page).getByRole("switch", { name }).click();
  await expect(heads).toHaveCount(0);
  for (const name of ["Garden", "House"]) await menu(page).getByRole("switch", { name }).click();
  await expect(heads).toHaveCount(3);
});

test("Capacity opens a card of another project in its place", async ({ page }) => {
  await open(page, "capacity");
  await page.locator(".capacity-task", { hasText: "Dig the bed" }).first().evaluate((el) => { el.closest("details")?.setAttribute("open", ""); });
  await page.locator(".capacity-task", { hasText: "Dig the bed" }).first().click();
  await expect(page.locator(".task-dialog").getByLabel("Card title")).toHaveValue("Dig the bed");
  expect(page.url()).toContain(app.week.id);
});

test("a project without data sources has no menu for them, and its settings add some", async ({ page }) => {
  const own = await app.store.createProject({ title: "Plain", key: "PLA" });
  await open(page, "list", own);
  await expect(page.locator("#search")).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
  await open(page, "settings/project-sources", own);
  await expect(page.locator("#settings-panel")).not.toContainText("Plain"); // a project is no source of itself
  await page.getByLabel("House").selectOption("all");
  await expect.poll(() => sourcesOf(own)).toEqual([{ id: app.house.id, show: "all" }]);
  await expect(page.locator("[data-settings-save]")).toHaveText("Saved");
  await open(page, "list", own);
  await expect(row(page, "Kitchen")).toBeVisible();
  await menu(page).locator("summary").click();
  await menu(page).getByRole("button", { name: "Choose data sources" }).click();
  await expect(page.locator("#settings-page-title")).toHaveText("Project sources");
  await page.getByLabel("House").selectOption("");
  await expect.poll(() => sourcesOf(own)).toBeUndefined();
});

onDevices(["phone", "ipad-portrait"], () => {
  test("the choice of the data sources fits a touch screen", async ({ page, device }) => {
    await open(page, "settings/project-sources");
    const choice = page.getByLabel("Garden"), [box, name] = await Promise.all([choice, page.locator(".data-source-row", { has: choice }).locator(".setting-name")].map((one) => one.boundingBox()));
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(box.y + box.height / 2 - (name.y + name.height / 2)), "one row: the name at the left, the choice at the right").toBeLessThan(8);
    await open(page, "list");
    await expect(row(page, "Plant the beans")).toBeVisible();
    await page.locator(device === "phone" ? ".mobile-view-options > summary" : '[data-board-menu="data-sources"] > summary').tap();
    const house = menu(page).getByRole("switch", { name: "House" }), line = menu(page).locator("label", { hasText: "House" });
    await expect(house).toBeVisible();
    expect((await line.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await line.tap();
    await expect(row(page, "Kitchen")).toHaveCount(0);
    await expect(house).not.toBeChecked();
    await menu(page).locator("label", { hasText: "House" }).tap();
    await expect(house).toBeChecked();
    await expect.poll(async () => (await sourcesOf(app.week)).some((one) => one.off)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
