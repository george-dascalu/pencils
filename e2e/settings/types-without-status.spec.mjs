// A project says for each card type if its cards have a status. A card without one is in no count and no Kanban column.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { newCard } from "../helpers/new-card.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Garden", key: "GAR", schema: { types: ["task", "idea"] } });
  const { id } = project;
  return {
    project: id,
    pond: await store.createTask(id, { title: "A pond", type: "idea", status: "review" }),
    dig: await store.createTask(id, { title: "Dig the bed", type: "task", status: "todo" }),
    plant: await store.createTask(id, { title: "Plant the tree", type: "task", status: "done" }),
  };
});
const open = (page, view) => page.goto(`${app.base}/#project/${app.project}/${view}`);
const now = async (card) => (await app.store.children(app.project, "tasks")).items.find(({ id }) => id === card.id);
const settings = async (change) => { const { project } = await app.store.snapshot(app.project); await app.store.updateProject(app.project, { revision: project.revision, schema: { ...project.schema, types_no_status: undefined, ...change } }); };
const shown = (locator) => locator.evaluate((el) => getComputedStyle(el).visibility === "visible" && el.getClientRects().length > 0);

onDevices(["desktop", "phone"], () => {
  test("a box in Settings takes the status from a card type, and gives it back", async ({ page }) => {
    await settings({});
    await open(page, "settings/hierarchy");
    const box = page.getByRole("checkbox", { name: "Idea cards have a status" });
    await expect(box).toBeChecked();
    await box.click();
    await expect.poll(async () => (await now(app.pond)).status).toBe("");
    await expect(box).not.toBeChecked();
    // The table fits the screen.
    expect(await page.locator(".type-table").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await page.reload();
    await expect(box).not.toBeChecked();
    await box.click();
    await expect.poll(async () => (await now(app.pond)).status).toBe("review");
  });
});

test.describe("the views", () => {
  test.beforeEach(() => settings({ types_no_status: ["idea"] }));

  test("List has a group for them, Kanban leaves them out, and Table and Tree have an empty place", async ({ page }) => {
    await open(page, "list");
    const group = page.locator('[data-task-drop-value=""]');
    await expect(group.getByRole("heading", { name: /No status, 1 card/ })).toBeVisible();
    const row = group.locator(`[data-card="${app.pond.id}"]`), status = row.locator(".row-status");
    await expect(row).toBeVisible();
    expect(await shown(status)).toBe(false);
    // The other fields stay in their columns.
    const place = (card) => page.locator(`[data-card="${card.id}"] .row-priority`).boundingBox();
    expect((await place(app.pond)).x).toBe((await place(app.dig)).x);
    await open(page, "tree");
    await expect(page.locator(`[data-card="${app.pond.id}"]`)).toBeVisible();
    expect(await shown(page.locator(`[data-card="${app.pond.id}"] .row-status`))).toBe(false);
    await open(page, "table");
    const cell = page.locator("tr", { has: page.locator(`[data-id="${app.pond.id}"]`) }).locator('[title="The type of this card has no status."]');
    await expect(cell).toHaveText("");
    await open(page, "kanban");
    await expect(page.locator(`[data-card="${app.dig.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-card="${app.pond.id}"]`)).toHaveCount(0);
  });

  onDevices(["phone"], () => test("on a phone, List shows no dot of a status for them, and the titles stay in line", async ({ page }) => {
    await open(page, "list");
    await (await reveal(page.locator("#group-by"))).selectOption("priority");
    await page.getByRole("button", { name: "Close view options", exact: true }).click();
    const part = (card, name) => page.locator(`[data-card="${card.id}"] .phone-line ${name}`);
    await expect(part(app.pond, ".phone-task-title")).toBeVisible();
    expect([await shown(part(app.pond, ".task-color-dot")), await shown(part(app.dig, ".task-color-dot"))]).toEqual([false, true]);
    expect((await part(app.pond, ".phone-task-open").boundingBox()).x).toBe((await part(app.dig, ".phone-task-open").boundingBox()).x);
  }));

  test("they are in no count of Overview and in no filter for open or completed cards, and Calendar has them to plan", async ({ page }) => {
    await open(page, "overview");
    await expect(page.locator('[data-query="open"] strong')).toHaveText("1");
    await expect(page.locator('[data-query="done"] strong')).toHaveText("50%");
    await open(page, "calendar");
    await page.locator("[data-calendar-unscheduled]").click();
    await expect(page.locator(".calendar-unscheduled .agenda-task")).toHaveText([/A pond/, /Dig the bed/]);
    await open(page, "overview");
    await page.locator('[data-query="open"]').click();
    await expect(page.locator(`[data-card="${app.dig.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-card="${app.pond.id}"]`)).toHaveCount(0);
  });

  test("the card has no Status, and a next type gives it back", async ({ page }) => {
    await open(page, "list");
    await page.locator(`[data-action="task-open"][data-id="${app.pond.id}"]:visible`).first().click();
    const form = page.locator("#task-form"), status = form.getByLabel("Status", { exact: true });
    const type = async (name) => { await form.getByRole("button", { name: /^Card type/ }).click(); await form.getByRole("option", { name }).click(); };
    await expect(form.getByLabel("Assignee", { exact: true })).toBeVisible();
    await expect(status).toBeHidden();
    await form.locator(".title-input").fill("A small pond");
    await expect.poll(async () => (await now(app.pond)).title).toBe("A small pond");
    await type("Task");
    await expect(status).toBeVisible();
    await expect(status).toHaveValue("review"); // the file kept it
    await type("Idea");
    await expect(status).toBeHidden();
    await expect.poll(async () => (await now(app.pond)).status).toBe("");
    await page.locator('dialog [data-action="dialog-close"]').click();
    // The card menu has no Status too.
    await page.locator(`[data-card="${app.pond.id}"]`).click({ button: "right", position: { x: 300, y: 12 } });
    await expect(page.locator('[data-card-field="priority"]')).toBeVisible();
    await expect(page.locator('[data-card-field="status"]')).toHaveCount(0);
  });

  test("the New card form follows the chosen type", async ({ page }) => {
    await open(page, "list");
    await newCard(page);
    const form = page.locator("#task-form"), status = form.getByLabel("Status", { exact: true });
    await expect(status).toBeVisible();
    await form.getByRole("button", { name: /^Card type/ }).click();
    await form.getByRole("option", { name: "Idea" }).click();
    await expect(status).toBeHidden();
    await form.locator(".title-input").fill("A bench");
    await form.getByRole("button", { name: "Create card" }).click();
    await expect(page.locator('[data-task-drop-value=""]').getByText("A bench").or(page.locator('[data-task-drop-value=""] input[value="A bench"]')).first()).toBeVisible();
    const made = (await app.store.children(app.project, "tasks")).items.find(({ title }) => title === "A bench");
    expect([made.type, made.status]).toEqual(["idea", ""]);
  });

  test("a card cannot move into the group or out of it", async ({ page }) => {
    await open(page, "list");
    const handle = page.locator(`[data-card="${app.pond.id}"] .task-reorder-handle`), to = page.locator(`[data-card="${app.dig.id}"]`);
    await handle.hover();
    await page.mouse.down();
    const box = await to.boundingBox();
    await page.mouse.move(box.x + 60, box.y + box.height - 4, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator("#toasts")).toContainText("The card type says if a card has a status.");
    await expect(page.locator('[data-task-drop-value=""]').locator(`[data-card="${app.pond.id}"]`)).toBeVisible();
  });
});
