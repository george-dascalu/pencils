// The editor of a card in a saved view, where the card's own project has the files, the connection and the history (F0.24-59).
import { test, expect, useApp } from "../fixtures.mjs";

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const app = useApp(async (store) => {
  const garden = await store.createProject({ title: "Garden", key: "GAR" });
  const house = await store.createProject({ title: "House", key: "HOU", schema: { statuses: ["idea", "todo", "built"], types: ["task", "room"], done: ["built"], fields: [] } });
  const beans = await store.createTask(garden.id, { title: "Plant the beans", status: "todo" });
  const week = await store.createProject({ title: "My week", saved_view: { data_sources: [{ project: garden.id, show: "open" }, { project: house.id, show: "open" }] } });
  return { garden, house, beans, week };
});
const stored = async (project, title) => (await app.store.snapshot(project.id)).tasks.find((card) => card.title === title);
const row = (page, title) => page.locator(".task-row", { has: page.locator(`[data-row-field="title"][value="${title}"]`) });
async function editor(page, title) {
  await page.goto(`${app.base}/#project/${app.week.id}/list`);
  await row(page, title).locator(".task-type").click();
  await expect(page.locator(".task-dialog")).toBeVisible();
  return page.locator(".task-dialog");
}

test("a picture in the text of a card comes from the card's own project", async ({ page }) => {
  const send = (url, body, method = "POST") => page.evaluate(([url, body, method]) => fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((answer) => answer.json()), [url, body, method]);
  await page.goto(app.base);
  const file = await send(`/api/projects/${app.garden.id}/attachments`, { name: "bed.png", type: "image/png", data: PIXEL });
  const path = `attachments/${file.url.split("/").pop()}`, card = await stored(app.garden, "Plant the beans");
  await send(`/api/projects/${app.garden.id}/tasks/${card.id}`, { revision: card.revision, body: `The plan ![the bed](../${path}) is here.` }, "PATCH");
  const dialog = await editor(page, "Plant the beans"), picture = dialog.locator('img[alt="the bed"]').first();
  await expect(picture).toHaveAttribute("src", new RegExp(`/api/projects/${app.garden.id}/attachments/`));
  await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBe(1);
});

