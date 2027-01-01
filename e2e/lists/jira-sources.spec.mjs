// A Jira query is a data source (F0.24-63): a person adds it in Settings → Data sources, and its issues show as cards in each view of a project that chooses it.
// Nobody can change them here, and only their dates are open: a plan (source-changes.spec.mjs). A press shows their details and
// a link to Jira.
import http from "node:http";
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const issue = (id, summary, status, category, more = {}) => ({ id, key: `OPS-${id}`, fields: { summary, status: { name: status, statusCategory: { key: category } }, issuetype: { name: "Bug" }, priority: { name: "High" }, assignee: { displayName: "Ada" }, duedate: "2026-11-03", labels: ["line-3"], created: "2026-10-01T10:00:00.000+0000", updated: "2026-10-02T10:00:00.000+0000", description: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "It stops <b>often</b>." }] }] }, ...more } });
const issues = [issue("1", "Robot stops", "In Review", "indeterminate"), issue("2", "Order belts", "Selected", "new", { duedate: null, assignee: null, description: null, parent: { id: "1" } }),
  issue("4", "Conveyor belt of line 3 stops when the sensor of the infeed is dirty", "Blocked by supplier", "indeterminate")];
let remote;
const app = useCustomApp({
  seed: async (store) => {
    remote = http.createServer((req, res) => {
      const known = req.headers.authorization === `Basic ${btoa("ada@example.test:right-7781")}`, search = req.url.includes("/search/"), info = req.url.endsWith("/serverInfo");
      res.writeHead(known || search || info ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify(search ? { issues: known ? issues : [], isLast: true } : { baseUrl: `http://${req.headers.host}` }));
    });
    await new Promise((done) => remote.listen(0, "127.0.0.1", done));
    const garden = await store.createProject({ title: "Garden", key: "GAR" });
    await store.createTask(garden.id, { title: "Dig the bed", status: "todo", due: "2026-11-02" });
    const week = await store.createProject({ title: "My week", data_sources: [{ id: garden.id, show: "open" }] });
    return { garden, week, site: `http://127.0.0.1:${remote.address().port}` };
  },
  server: () => ({ dataSources: { allowPrivate: true } }),
});
test.afterAll(() => new Promise((done) => { remote.closeAllConnections(); remote.close(done); }));
// The data source of these tests. The test of the form adds another one and deletes it.
test.beforeAll(async () => {
  const send = async (method, url, body) => (await fetch(`${app.base}/api${url}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const { id } = await send("POST", "/organisations/o-default/data-sources", { kind: "jira", title: "Robots", site: app.site, email: "ada@example.test", token: "right-7781", jql: "project = OPS" });
  await send("PATCH", `/projects/${app.week.id}`, { data_sources: [{ id: app.garden.id, show: "open" }, { id }], revision: app.week.revision });
});
async function open(page, view) {
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.goto(`${app.base}/#project/${app.week.id}/${view}`);
}
const details = (page, title = "Robot stops") => page.getByRole("dialog", { name: title });

test("a person adds a Jira query in Settings → Data sources, and a wrong token says why", async ({ page }) => {
  await open(page, "settings/data-sources");
  await expect(page.getByRole("button", { name: "Add a note list" })).toHaveCount(0); // this server has no notes
  await page.getByRole("button", { name: "Add a Jira query" }).click();
  const form = page.locator("#data-source-form");
  await form.getByLabel("Jira query name").fill("Work");
  await form.getByLabel("Jira address").fill(app.site);
  await form.getByLabel("E-mail of your Atlassian account").fill("ada@example.test");
  await form.getByLabel("API token").fill("wrong");
  await expect(form.getByLabel("API token")).toHaveAttribute("type", "password");
  await expect(form.getByLabel("Query (JQL)")).toHaveValue(/currentUser/);
  await form.getByRole("button", { name: "Add the Jira query" }).click();
  await expect(form.getByRole("alert")).toContainText("refused the e-mail or the API token");
  await form.getByLabel("API token").fill("right-7781");
  await form.getByRole("button", { name: "Add the Jira query" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator("[data-source]", { hasText: "Work" })).toContainText("No project");
  // The form shows what the note has, and never the secret.
  await page.locator("summary[aria-label='More for Work']").click();
  await page.getByRole("button", { name: "Change the Jira query" }).click();
  await expect(form.getByLabel("Jira address")).toHaveValue(app.site);
  await expect(form.getByLabel("API token")).toHaveValue("");
  await expect(form.getByLabel("E-mail")).toHaveValue("");
  await form.getByLabel("Jira query name").fill("My work");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("[data-source]", { hasText: "My work" })).toBeVisible();
  await page.locator("summary[aria-label='More for My work']").click();
  await page.getByRole("button", { name: "Delete the Jira query" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete the Jira query" }).click();
  await expect(page.locator("[data-source]", { hasText: "My work" })).toHaveCount(0);
  await expect(page.locator("[data-source]", { hasText: "Robots" })).toContainText("1 project");
});

test("List shows the issue with its own status, and a press shows its details and not the editor", async ({ page }) => {
  await open(page, "list");
  const row = page.locator(".task-row", { hasText: "OPS-1" });
  await expect(row.locator(".row-status .field-chip")).toHaveText("In Review");
  for (const field of ["Status", "Priority", "Assignee"]) await expect(row.locator(".row-fields").getByLabel(`${field} for Robot stops`)).toBeDisabled();
  await expect(row.locator(".row-fields [data-row-dates]")).toBeEnabled();
  await expect(row.getByLabel("Title for Robot stops")).toHaveAttribute("readonly", "");
  await expect(row.locator(".row-fields").getByLabel("Status for Robot stops")).toHaveCSS("opacity", "0"); // the text of the field shows, and not its menu too
  await row.locator(".task-id").click();
  await expect(details(page)).toContainText("OPS-1 · In Review");
  await expect(details(page)).toContainText("It stops <b>often</b>.");
  await expect(details(page)).toContainText("Robots (Jira, read-only)");
  await expect(details(page).getByRole("link", { name: "Open in Jira" })).toHaveAttribute("href", `${app.site}/browse/OPS-1`);
  await expect(page.locator(".task-dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(details(page)).toHaveCount(0);
  await expect(row.locator(".task-id")).toBeFocused();
  // A card of a project beside it keeps its editor and its fields.
  await expect(page.locator(".row-fields").getByLabel("Status for Dig the bed")).toBeEnabled();
});

test("Capacity opens the details of an issue", async ({ page }) => {
  await open(page, "capacity");
  const item = page.locator(".capacity-task", { hasText: "Robot stops" }).first();
  await item.evaluate((el) => el.closest("details")?.setAttribute("open", ""));
  await item.click();
  await expect(details(page)).toBeVisible();
});

test("the menu of an issue copies its ID and changes only its dates", async ({ page }) => {
  await open(page, "list");
  await page.locator(".task-row", { hasText: "OPS-1" }).click({ button: "right" });
  const menu = page.locator(".card-menu");
  await expect(menu.getByText("Copy ID")).toBeVisible();
  for (const action of ["delete", "archive", "duplicate"]) await expect(menu.locator(`[data-card-action="${action}"]`)).toHaveCount(0);
  await expect(menu.locator('[data-card-field="status"]')).toBeDisabled();
  for (const field of await menu.locator("[data-card-field]").all()) await expect(field).toBeDisabled();
  await expect(menu.locator('[data-card-action="dates"]')).toBeEnabled();
});

test("Kanban puts the issue in the column of its group, and a drag moves only the cards of a project", async ({ page }) => {
  await open(page, "kanban");
  const column = (status) => page.locator(`[data-drop-status="${status}"]`), card = column("in-progress").locator(".kanban-card", { hasText: "Robot stops" });
  await expect(card.locator(".source-badge")).toHaveText("In Review");
  await expect(card).toHaveAttribute("draggable", "false");
  await expect(card.locator("[data-row-dates]")).toHaveCSS("opacity", "1");
  // The status stands in the text of the title, so a long title keeps the width of the card.
  const long = column("in-progress").locator(".kanban-card", { hasText: "Conveyor belt" }), [whole, title] = await Promise.all([long, long.locator(".task-title")].map((one) => one.boundingBox()));
  expect(title.width).toBeGreaterThan(whole.width * 0.6);
  await card.dragTo(column("todo"));
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await column("todo").locator(".kanban-card", { hasText: "Dig the bed" }).locator(".task-id").dragTo(column("in-progress"));
  await expect(column("in-progress").locator(".kanban-card", { hasText: "Dig the bed" })).toBeVisible();
  await expect.poll(async () => (await app.store.snapshot(app.garden.id)).tasks[0].status).toBe("in-progress");
});

test("Table shows the values of an issue, and a change of a selection leaves Jira out", async ({ page }) => {
  await open(page, "table");
  const row = page.locator("[data-table-task]", { has: page.locator("td", { hasText: "Robot stops" }) }).first();
  await expect(row).toContainText("In Review");
  await expect(row.locator("input:not([type=checkbox], [type=date]), select")).toHaveCount(0);
  await expect(page.locator("[data-table-task]").locator("select").first()).toBeEnabled();
  const cell = page.locator('[data-column-key="title"]', { hasText: "Conveyor belt" }), [box, text] = await Promise.all([cell, cell.locator(".table-cell-value")].map((one) => one.boundingBox()));
  expect(text.x + text.width).toBeLessThanOrEqual(box.x + box.width);
  await expect(cell.locator(".table-cell-value")).toHaveCSS("text-overflow", "ellipsis");
  // A change of all the cards on the page would change the issue too.
  await page.locator("summary", { hasText: "Bulk edit" }).click();
  await page.getByRole("button", { name: /Archive/ }).first().click();
  await expect(page.locator(".toast")).toContainText("cards that come from Jira");
  expect((await app.store.snapshot(app.garden.id)).tasks.some((task) => task.archived)).toBe(false);
});

test("Calendar and Timeline show the day of an issue, with a handle to plan it", async ({ page }) => {
  await open(page, "calendar");
  const day = page.locator("[data-calendar-card]", { hasText: "Robot stops" }).first();
  await expect(day).toBeVisible();
  await expect(day.locator("[data-calendar-end]")).not.toHaveCount(0);
  await day.locator('[data-action="task-open"]').click();
  await expect(details(page)).toContainText("Due 3 Nov 2026");
  await page.keyboard.press("Escape");
  await open(page, "timeline");
  const row = page.locator("[data-timeline-row]", { hasText: "Robot stops" });
  await expect(row.locator("[data-task-dates]")).toBeEnabled();
  await expect(row.locator("[data-milestone], .timeline-link")).toHaveCount(0);
  await expect(page.locator("[data-timeline-row]", { hasText: "Dig the bed" }).locator("[data-milestone]")).toHaveCount(1);
  // The bar of an issue opens its dates, as that of a card does.
  const bar = row.locator("[data-timeline-task]");
  await expect(bar).toHaveAttribute("title", "2026-11-03 to 2026-11-03");
  await bar.click();
  await expect(page.locator("#task-dates-popover").getByLabel("Due date", { exact: true })).toHaveValue("2026-11-03");
  await page.keyboard.press("Escape");
  await expect(page.locator("#task-dates-popover")).toHaveCount(0);
  await bar.press("Enter");
  await expect(page.locator("#task-dates-popover")).toBeVisible();
});

test("a card without a date: Arrange moves those of the projects, and an issue keeps its place", async ({ page }) => {
  const { id } = await app.store.createTask(app.garden.id, { title: "Buy seeds", status: "todo" });
  await open(page, "calendar");
  await page.locator("[data-calendar-unscheduled]").click();
  const list = page.locator(".calendar-unscheduled");
  await expect(list.getByRole("button", { name: "Edit dates for Order belts" })).toBeEnabled();
  await expect(list.getByRole("button", { name: "Edit dates for Buy seeds" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await (await reveal(page.locator("#calendar-mode"))).selectOption("board");
  await expect(page.locator(".week-board-cell").getByLabel("Status for Robot stops")).toHaveCSS("opacity", "0");
  const dock = page.locator(".week-board-backlog");
  await dock.getByRole("button", { name: "Arrange by priority" }).click();
  await expect.poll(async () => Boolean((await app.store.snapshot(app.garden.id)).tasks.find((task) => task.id === id).backlog)).toBe(true);
  await expect(page.locator("[data-calendar-announcement]")).toContainText("Cards arranged by priority");
  await expect(page.locator(".toast", { hasText: "Jira" })).toHaveCount(0);
  const [mine, issue] = await Promise.all(["Buy seeds", "Order belts"].map((title) => dock.locator("[data-calendar-card]", { hasText: title }).boundingBox()));
  expect(mine.y + mine.height <= issue.y || mine.x + mine.width <= issue.x || issue.y + issue.height <= mine.y, "the issue is not under the card").toBe(true);
});

test("a new issue comes to the open page, and an error keeps the issues and says why", async ({ page }) => {
  await open(page, "list");
  await expect(page.locator(".task-row", { hasText: "OPS-1" })).toBeVisible();
  const now = Date.now, later = (minutes) => { Date.now = () => now() + minutes * 60_000; }; // the server is in this process: its copy is then old
  later(16);
  issues.push(issue("3", "Belt is loose", "To Do", "new"));
  await app.store.updateProject(app.garden.id, { title: "Garden 2", revision: (await app.store.snapshot(app.garden.id)).project.revision }); // a change that makes the page ask
  await expect(page.locator(".task-row", { hasText: "OPS-3" })).toBeVisible();
  await new Promise((done) => { remote.closeAllConnections(); remote.close(done); });
  later(32);
  await app.store.updateProject(app.garden.id, { title: "Garden", revision: (await app.store.snapshot(app.garden.id)).project.revision });
  await expect(page.locator(".connection-banner", { hasText: "Robots: Pencils cannot reach Jira. The cards are those of" })).toBeVisible();
  await expect(page.locator(".task-row", { hasText: "OPS-3" })).toBeVisible();
  Date.now = now;
  await new Promise((done) => remote.listen(Number(new URL(app.site).port), "127.0.0.1", done));
});

onDevices(["phone", "ipad"], () => {
  test("a tap on the issue shows its details inside the screen", async ({ page }) => {
    await open(page, "list");
    const row = page.locator(".task-row", { hasText: "OPS-1" });
    await expect(row).toBeVisible();
    await row.locator('[data-action="task-open"]:visible').first().tap();
    const box = await details(page).boundingBox(), { width, height } = page.viewportSize();
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height).toBe(true);
    const link = await details(page).getByRole("link", { name: "Open in Jira" }).boundingBox();
    expect(link.height).toBeGreaterThanOrEqual(44);
  });
});
