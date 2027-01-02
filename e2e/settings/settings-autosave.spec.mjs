// Settings save as they change (owner request T40, 1 November 2026; T72): no save bar, no Save or
// Discard buttons. A change saves its section, a change made while a save is under way is kept and
// saved after it, leaving the page saves a field still being typed in, and moving the project to
// another organisation asks first.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const other = await store.createOrganisation({ title: "Elsewhere" });
  const project = await store.createProject({ title: "Autosaved", key: "AS" });
  return { project, other };
});
const url = (section) => `${app.base}/#project/${app.project.id}/settings/${section}`;
const status = (page) => page.locator("[data-settings-save-state]");
const saved = async (id) => (await (await fetch(`${app.base}/api/projects/${id}`)).json()).project;
const organisation = async (id) => (await (await fetch(`${app.base}/api/organisations`)).json()).organisations.find((o) => o.id === id);

test("a change saves its section with no save bar", async ({ page }) => {
  await page.goto(url("general"));
  const name = page.locator('#project-form [name="title"]');
  await expect(name).toBeVisible();
  let saves = 0;
  page.on("request", (request) => request.method() === "PATCH" && saves++);
  await expect(page.locator(".settings-save-bar")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Save changes|Discard changes)$/ })).toHaveCount(0);
  await name.fill("Autosaved project");
  await name.blur();
  await expect(status(page)).toHaveText("Saved");
  await expect.poll(async () => (await saved(app.project.id)).title).toBe("Autosaved project");
  expect(saves, "one change, one save").toBe(1);
});

test("a change made while a save is under way is kept and saved after it", async ({ page }) => {
  await page.goto(url("general"));
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url => url.pathname === `/api/projects/${app.project.id}`, async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  await page.locator('#project-form [name="key"]').fill("ASYNC");
  await page.locator('#project-form [name="key"]').blur();
  await expect(status(page)).toHaveText("Saving…");
  const name = page.locator('#project-form [name="title"]');
  await name.fill("Typed during the save");
  await name.blur();
  release();
  await expect(status(page)).toHaveText("Saved");
  await expect(name, "the field keeps what was typed").toHaveValue("Typed during the save");
  await expect.poll(async () => { const p = await saved(app.project.id); return [p.title, p.key]; }).toEqual(["Typed during the save", "ASYNC"]);
});

test("a correction made while an invalid workflow is saving is saved after the rejection @gate", async ({ page }) => {
  await page.goto(url("workflow"));
  let release, requests = 0;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url => url.pathname === `/api/projects/${app.project.id}`, async (route) => {
    if (route.request().method() === "PATCH" && ++requests === 1) await held;
    await route.continue();
  });
  await page.locator('[data-workflow-status="done"] [data-status-completed]').uncheck();
  await expect.poll(() => requests).toBe(1);
  await page.locator('[data-workflow-status="review"] [data-status-completed]').check();
  release();
  await expect(status(page)).toHaveText("Saved");
  await expect.poll(async () => (await saved(app.project.id)).schema.done).toEqual(["review"]);
  await expect(page.locator("#project-form .form-error").first()).toBeHidden();
  expect(requests, "the latest correction is saved once after the failed request").toBe(2);
  await page.reload();
  await expect(page.locator('[data-workflow-status="review"] [data-status-completed]')).toBeChecked();
});

test("leaving Settings saves the field being typed in", async ({ page }) => {
  await page.goto(url("general"));
  const name = page.locator('#project-form [name="title"]');
  await name.fill("Saved on the way out");
  await page.getByRole("button", { name: "Back to project" }).click();
  await expect(page.locator("#settings-panel")).toHaveCount(0);
  await expect.poll(async () => (await saved(app.project.id)).title).toBe("Saved on the way out");
});

test("moving the project to another organisation asks first", async ({ page }) => {
  await page.goto(url("general"));
  const select = page.locator('#project-form [name="organisation"]');
  page.once("dialog", (dialog) => dialog.dismiss());
  await select.selectOption(app.other.id);
  await expect(select, "a cancelled move stays put").not.toHaveValue(app.other.id);
  expect((await saved(app.project.id)).organisation).not.toBe(app.other.id);
});

