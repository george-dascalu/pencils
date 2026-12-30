// Project settings are pages, not dialogs (AGENTS.md: dialogs only for major workflows):
// one page per section with history and deep links, saves that touch only their own section,
// saves as they change (leaving saves a field being typed in), conflict protection against
// concurrent edits, and every page laid out without overflow on desktop and phones in both
// themes. Set SETTINGS_A11Y=1 to add axe checks of every page.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";
import { showSettingsSection, openSettingsPage, settingsSaved } from "../helpers/menu-controls.mjs";
import { Auth } from "../../server/auth.js";
import { settingsPages } from "../../public/settings-sections.js";

const app = useCustomApp({
  seed: async (store, app) => {
    const notes = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-settings-notes-"));
    app.cleanup.push(notes);
    await fs.writeFile(path.join(notes, "one.md"), "---\nid: note-1\ntitle: External note\n---\nNotes.");
    const project = await store.createProject({ title: "Settings project" });
    await store.createTask(project.id, { title: "Existing task" });
    return { project, notes };
  },
  server: (store, app) => ({ auth: new Auth(store, "local", "George"), sources: { env: { OBSIDIAN_ROOT: app.notes } } }),
});
test.use({ viewportSize: { width: 1600, height: 1000 } });

const hash = (section, detail = "") => `#project/${app.project.id}/settings/${section}${detail ? `/${detail}` : ""}`;
const atHash = (page, h) => page.waitForFunction((h) => location.hash === h, h);
const snapshot = () => app.store.snapshot(app.project.id);
async function open(page, id = "general") {
  await page.goto(`${app.base}/${hash(id)}`);
  await page.locator(".settings-loading").waitFor({ state: "detached" });
}
async function section(page, id) {
  await showSettingsSection(page, id);
  await atHash(page, hash(id));
}
const save = settingsSaved;
const title = (page) => page.locator('#project-form [name="title"]');

test("Project settings opens on General as a page, and saving General keeps the workflow and teams", { tag: "@gate" }, async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  // Since 0.19.31 one Settings button in the top bar opens the Settings page on the project's General.
  await openSettingsPage(page);
  await title(page).waitFor();
  expect(new URL(page.url()).hash).toBe(hash("general"));
  await expect(page.locator(".project-settings-tools, dialog")).toHaveCount(0);
  await expect(page.locator(".settings-navigation a")).toHaveCount(settingsPages.length);
  await expect(page.locator(".settings-navigation").getByText("Templates", { exact: true })).toHaveCount(0);
  await expect(page.locator(".structure-editor"), "No workflow duplicated on General").toHaveCount(0);

  const initial = (await snapshot()).project;
  await title(page).fill("Renamed project");
  // Settings save as they change: leaving the page saves the field being typed in.
  await page.locator('[data-settings-section="workflow"]').click();
  await atHash(page, hash("workflow"));
  await expect.poll(async () => (await snapshot()).project.title).toBe("Renamed project");
  const saved = (await snapshot()).project;
  expect(saved.schema, "General save preserves the workflow").toEqual(initial.schema);
  expect(saved.teams).toEqual(initial.teams);
});

test("browser Back saves the field being typed in", { tag: "@gate" }, async ({ page }) => {
  await open(page, "teams");
  await section(page, "general");
  await title(page).fill("Saved on the way back");
  await page.goBack();
  await atHash(page, hash("teams"));
  await expect.poll(async () => (await snapshot()).project.title).toBe("Saved on the way back");
});

test("Workflow and Hierarchy save separately without overwriting each other", async ({ page }) => {
  await open(page);
  await section(page, "workflow");
  await expect(page.locator(".hierarchy-editor")).toBeHidden();
  await page.locator('[data-workflow-status="todo"] [data-status-name]').fill("Ready");
  await save(page);
  expect((await snapshot()).project.schema.status_labels.todo).toBe("Ready");
  await section(page, "hierarchy");
  await expect(page.locator("[data-workflow-section]")).toBeHidden();
  await page.locator("#workflow-form [data-type-input]").fill("idea");
  await page.locator("#workflow-form [data-type-add]").click();
  await save(page);
  const schema = (await snapshot()).project.schema;
  expect(schema.types).toContain("idea");
  expect(schema.status_labels.todo).toBe("Ready");
});

test("a custom field survives another page, Back and a reload", async ({ page }) => {
  await open(page);
  await section(page, "fields");
  await page.locator("[data-settings-add-field]").click();
  await page.locator("[data-field-name]").fill("Release train");
  await page.locator("[data-field-type]").selectOption("select");
  await page.locator("[data-field-options]").fill("Alpha\nBeta");
  await save(page);
  expect((await snapshot()).project.schema.fields[0].options).toEqual(["Alpha", "Beta"]);
  await section(page, "teams");
  await expect(page.locator("#settings-page-title")).toHaveText("People");
  expect((await snapshot()).project.schema.fields[0].name).toBe("Release train");
  await page.goBack();
  await atHash(page, hash("fields"));
  await page.reload();
  await expect(page.locator("[data-field-name]")).toHaveValue("Release train");
});

