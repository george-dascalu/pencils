// Settings has four groups of sections by what they change (F0.24-16): you, the open project, its
// organisation and the workspace. Without a project, or in the personal space, only the groups
// that apply are there. Old links open the section that has the setting now.
import { test, expect, useApp } from "../fixtures.mjs";
import { openSettingsPage, settingsSaved } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const studio = await store.createOrganisation({ title: "Harbour Studio", people: [{ id: "ada", name: "Ada" }, { id: "ben", name: "Ben" }, { id: "cy", name: "Cy" }], teams: [{ id: "crew", name: "Crew", members: ["ada", "ben"] }] });
  const other = await store.createOrganisation({ title: "North Pier" });
  const project = await store.createProject({ title: "Lamp tour", key: "LT", organisation: studio.id, people: ["cy"] });
  const { project: personal } = await store.personalSpace(process.env.LOCAL_USER_NAME);
  return { studio, other, project, personal };
});
const url = (section, project = app.project) => `${app.base}/#project/${project.id}/settings/${section}`;
const saved = async () => (await app.store.snapshot(app.project.id)).project;
const groups = (page) => page.locator(".settings-navigation nav").evaluate((nav) => {
  const found = [];
  for (const el of nav.children) if (el.tagName === "H2") found.push([el.textContent.trim()]); else found.at(-1).push(el.textContent.trim());
  return found;
});
const YOU = ["You", "Appearance", "Boards & pen", "Bars & lists", "Hotkeys", "Account & phone"];
const WORKSPACE = ["Workspace all projects", "Backups & accounts", "Debug"];

test("the sections are in four groups, with the names of the project and the organisation", async ({ page }) => {
  await page.goto(url("general"));
  await expect(page.locator("#settings-page-title")).toHaveText("General");
  expect(await groups(page)).toEqual([
    YOU,
    ["Lamp tour project", "General", "People", "Views", "Project sources", "Statuses", "Card types", "Card fields", "Tags", "Automation", "Connections", "Trash", "Audit log", "Archive & delete"],
    ["Harbour Studio organisation", "Details & people", "Data sources"],
    WORKSPACE,
  ]);
  // The title says what a change reaches.
  await expect(page.locator(".settings-scope")).toHaveText("Lamp tour");
  await page.locator('[data-settings-section="organisation"]').click();
  await expect(page.locator(".settings-scope")).toHaveText("Harbour Studio");
  await page.locator('[data-settings-section="backups"]').click();
  await expect(page.locator(".settings-scope")).toHaveText("Workspace");
});

test("without a project, Settings has the groups that need none", async ({ page }) => {
  await page.goto(`${app.base}/#organisation/${app.studio.id}/settings/personal`);
  await expect(page.locator("#settings-page-title")).toHaveText("Appearance");
  expect(await groups(page)).toEqual([YOU, ["Harbour Studio organisation", "Details & people", "Data sources"], WORKSPACE]);
  // A section of a project has no meaning here.
  await page.goto(`${app.base}/#organisation/${app.studio.id}/settings/tags`);
  await expect(page.locator("#settings-page-title")).toHaveText("Appearance");
});

test("the personal space has its Trash and no other project settings", async ({ page }) => {
  await page.goto(url("trash", app.personal));
  await expect(page.locator("#settings-page-title")).toHaveText("Trash");
  expect(await groups(page)).toEqual([YOU, ["Personal", "Trash"], WORKSPACE]);
});

test("People has a switch for each person, and a team adds its people in one step", async ({ page }) => {
  await page.goto(url("teams"));
  const person = (name) => page.getByRole("switch", { name, exact: true });
  await expect(person("Cy")).toBeChecked();
  await expect(person("Ada")).not.toBeChecked();
  await page.getByRole("combobox", { name: "Add a team's people" }).selectOption({ label: "Crew" });
  await settingsSaved(page);
  for (const name of ["Ada", "Ben", "Cy"]) await expect(person(name)).toBeChecked();
  await expect.poll(async () => (await saved()).people.toSorted()).toEqual(["ada", "ben", "cy"]);
});

test("a move to another organisation, in General, starts the project's people again", async ({ page }) => {
  await page.goto(url("teams"));
  const assignee = page.getByRole("combobox", { name: "Auto-assign new cards" });
  await assignee.selectOption({ label: "Cy" });
  await expect.poll(async () => (await saved()).schema.default_assignee).toBe("cy");
  await page.locator('[data-settings-section="general"]').click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("combobox", { name: "Organisation", exact: true }).selectOption({ label: "North Pier" });
  await expect.poll(async () => (await saved()).organisation).toBe(app.other.id);
  expect((await saved()).people).toEqual([]);
  expect((await saved()).schema.default_assignee).toBeUndefined();
  await expect(page.locator(".settings-nav-group").nth(2)).toHaveText("North Pier organisation");
});

test("your own fields are rows: a name, a type and a remove button", async ({ page }) => {
  await page.goto(url("fields"));
  const fields = page.getByRole("group", { name: "Your own fields" });
  await fields.getByRole("button", { name: "Add a field" }).click();
  await fields.getByRole("textbox", { name: "Field name" }).fill("Berth");
  await fields.getByRole("combobox", { name: "Field type" }).selectOption("number");
  await expect.poll(async () => (await saved()).schema.fields.map(({ name, type }) => [name, type])).toEqual([["Berth", "number"]]);
  await fields.getByRole("button", { name: "Remove field" }).click();
  await expect.poll(async () => (await saved()).schema.fields).toEqual([]);
  await expect(fields).toContainText("No fields yet.");
});

test("the command Project settings opens the project's General", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.main[data-layout-view="list"]').waitFor();
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#global-search-input").fill("Project settings");
  await page.locator("#command-results .search-result", { hasText: "Project settings" }).click();
  await expect(page.locator("#settings-page-title")).toHaveText("General");
});

test("Settings opens on Appearance from the personal space", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.personal.id}/documents`);
  await openSettingsPage(page);
  await expect(page.locator("#settings-page-title")).toHaveText("Appearance");
});