test("a restored version that the saved view does not show closes the editor, and no edit is lost", async ({ page }) => {
  const dialog = await editor(page, "Plant the beans");
  await dialog.locator('[name="status"]').selectOption("done", { force: true });
  await expect.poll(async () => (await stored(app.garden, "Plant the beans")).status).toBe("done");
  await dialog.locator('[name="title"]').fill("Plant the peas");
  await expect.poll(async () => Boolean(await stored(app.garden, "Plant the peas"))).toBe(true);
  // The version before the last edit is done, and the saved view shows open cards only.
  await dialog.locator('[name="status"]').selectOption("todo", { force: true });
  await expect.poll(async () => (await stored(app.garden, "Plant the peas")).status).toBe("todo");
  await dialog.getByRole("tab", { name: "History" }).or(dialog.getByRole("button", { name: "History" })).first().click();
  const earlier = dialog.locator("details", { has: page.locator('[data-task-modal="history-restore"]') }).first();
  await earlier.locator("summary").click();
  await earlier.getByRole("button", { name: "Restore this version" }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect.poll(async () => (await app.store.snapshot(app.garden.id)).tasks[0].status).toBe("done");
  await expect(page.locator(".task-dialog")).toHaveCount(0);
  await expect(page.locator(".save-status, [data-save-status]").filter({ hasText: /not saved|waiting/i })).toHaveCount(0);
});

test("Publish to source goes to the connection of the card's own project", async ({ page }) => {
  const card = await app.store.createTask(app.house.id, { title: "Order the tiles", status: "todo" }), file = app.store.file(app.house.id, "tasks", card.id), record = await app.store.read(file);
  await app.store.write(file, { ...record.data, source: { provider: "jira", id: "s-1", external_id: "one", key: "JIRA-1" } }, record.body, record);
  const asked = [];
  await page.route("**/api/projects/*/sources**", (route) => {
    asked.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.fulfill({ json: { sources: [{ id: "s-1", provider: "jira", capabilities: { read: true, edit: true }, conflicts: [], jobs: [] }] } });
  });
  await page.goto(`${app.base}/#project/${app.week.id}/list`);
  await page.locator(".task-row", { hasText: card.key }).locator(".task-type").first().click();
  await page.locator(".task-dialog").getByRole("button", { name: "Publish to source" }).click();
  await page.locator("#source-publish").getByRole("button", { name: "Publish change" }).click();
  await expect.poll(() => asked).toContain(`POST /api/projects/${app.house.id}/sources/s-1/write`);
  expect(asked.filter((one) => !one.includes(app.house.id))).toEqual([]);
});

test("a draft for a project that left the saved view comes back in the project that is chosen", async ({ page }) => {
  const other = await app.store.createProject({ title: "Other week", saved_view: { data_sources: [{ project: app.garden.id, show: "open" }, { project: app.house.id, show: "open" }] } });
  await page.goto(`${app.base}/#project/${other.id}/list`);
  const open = async () => {
    await page.locator(".new-menu > summary:visible").first().click();
    await page.locator('[data-action="task-new"]:visible').first().click();
    await expect(page.locator(".task-dialog")).toBeVisible();
  }, dialog = page.locator(".task-dialog");
  await open();
  await dialog.getByLabel("Project", { exact: true }).selectOption({ label: "House" });
  await dialog.locator('[name="title"]').fill("Sweep the path");
  await dialog.locator('[name="status"]').selectOption("idea", { force: true });
  await page.waitForFunction(() => Object.values(localStorage).some((value) => value.includes("Sweep the path") && value.includes('"idea"')));
  await app.store.updateProject(other.id, { saved_view: { data_sources: [{ project: app.garden.id, show: "open" }] }, revision: other.revision });
  page.on("dialog", (one) => one.accept());
  await page.reload();
  await open();
  await dialog.getByRole("button", { name: "Restore draft" }).click();
  await expect(dialog.locator('[name="title"]')).toHaveValue("Sweep the path");
  await expect(dialog.getByLabel("Project", { exact: true }).locator("option:checked")).toHaveText("Garden");
  await dialog.getByRole("button", { name: "Create card" }).click();
  await expect.poll(async () => Boolean(await stored(app.garden, "Sweep the path"))).toBe(true);
});

test("the draft of a new card comes back with the project that it was for", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.week.id}/list`);
  const open = async () => {
    await page.locator(".new-menu > summary:visible").first().click();
    await page.locator('[data-action="task-new"]:visible').first().click();
    await expect(page.locator(".task-dialog")).toBeVisible();
  };
  await open();
  const dialog = page.locator(".task-dialog");
  await dialog.getByLabel("Project", { exact: true }).selectOption({ label: "House" });
  await dialog.locator('[name="title"]').fill("Fix the roof");
  await dialog.locator('[name="status"]').selectOption("idea", { force: true });
  await page.waitForFunction(() => Object.values(localStorage).some((value) => value.includes("Fix the roof") && value.includes('"idea"')));
  page.on("dialog", (one) => one.accept());
  await page.reload();
  await open();
  await dialog.getByRole("button", { name: "Restore draft" }).click();
  await expect(dialog.getByLabel("Project", { exact: true }).locator("option:checked")).toHaveText("House");
  await expect(dialog.locator('[name="title"]')).toHaveValue("Fix the roof");
  await expect(dialog.locator('[name="status"]')).toHaveValue("idea");
  await dialog.getByRole("button", { name: "Create card" }).click();
  await expect.poll(async () => (await stored(app.house, "Fix the roof"))?.status).toBe("idea");
});