test("an Obsidian source is set up on its own page, syncs, and its edit page survives a reload", async ({ page }) => {
  await open(page);
  await section(page, "sources");
  // Its two buttons are one height, 8px apart.
  const [add, sync] = await Promise.all(["new", "diagnostics"].map((name) => page.locator(`[data-source-action="${name}"]`).boundingBox()));
  expect(sync.x - add.x - add.width).toBeGreaterThanOrEqual(8);
  expect([sync.y, sync.height]).toEqual([add.y, add.height]);
  await page.locator('[data-source-action="new"]').click();
  await atHash(page, hash("sources", "new"));
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.locator('#source-config [name="name"]').fill("Obsidian notes");
  await page.locator('#source-config [type="submit"]').click();
  await page.locator('[data-source-action="sync"]').click();
  await expect(page.getByText(/Up to date · 1 record$|Up to date · 1 record ·/)).toBeVisible();
  await expect(page.locator(".source-card h3 small")).toHaveText("Obsidian folder");
  await page.locator('[data-source-action="edit"]').click();
  await page.locator("#source-config").waitFor();
  const editUrl = page.url();
  await page.reload();
  await page.locator("#source-config").waitFor();
  expect(page.url()).toBe(editUrl);
  await expect(page.locator('#source-config [name="name"]')).toHaveValue("Obsidian notes");
  await page.locator("[data-settings-parent]").click();
  await atHash(page, hash("sources"));
});

test("Import notes, in Connections, turns a local Markdown note into a task", async ({ page }) => {
  // The link from before F0.24-16 opens the section that Import notes is in now.
  await page.goto(`${app.base}/${hash("import")}`);
  await expect(page.locator("#settings-page-title")).toHaveText("Connections");
  await page.locator('#settings-import [name="notes"]').setInputFiles({ name: "Local note.md", mimeType: "text/markdown", buffer: Buffer.from("# Imported locally\nA note.") });
  await expect(page.getByText("1 note selected", { exact: true })).toBeVisible();
  const before = (await snapshot()).tasks.length;
  await page.locator('#settings-import [type="submit"]').click();
  await expect(page.getByText("Imported 1 note as a card.", { exact: true })).toBeVisible();
  expect((await snapshot()).tasks.length).toBe(before + 1);
});

test("automation rules are added, edited, enabled and applied on the page", async ({ page }) => {
  await open(page);
  await section(page, "automation");
  await page.locator('[data-automation="add"]').click();
  await page.locator('#automation-form [name="name"]').fill("Important tasks");
  await page.locator('#automation-form [name="value"]').selectOption("high");
  await page.locator("#automation-form .dialog-foot button:last-child").click();
  await page.locator('[data-automation="preview"]').waitFor();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.locator('[data-automation="edit"]').click();
  await page.locator('#automation-form [name="name"]').fill("Updated rule");
  await page.locator('#automation-form [name="value"]').selectOption("urgent");
  await page.locator('#automation-form [type="submit"]').click();
  await expect(page.getByRole("heading", { name: "Updated rule", exact: true })).toBeVisible();
  await expect(page.locator('[data-automation="edit"]')).toHaveCount(1);
  // The rule reads as a sentence, and its buttons don't touch.
  await expect(page.locator(".source-card > p")).toHaveText("When you run it, set Priority to Urgent. Off.");
  const [edit, preview] = await Promise.all(["edit", "preview"].map((name) => page.locator(`[data-automation="${name}"]`).boundingBox()));
  expect(preview.x - edit.x - edit.width).toBeGreaterThanOrEqual(8);
  await page.locator('[data-automation="toggle"]').click();
  await expect(page.getByRole("button", { name: "Disable", exact: true })).toBeVisible();
  await page.locator('[data-automation="preview"]').click();
  await page.locator("#automation-apply").click();
  await page.locator("dialog").waitFor({ state: "detached" });
  await page.locator('[data-automation="preview"]').waitFor();
  const tasks = (await snapshot()).tasks.filter((t) => !t.source);
  expect(tasks.length).toBeGreaterThan(0);
  expect(tasks.filter((t) => t.priority !== "urgent")).toEqual([]);
});

test("Diagnostics rebuilds the search index", async ({ page }) => {
  await open(page);
  await section(page, "diagnostics");
  await page.locator("[data-settings-rebuild]").click();
  await expect(page.getByText("Search index rebuilt.", { exact: true })).toBeVisible();
});

test("a stale settings page does not overwrite a concurrent project edit", async ({ page }) => {
  await open(page);
  await title(page).fill("Unsaved change");
  const fresh = (await snapshot()).project;
  await app.store.updateProject(app.project.id, { revision: fresh.revision, body: "Changed outside this browser" });
  await title(page).blur();
  await expect(page.locator("[data-settings-save-state]")).toHaveText("Not saved");
  await expect(page.getByRole("button", { name: "Load the saved values" }), "beside the reason").toBeVisible();
  expect((await snapshot()).project.body).toBe("Changed outside this browser");
  expect((await snapshot()).project.title).toBe(fresh.title);
  await page.reload();
  await page.locator("#project-form").waitFor();
});

for (const width of [1600, 390]) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewportSize: { width, height: 1000 } });

    test("every settings section is a page without horizontal overflow in both themes", { tag: "@gate" }, async ({ page }) => {
      await open(page);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((t) => window.PencilsAppearance.write({ theme: t }), theme);
        for (const [id] of settingsPages) {
          await section(page, id);
          await expect(page.locator("dialog"), `${id} is a page`).toHaveCount(0);
          if (id === "workflow") await expect(page.locator(".structure-editor")).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${id}: no horizontal page overflow at ${width}`).toBe(true);
          if (process.env.SETTINGS_A11Y === "1") {
            const result = await new AxeBuilder({ page }).include(".project-settings-layout").analyze();
            expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${id}: accessible settings`).toEqual([]);
          }
        }
        await section(page, "general");
      }
    });
  });
}
