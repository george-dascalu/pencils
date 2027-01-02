// A change of a card that comes from another program goes there, and the dates of an issue stay in Pencils (F0.24-65).
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";
import { EMAIL, TOKEN, fakeJira } from "../../test/helpers/fake-jira.mjs";

let jira;
const app = useCustomApp({
  seed: async (store) => {
    jira = await fakeJira();
    const garden = await store.createProject({ title: "Garden", key: "GAR" });
    await store.createTask(garden.id, { title: "Dig the bed", status: "todo", due: "2027-01-05" });
    return { garden, week: await store.createProject({ title: "My week", data_sources: [{ id: garden.id, show: "open" }] }) };
  },
  server: () => ({ dataSources: { allowPrivate: true } }),
});
const send = async (method, url, body) => (await fetch(`${app.base}/api${url}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) })).json();
let dataSource;
test.beforeAll(async () => {
  dataSource = await send("POST", "/organisations/o-default/data-sources", { kind: "jira", title: "Robots", site: jira.site, email: EMAIL, token: TOKEN, jql: "project = OPS", write: true });
  await send("PATCH", `/projects/${app.week.id}`, { data_sources: [{ id: app.garden.id, show: "open" }, { id: dataSource.id }], revision: app.week.revision });
});
test.afterAll(() => jira.close());
// Each test starts with the first issue in review, without a plan, and with each step.
test.beforeEach(async () => {
  Object.assign(jira, { status: "2", steps: ["1", "3", "4"], writes: [], slow: 0 });
  await send("PATCH", `/organisations/o-default/data-sources/${dataSource.id}`, { jql: `project = OPS AND ${Math.random()} = 1`, write: true });
  await send("PATCH", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`, { start: null, due: null, start_time: null, due_time: null });
});
async function open(page, view) {
  await page.clock.setFixedTime(new Date("2027-01-04T12:00:00"));
  await page.goto(`${app.base}/#project/${app.week.id}/${view}`);
}
const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); };
const row = (page, title = "Robot stops") => page.locator(".task-row", { hasText: title });
const plan = async () => { const { tasks } = await send("GET", `/projects/${app.week.id}`), { start = null, due, start_time = null } = tasks.find((task) => task.id === `${dataSource.id}-1`); return [start, due, start_time]; };

test("the form has the choice, and it is off at first", async ({ page }) => {
  await open(page, "settings/data-sources");
  await page.getByRole("button", { name: "Add a Jira query" }).click();
  const box = page.locator("#data-source-form").getByRole("switch", { name: "Send changes back" });
  await expect(box).not.toBeChecked();
  const [name, control] = await Promise.all([page.locator("#data-source-form .setting-name").boundingBox(), box.boundingBox()]);
  expect(control.x).toBeGreaterThan(name.x + name.width);
  expect(control.y).toBeLessThan(name.y + name.height);
  await shot(page, "changes-form");
  await page.keyboard.press("Escape");
  await page.locator("summary[aria-label='More for Robots']").click();
  await page.getByRole("button", { name: "Change the Jira query" }).click();
  await expect(box).toBeChecked();
  await box.click();
  await page.locator("#data-source-form").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#data-source-form")).toHaveCount(0);
  await open(page, "list");
  await expect(row(page).locator(".row-fields").getByLabel("Status for Robot stops")).toBeDisabled();
  await expect(row(page).locator("[data-row-dates]:visible")).toBeEnabled();
});

test("a new status in List goes to Jira, and the row shows the name that Jira has", async ({ page }) => {
  await open(page, "list");
  await row(page).locator(".row-fields").getByLabel("Status for Robot stops").selectOption("todo");
  await expect(row(page).locator(".row-status .field-chip")).toHaveText("To Do");
  expect(jira.writes.map(([, , body]) => body)).toEqual([{ transition: { id: "31" } }]);
});

test("a drag in Kanban that Jira refuses puts the card back and says why", async ({ page }) => {
  await open(page, "kanban");
  const card = (status) => page.locator(`[data-drop-status="${status}"] .kanban-card`, { hasText: "Robot stops" });
  await card("in-progress").dragTo(page.locator('[data-drop-status="done"]'));
  await expect(page.locator(".toast").last()).toContainText("more than one step to Done: Done, Won't do");
  await expect(card("in-progress")).toBeVisible();
  jira.steps = ["3"];
  await card("in-progress").dragTo(page.locator('[data-drop-status="done"]'));
  await expect(card("done").locator(".source-badge")).toHaveText("Done");
});