test("the organisation saves as it changes, with no Save button", async ({ page }) => {
  await page.goto(url("organisation"));
  const body = page.locator('#organisation-form [name="body"]');
  await expect(body).toBeVisible();
  await expect(page.getByRole("button", { name: "Save organisation" })).toHaveCount(0);
  const id = await page.locator("#organisation-form").getAttribute("data-id");
  await body.fill("Saved without a button.");
  await body.blur();
  await expect(status(page)).toHaveText("Saved");
  await expect.poll(async () => (await organisation(id)).body).toBe("Saved without a button.");
});

test("focus stays on the next field when a save redraws the page", async ({ page }) => {
  await page.goto(url("organisation"));
  await page.getByRole("button", { name: "Add a person", exact: true }).click();
  await page.getByLabel("Person name", { exact: true }).fill("Alice");
  await page.keyboard.press("Tab");
  const next = await page.evaluate(() => document.activeElement.dataset.personField);
  await expect(status(page)).toHaveText("Saved");
  await expect.poll(() => page.evaluate(() => document.activeElement.dataset.personField), "focus is back on the field it moved to").toBe(next);
  expect(next).toBeTruthy();
});

// Another section opened during a save would show the project from before it, and a change made
// there would be lost or undo the save.
test("a section opened during a save shows the project once the save has finished", async ({ page }) => {
  await page.goto(url("fields"));
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url => url.pathname === `/api/projects/${app.project.id}`, async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  await page.getByRole("checkbox", { name: "Start date on cards" }).uncheck();
  await expect(status(page)).toHaveText("Saving…");
  await page.locator('nav[aria-label="Settings sections"] [data-settings-section="general"]').click();
  await expect(page.locator("#settings-panel .settings-loading")).toBeVisible();
  const name = page.locator('#project-form [name="title"]');
  await expect(name, "nothing to edit until the save is in").toHaveCount(0);
  release();
  await name.fill("Changed on the next page");
  await name.blur();
  await expect(status(page)).toHaveText("Saved");
  await expect(page.locator("#project-form .form-error")).toBeHidden();
  const project = await saved(app.project.id);
  expect([project.title, project.schema.off]).toEqual(["Changed on the next page", expect.arrayContaining(["start"])]);
});

test("a view turned off and on again is saved on", async ({ page }) => {
  await page.goto(url("views"));
  const kanban = page.getByRole("switch", { name: "Kanban", exact: true });
  await kanban.uncheck();
  await expect(status(page)).toHaveText("Saved");
  await expect.poll(async () => (await saved(app.project.id)).schema.views_off ?? []).toContain("kanban");
  await kanban.check();
  await expect.poll(async () => (await saved(app.project.id)).schema.views_off ?? []).not.toContain("kanban");
});

test("a later save does not overwrite an edit made elsewhere, even one made during a save", async ({ page }) => {
  await page.goto(url("general"));
  const name = page.locator('#project-form [name="title"]');
  // The edit elsewhere lands after this save and before the page reloads the project.
  let release, armed = false, held = false;
  const gate = new Promise((resolve) => (release = resolve));
  const hold = async (route) => {
    if (route.request().method() === "PATCH") armed = true;
    else if (armed && !held) { held = true; await gate; }
    await route.continue();
  };
  await page.route(url => url.pathname === `/api/projects/${app.project.id}`, hold);
  await page.route(`**/api/projects/${app.project.id}/**`, hold);
  await name.fill("First save");
  await name.blur();
  await expect.poll(() => held).toBe(true);
  const current = await app.store.snapshot(app.project.id);
  await app.store.updateProject(app.project.id, { revision: current.project.revision, body: "Changed elsewhere" });
  release();
  await expect(status(page)).toHaveText("Saved");
  await name.fill("Second save");
  await name.blur();
  await expect(status(page)).toHaveText("Not saved");
  await expect(page.locator("[data-settings-save-problem]")).not.toBeEmpty();
  expect((await saved(app.project.id)).body).toBe("Changed elsewhere");
});

