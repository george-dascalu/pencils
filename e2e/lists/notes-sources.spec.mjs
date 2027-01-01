// A folder or a tag of Obsidian is a data source (F0.24-64): its notes show as read-only cards in each view of a project that chooses it.
import fs from "node:fs/promises";
import path from "node:path";
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";

let vault;
const app = useCustomApp({
  seed: async (store) => {
    vault = `${store.root}-notes`;
    await fs.mkdir(path.join(vault, "Reading"), { recursive: true });
    await fs.writeFile(path.join(vault, "Reading/Dune.md"), "---\nstatus: Reading\nstart: 2026-11-02\ndue: 2026-11-04\npriority: high\ntags: [book]\n---\nA desert.");
    await fs.writeFile(path.join(vault, "Reading/Emma.md"), "---\nstatus: finished\n---\n");
    await fs.writeFile(path.join(vault, "Reading/Plain.md"), "No properties.");
    await fs.writeFile(path.join(vault, "Idea.md"), "An #idea for later.");
    const garden = await store.createProject({ title: "Garden", key: "GAR" });
    await store.createTask(garden.id, { title: "Dig the bed", status: "todo", due: "2026-11-02" });
    return { garden, week: await store.createProject({ title: "My week", data_sources: [{ id: garden.id, show: "open" }] }) };
  },
  server: () => ({ sources: { env: { OBSIDIAN_ROOT: vault } } }),
});
test.beforeAll(async () => {
  const send = async (method, url, body) => (await fetch(`${app.base}/api${url}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const { id } = await send("POST", "/organisations/o-default/data-sources", { kind: "notes", title: "Books", folder: "Reading" });
  await send("PATCH", `/projects/${app.week.id}`, { data_sources: [{ id: app.garden.id, show: "open" }, { id }], revision: app.week.revision });
});
test.afterAll(() => fs.rm(vault, { recursive: true, force: true }));
async function open(page, view) {
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00"));
  await page.goto(`${app.base}/#project/${app.week.id}/${view}`);
}
const details = (page, title = "Dune") => page.getByRole("dialog", { name: title });

test("a person adds a list of notes by a folder or a tag, and a wrong folder says so", async ({ page }) => {
  await open(page, "settings/data-sources");
  await page.getByRole("button", { name: "Add a note list" }).click();
  const form = page.locator("#data-source-form"), add = form.getByRole("button", { name: "Add the note list" });
  await form.getByLabel("Note list name").fill("Ideas");
  await add.click();
  await expect(form.getByRole("alert")).toContainText("Enter a folder, a tag, or both");
  await form.getByLabel("Folder").fill("../elsewhere");
  await add.click();
  await expect(form.getByRole("alert")).toContainText("folder of this vault");
  await form.getByLabel("Folder").fill("Nowhere");
  await add.click();
  await expect(form.getByRole("alert")).toContainText('no folder "Nowhere"');
  await form.getByLabel("Folder").fill("Reading");
  await form.getByLabel("Tag").fill("idea");
  await add.click();
  await expect(page.locator("[data-source]", { hasText: "Ideas" })).toContainText("Notes of Obsidian in Reading with the tag #idea, read-only");
  // An empty field takes the folder away.
  await page.locator("summary[aria-label='More for Ideas']").click();
  await page.getByRole("button", { name: "Change the note list" }).click();
  await expect(form.getByLabel("Tag")).toHaveValue("idea");
  await form.getByLabel("Folder").fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toHaveCount(0);
  await page.locator(".settings-navigation a", { hasText: "Project sources" }).click();
  await page.getByRole("switch", { name: "Ideas" }).click();
  await expect(page.locator("[data-settings-save]")).toHaveText("Saved");
  await open(page, "list");
  await expect(page.locator(".task-row", { hasText: "Idea" })).toBeVisible();
  await open(page, "settings/data-sources");
  await page.locator("summary[aria-label='More for Ideas']").click();
  await page.getByRole("button", { name: "Delete the note list" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete the note list" }).click();
  await expect(page.locator("[data-source]", { hasText: "Ideas" })).toHaveCount(0);
  expect(await fs.readFile(path.join(vault, "Idea.md"), "utf8")).toBe("An #idea for later.");
});

test("a text that a person types is safe when the cards of a new list come late", async ({ page }) => {
  await open(page, "settings/data-sources");
  await page.getByRole("button", { name: "Add a note list" }).click();
  const form = page.locator("#data-source-form");
  await form.getByLabel("Note list name").fill("Late");
  await form.getByLabel("Tag").fill("idea");
  let go;
  const late = new Promise((done) => { go = done; });
  await page.route(new RegExp(`/api/projects/${app.week.id}(/delta|\\?|$)`), async (route) => { await late; await route.continue(); });
  const made = page.waitForResponse((answer) => answer.request().method() === "POST" && answer.url().endsWith("/data-sources"));
  await form.getByRole("button", { name: "Add the note list" }).click();
  await made;
  await page.evaluate((id) => { location.hash = `project/${id}/list`; }, app.week.id);
  const field = page.locator(".task-row", { hasText: "GAR-1" }).locator(".task-title");
  await field.fill("Dig the bed at");
  // The list of changes asks for all the cards: the page has them with the second answer.
  const all = page.waitForResponse((answer) => new RegExp(`/api/projects/${app.week.id}(\\?|$)`).test(answer.url()));
  go();
  await (await all).finished();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(field).toHaveValue("Dig the bed at");
  await expect(field).toBeFocused();
  await page.unrouteAll();
  await page.keyboard.press("Escape");
});

test("Copy ID gives the path of a note", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "list");
  await page.locator(".task-row", { hasText: "Dune" }).locator(".task-type").first().click({ button: "right" });
  await page.locator('[data-card-action="copy-id"]').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Reading/Dune.md");
});

test("List shows a note with its own status, and a press shows its properties and a link to Obsidian", async ({ page }) => {
  await open(page, "list");
  const row = page.locator(".task-row", { hasText: "Dune" });
  await expect(row.locator(".row-status .field-chip")).toHaveText("Reading");
  await expect(row.locator(".row-fields").getByLabel("Status for Dune")).toBeDisabled();
  await expect(row).not.toContainText("ds-"); // a note has no ID
  const title = async (name) => (await page.locator(".task-row", { hasText: name }).locator(".row-title").boundingBox()).x;
  expect(await title("Dune")).toBe(await title("Dig the bed"));
  await row.locator('[data-action="task-open"]:visible').first().click();
  await expect(details(page)).toContainText("Reading/Dune.md · Reading");
  for (const line of ["High priority", "Starts 2 Nov 2026", "Due 4 Nov 2026", "#book", "Books (Obsidian, read-only)"]) await expect(details(page)).toContainText(line);
  await expect(details(page)).not.toContainText("A desert");
  await expect(details(page).getByRole("link", { name: "Open in Obsidian" })).toHaveAttribute("href", /^obsidian:\/\/open\?vault=.+&file=Reading%2FDune\.md$/);
});

test("Kanban, Calendar and Timeline put a note in its group and on its days", async ({ page }) => {
  await open(page, "kanban");
  await expect(page.locator('[data-drop-status="in-progress"] .kanban-card', { hasText: "Dune" }).locator(".source-badge")).toHaveText("Reading");
  await expect(page.locator('[data-drop-status="done"] .kanban-card', { hasText: "Emma" })).toBeVisible();
  const plain = page.locator('[data-drop-status="todo"] .kanban-card', { hasText: "Plain" });
  await expect(plain.locator(".task-id")).toHaveText("");
  await expect(plain.locator(".source-badge")).toHaveCount(0); // it has no status
  await open(page, "timeline");
  await expect(page.locator("[data-timeline-row]", { hasText: "Dune" }).locator("[data-timeline-task]")).toHaveAttribute("title", "2026-11-02 to 2026-11-04");
  await open(page, "calendar");
  await expect(page.locator("[data-calendar-card]", { hasText: "Dune" }).first()).toBeVisible();
});

onDevices(["phone", "ipad"], () => {
  test("the form and the details of a note fit the screen", async ({ page }) => {
    await open(page, "settings/data-sources");
    await page.getByRole("button", { name: "Add a note list" }).tap();
    const form = page.locator("#data-source-form");
    await expect(form.getByLabel("Folder")).toBeVisible();
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.keyboard.press("Escape");
    await open(page, "list");
    await page.locator(".task-row", { hasText: "Dune" }).locator('[data-action="task-open"]:visible').first().tap();
    const box = await details(page).boundingBox(), { width, height } = page.viewportSize();
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height).toBe(true);
  });
});