test("a status that Jira refuses, or that changed there, leaves the row with what Jira has", async ({ page }) => {
  await open(page, "list");
  const status = row(page).locator(".row-fields").getByLabel("Status for Robot stops"), shown = row(page).locator(".row-status .field-chip");
  await status.selectOption("done");
  await expect(page.locator(".toast").last()).toContainText("more than one step to Done");
  await expect(shown).toHaveText("In Review");
  await expect(status).toHaveValue("in-progress");
  await expect(page.locator('[data-task-drop-value="in-progress"]')).toContainText("Robot stops"); // and its group
  Object.assign(jira, { status: "3", tick: jira.tick + 1 });
  await status.selectOption("todo");
  await expect(page.locator(".toast").last()).toContainText("changed in Jira");
  await expect(shown).toHaveText("Done");
  expect(jira.writes).toEqual([]);
});

test("a refused change of the dates leaves no part of it, and a value in Table goes back", async ({ page }) => {
  await open(page, "list");
  const dates = page.locator("#task-dates-popover"), fail = (route) => route.request().method() === "PATCH" ? route.fulfill({ status: 400, json: { error: "Jira is closed today." } }) : route.fallback();
  await page.route("**/tasks/ds-*", fail);
  await row(page).locator("[data-row-dates]:visible").click();
  await dates.getByLabel("Start date", { exact: true }).fill("2027-01-05");
  await dates.getByLabel("Start date", { exact: true }).blur();
  await expect(page.locator(".toast, .form-error:visible").first()).toContainText("Jira is closed today.");
  await page.keyboard.press("Escape");
  await expect(row(page).locator("[data-row-dates]:visible")).toContainText("8 Jan");
  await expect(row(page).locator("[data-row-dates]:visible")).not.toContainText("5");
  await open(page, "table");
  const line = page.locator("[data-table-task]", { hasText: "Robot stops" }).first(), cell = line.locator('[data-column-key="status"]');
  await expect(cell.locator(".table-cell-value")).toHaveText("In Review");
  await cell.locator("select").selectOption("done");
  await expect(page.locator(".toast").last()).toContainText("Jira is closed today.");
  await expect(cell.locator("select")).toHaveValue("in-progress");
  await expect(cell.locator(".table-cell-value")).toHaveText("In Review");
  await line.locator('[data-column-key="due"] input').fill("2027-01-15");
  await line.locator('[data-column-key="due"] input').blur();
  await expect(line.locator('[data-column-key="due"] input')).toHaveValue("2027-01-08");
  await page.unroute("**/tasks/ds-*", fail);
  await cell.locator("select").selectOption("todo");
  await expect(cell.locator(".table-cell-value")).toHaveText("To Do");
});

test("a person who goes to another project loses no change, and dates of Jira come back with a word", async ({ page }) => {
  jira.slow = 250;
  await open(page, "kanban");
  const card = (status) => page.locator(`[data-drop-status="${status}"] .kanban-card`, { hasText: "Robot stops" });
  await card("in-progress").dragTo(page.locator('[data-drop-status="todo"]'));
  await card("todo").locator("[data-row-dates]").click();
  await page.locator("#task-dates-popover").getByLabel("End date", { exact: true }).fill("2027-01-14");
  await page.locator("#task-dates-popover").getByLabel("End date", { exact: true }).blur();
  await page.evaluate((id) => { location.hash = `#project/${id}/list`; }, app.garden.id);
  await expect.poll(plan).toEqual([null, "2027-01-14", null]);
  jira.slow = 0;
  await open(page, "list");
  await row(page).locator("[data-row-dates]:visible").click();
  await page.locator("[data-task-dates-clear]").click();
  await expect(page.locator(".toast").last()).toContainText("The due date of Jira shows again");
  await page.keyboard.press("Escape");
  await expect(row(page).locator("[data-row-dates]:visible")).toContainText("8 Jan");
});