test("an edit that can't be saved says so, and leaving asks first", async ({ page }) => {
  await page.goto(url("general"));
  const key = page.locator('#project-form [name="key"]');
  await key.fill("1 bad");
  await key.blur();
  await expect(status(page)).toHaveText("Not saved");
  let asked = "";
  page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
  await page.getByRole("button", { name: "Back to project" }).click();
  await expect.poll(() => asked).toMatch(/that Pencils cannot save/);
  await expect(key).toHaveValue("1 bad");
});

test("a save that fails says so, and leaving asks first", async ({ page }) => {
  await page.goto(url("general"));
  await page.route(url => url.pathname === `/api/projects/${app.project.id}`, (route) => route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { error: "The vault is unavailable." } }) : route.continue());
  const name = page.locator('#project-form [name="title"]');
  await name.fill("Will not save");
  await name.blur();
  await expect(status(page)).toHaveText("Not saved");
  let asked = "";
  page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
  await page.getByRole("button", { name: "Back to project" }).click();
  await expect.poll(() => asked).toMatch(/that Pencils cannot save/);
  await expect(name).toHaveValue("Will not save");
});

test("leaving while a save is under way, with an edit made since, waits", async ({ page }) => {
  await page.goto(url("general"));
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url => url.pathname === `/api/projects/${app.project.id}`, async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  await page.locator('#project-form [name="body"]').fill("Changed while saving");
  await page.locator('#project-form [name="body"]').blur();
  await expect(status(page)).toHaveText("Saving…");
  const name = page.locator('#project-form [name="title"]');
  await name.fill("Made during the save");
  await page.getByRole("button", { name: "Back to project" }).click();
  await expect(page.locator("#toasts")).toContainText("Wait until Pencils saves these settings.");
  await expect(name, "still on Settings with the edit").toHaveValue("Made during the save");
  release();
  await expect.poll(async () => (await saved(app.project.id)).title).toBe("Made during the save");
});

test("adding a card type saves once", async ({ page }) => {
  await page.goto(url("hierarchy"));
  let saves = 0;
  page.on("request", (request) => request.method() === "PATCH" && saves++);
  await page.locator("#workflow-form [data-type-input]").fill("research");
  await page.locator("#workflow-form [data-type-add]").click();
  await expect(status(page)).toHaveText("Saved");
  await expect.poll(async () => (await saved(app.project.id)).schema.types).toContain("research");
  expect(saves, "one change, one save").toBe(1);
});

test("a new person or team waits for its name before the first save", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/organisation`);
  await page.locator("[data-add-person]").click();
  await expect(page.locator("[data-person]").last().locator('[data-person-field="name"]')).toHaveValue("");
  await expect(status(page)).toHaveText("");
  await page.locator("[data-person]").last().locator('[data-person-field="name"]').fill("Ines");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("Saved");
  await page.locator("[data-add-team]").click();
  await expect(status(page)).not.toHaveText("Not saved");
  await page.locator("[data-team]").last().locator("[data-team-name]").fill("Site");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("Saved");
  const saved = await app.store.getOrganisation(await page.locator("#organisation-form").getAttribute("data-id"));
  expect(saved.people.map((p) => p.name)).toContain("Ines");
  expect(saved.teams.map((t) => t.name)).toContain("Site");
});

test("Show the field opens the row of a person that has no name", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/organisation`);
  await page.locator("[data-add-person]").click();
  const row = page.locator("[data-person]").last(), name = row.locator('[data-person-field="name"]');
  await row.locator("summary").click();
  await expect(name).toBeHidden();
  const live = await page.locator("[data-settings-save] [role=status]").elementHandle();
  await page.locator('#organisation-form [name="body"]').fill("Festivals on the coast");
  await page.keyboard.press("Tab");
  await page.getByRole("button", { name: "Show the field" }).click();
  await expect(name).toBeFocused();
  await name.fill("Yuki");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText("Saved");
  expect(await live.evaluate((el) => el.isConnected && el.textContent), "a screen reader follows one element").toBe("Saved");
});