test("two fast moves of one card go to Jira one after the other", async ({ page }) => {
  jira.slow = 400;
  jira.steps = ["1", "2", "3"];
  await open(page, "kanban");
  const card = (status) => page.locator(`[data-drop-status="${status}"] .kanban-card`, { hasText: "Robot stops" }), to = (status) => page.locator(`[data-drop-status="${status}"]`);
  await card("in-progress").dragTo(to("todo"));
  await expect.poll(() => jira.writes.length, { intervals: [20] }).toBe(1); // Jira has the first one, and the page does not know it yet
  await card("todo").dragTo(to("done"));
  await expect.poll(() => jira.writes.map(([, , body]) => body.transition.id)).toEqual(["31", "33"]);
  await expect(card("done").locator(".source-badge")).toHaveText("Done");
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("an issue that a person drops on the list of cards with no date keeps the due date of Jira", async ({ page }) => {
  await send("PATCH", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`, { due: "2027-01-09" });
  await open(page, "calendar");
  await page.locator("#calendar-mode").selectOption("board");
  await page.locator("[data-calendar-unscheduled]").click();
  const card = (day) => page.locator(`.week-board-cell[data-calendar-date="${day}"] [data-calendar-card]`, { hasText: "Robot stops" }), list = page.locator(".calendar-unscheduled");
  const from = await card("2027-01-09").locator(".week-board-title").boundingBox(), to = await list.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await expect(list).toHaveClass(/calendar-drop-target/);
  await page.mouse.up();
  await expect(page.locator(".toast").last()).toContainText("The due date of Jira shows again");
  await expect(card("2027-01-08")).toBeVisible();
  await expect.poll(plan).toEqual([null, "2027-01-08", null]);
});

test("in Week a drop on that list says what Jira has, and Undo gives the plan back", async ({ page }) => {
  await send("PATCH", `/projects/${dataSource.id}/tasks/${dataSource.id}-1`, { due: "2027-01-09" });
  await open(page, "calendar");
  await page.locator("#calendar-mode").selectOption("week");
  await page.locator("[data-calendar-unscheduled]").click();
  const from = await page.locator(".calendar-all-day [data-calendar-card]", { hasText: "Robot stops" }).boundingBox(), to = await page.locator(".calendar-unscheduled").boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  const message = page.locator(".toast", { hasText: "“Robot stops”: Fri" });
  await expect(message).toContainText("All day");
  await expect.poll(plan).toEqual([null, "2027-01-08", null]);
  await message.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(plan).toEqual([null, "2027-01-09", null]);
});

test("the details give each step of Jira", async ({ page }) => {
  await open(page, "list");
  await row(page).locator('[data-action="task-open"]:visible').first().click();
  const details = page.getByRole("dialog", { name: "Robot stops" }), choice = details.getByLabel("New status");
  await expect(choice.locator("option")).toHaveText(["In Review", "To Do", "Done", "Won't do"]);
  await expect(details).not.toContainText("read-only");
  await shot(page, "changes-details");
  await choice.selectOption({ label: "Won't do" });
  await expect(page.locator(".toast").last()).toContainText("OPS-1 has the status Won't do now.");
  await expect(details).toHaveCount(0);
  await expect(row(page).locator(".row-status .field-chip")).toHaveText("Won't do");
});

test("new dates are a plan: Jira gets nothing, and the details say what Jira has", async ({ page }) => {
  await open(page, "list");
  await row(page).locator("[data-row-dates]:visible").click();
  const dates = page.getByRole("dialog", { name: /Dates for OPS-1/ });
  await expect(dates.locator("[data-task-repeat]")).toBeHidden();
  await dates.getByLabel("Start date", { exact: true }).fill("2027-01-06");
  await dates.getByLabel("End date", { exact: true }).fill("2027-01-07");
  await dates.getByLabel("End date", { exact: true }).blur();
  await expect.poll(plan).toEqual(["2027-01-06", "2027-01-07", null]);
  await page.keyboard.press("Escape");
  await row(page).locator('[data-action="task-open"]:visible').first().click();
  await expect(page.getByRole("dialog", { name: "Robot stops" })).toContainText("These dates are your plan. Jira has the due date 8 Jan 2027.");
  expect(jira.writes).toEqual([]);
});

test("a drag in the Calendar plans an issue, and Unschedule shows the day of Jira again", async ({ page }) => {
  await open(page, "calendar");
  await page.locator("#calendar-mode").selectOption("month");
  const card = page.locator("[data-calendar-card]", { hasText: "Robot stops" }).first(), day = page.locator('[data-calendar-date="2027-01-06"]').first();
  await expect(card).toBeVisible();
  const from = await card.boundingBox(), to = await day.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(plan).toEqual([null, "2027-01-06", null]);
  await shot(page, "changes-calendar");
  expect(jira.writes).toEqual([]);
  // No dates at all is no plan, so the day that Jira has shows again.
  await card.locator('[data-action="task-open"]').click({ button: "right" });
  await page.locator('.card-menu [data-card-action="unschedule"]').click();
  await expect.poll(plan).toEqual([null, "2027-01-08", null]);
  await expect(page.locator('[data-calendar-date="2027-01-08"]').first()).toBeVisible();
});

onDevices(["phone"], () => {
  test("on a phone, the details give the steps and the dates open", async ({ page }) => {
    await open(page, "list");
    await row(page).locator('[data-action="task-open"]:visible').first().tap();
    await expect(page.getByRole("dialog", { name: "Robot stops" }).getByLabel("New status")).toBeVisible();
    await shot(page, "changes-details-phone");
    await page.keyboard.press("Escape");
    await row(page).locator(".phone-due").tap();
    await expect(page.getByRole("dialog", { name: /Dates for OPS-1/ })).toBeVisible();
    await shot(page, "changes-dates-phone");
  });
});