// F0.24-15: a save that failed says why beside the title, which stays on the screen, with one button.
test("a failed save says why, and Try again saves it", async ({ page }) => {
  await page.goto(url("general"));
  let fail = true;
  await page.route((u) => u.pathname === `/api/projects/${app.project.id}`, (route) => fail && route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { error: "The vault is unavailable." } }) : route.continue());
  const body = page.locator('#project-form [name="body"]'), save = page.locator("[data-settings-save]");
  await body.fill("Kept until it is saved");
  await body.blur();
  await expect(save).toContainText("Not saved The vault is unavailable.");
  await expect(save).toHaveClass(/failed/);
  await expect(page.locator("#project-form .form-error"), "said once").toBeHidden();
  fail = false;
  await save.getByRole("button", { name: "Try again" }).click();
  await expect(status(page)).toHaveText("Saved");
  await expect(save.getByRole("button")).toHaveCount(0);
  expect((await app.store.snapshot(app.project.id)).project.body).toBe("Kept until it is saved");
});

test("a value that is not valid names its field, and the button goes to it", async ({ page }) => {
  await page.goto(url("general"));
  const key = page.locator('#project-form [name="key"]'), save = page.locator("[data-settings-save]");
  await key.fill("1 bad");
  await key.blur();
  await expect(save).toContainText("Not saved Project key: ");
  await page.locator("#settings-page-title").click();
  await save.getByRole("button", { name: "Show the field" }).click();
  await expect(key).toBeFocused();
  await key.fill("OK2");
  await key.blur();
  await expect(status(page)).toHaveText("Saved");
});

test("after a conflict, the button loads what the other person saved", async ({ page }) => {
  await page.goto(url("general"));
  const name = page.locator('#project-form [name="title"]'), save = page.locator("[data-settings-save]");
  await name.fill("Mine");
  const fresh = (await app.store.snapshot(app.project.id)).project;
  await app.store.updateProject(app.project.id, { revision: fresh.revision, title: "Theirs" });
  await name.blur();
  await expect(status(page)).toHaveText("Not saved");
  await save.getByRole("button", { name: "Load the saved values" }).click();
  await expect(name).toHaveValue("Theirs");
  await expect(status(page)).toHaveText("");
  await name.fill("Mine after theirs");
  await name.blur();
  await expect(status(page)).toHaveText("Saved");
});

// A save draws the page again. The control under a press stays in the page, so the click counts (F0.24-92).
for (const [name, path, file] of [
  ["a project", () => `#project/${app.project.id}/settings/hierarchy`, /\/api\/projects\/[^/]+$/],
  ["an organisation", () => `#organisation/${app.other.id}/settings/organisation`, /\/api\/organisations\/[^/]+$/],
]) onDevices(["desktop", "phone"], () => test(`a press that begins before the save of ${name} ends still counts`, async ({ page }) => {
  await page.goto(`${app.base}/${path()}`);
  const panel = page.locator("#settings-panel"), target = panel.locator("summary, input[type=checkbox]").locator("visible=true").last();
  await expect(target).toBeVisible();
  let release;
  const held = new Promise((done) => (release = done));
  await page.route((url) => file.test(url.pathname), async (route) => { if (route.request().method() === "PATCH") await held; await route.continue(); });
  await target.evaluate((el) => { el.addEventListener("click", () => (window.clicked = true)); });
  if (name === "a project") await panel.getByRole("checkbox", { name: /cards have a status/ }).first().click();
  else { await panel.locator('[name="title"]').fill(`Elsewhere ${Date.now()}`); await panel.locator('[name="title"]').blur(); }
  await expect(status(page)).toHaveText("Saving…");
  await target.hover();
  await page.mouse.down();
  release();
  await expect(status(page)).toHaveText("Saved");
  await page.mouse.up();
  expect(await page.evaluate(() => window.clicked)).toBe(true);
}));
