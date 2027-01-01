// Owner request, 2 November 2026: a wider new-project dialog with Details, Card types and Workflow steps.
// Data sources are step 2 since F0.24-67.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { clickControl } from "../helpers/menu-controls.mjs";
import { newCard } from "../helpers/new-card.mjs";

const app = useApp(async store => {
  const organisation = await store.createOrganisation({ title: "Studio", people: [{ id: "alice", name: "Alice" }, { id: "bob", name: "Bob" }], teams: [{ id: "design", name: "Design", members: ["alice"] }] });
  const other = await store.createOrganisation({ title: "Other studio" });
  const project = await store.createProject({ title: "Existing project", organisation: organisation.id });
  await store.createProject({ title: "Recipes", key: "REC", organisation: organisation.id });
  return { organisation, other, project };
});
async function open(page) {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await clickControl(page.locator('.sidebar [data-action="project-new"]'));
  return page.locator("#project-form");
}
const next = form => form.getByRole("button", { name: "Next", exact: true }).click();

onDevices(["desktop", "ipad", "phone"], () => test("project setup keeps details, people, types and workflow between steps and creates once", { tag: "@gate" }, async ({ page, device }) => {
  const form = await open(page), posts = [];
  page.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/api/projects")) posts.push(r.postDataJSON()); });
  await expect(form).toHaveAttribute("data-step", "1");
  const dialog = page.locator(".project-create-dialog"), rect = await dialog.boundingBox();
  expect(rect.width).toBeGreaterThan(Math.min(900, page.viewportSize().width - 40));
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize().width);
  await expect(dialog).toHaveCSS("overflow", "hidden");
  if (device !== "desktop") expect(await page.evaluate(() => document.activeElement.matches("input, textarea"))).toBe(false);
  await form.getByLabel("Project name", { exact: true }).fill(`New ${device} project`);
  await form.getByLabel("Project key", { exact: false }).fill(`NEW${device[0].toUpperCase()}`);
  // Bob is in no team; the Design team adds Alice (F0.21-72).
  await form.getByRole("checkbox", { name: "Bob", exact: true }).check();
  await form.locator("[data-project-team-add]").selectOption("design");
  await expect(form.getByRole("checkbox", { name: "Alice", exact: true })).toBeChecked();
  await expect(form.locator("[data-project-team-add]"), "the menu is ready for another team").toHaveValue("");
  if (device !== "desktop") expect((await form.locator('.team-members label').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
  await form.getByLabel("Description", { exact: true }).fill("A project with its own rules.");
  await next(form);
  await expect(form).toHaveAttribute("data-step", "2");
  await expect(form.getByText("Cards of this project")).toBeVisible();
  await expect(form.locator("[data-types-section]")).toBeHidden();
  await expect(form.locator("[data-workflow-section]")).toBeHidden();
  for (const step of await form.locator(".project-steps .button").all()) expect(await step.evaluate((el) => el.scrollWidth - el.clientWidth), "the name of a step fits its button").toBeLessThanOrEqual(0);
  const source = form.locator("[data-source-choice]").first();
  if (device !== "desktop") expect((await source.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await form.locator(".dialog-body").evaluate((el) => el.scrollWidth - el.clientWidth), "no sideways scroll").toBeLessThanOrEqual(1);
  await next(form);
  await expect(form).toHaveAttribute("data-step", "3");
  await expect(form.getByText("Cards of this project")).toBeHidden();
  await expect(form.locator("[data-types-section]")).toBeVisible();
  await expect(form.locator("[data-workflow-section]")).toBeHidden();
  if (device !== "desktop") expect(await page.evaluate(() => document.activeElement.matches("input, textarea"))).toBe(false);
  await form.getByLabel("New type name", { exact: true }).fill("initiative");
  await form.getByRole("button", { name: "Add a type", exact: true }).click();
  await form.getByRole("button", { name: "Remove bug", exact: true }).click();
  await form.locator("[data-hierarchy-mode]").selectOption("enforced");
  await next(form);
  await expect(form).toHaveAttribute("data-step", "4");
  await expect(form.locator("[data-types-section]")).toBeHidden();
  await expect(form.locator("[data-workflow-section]")).toBeVisible();
  if (device !== "desktop") expect(await page.evaluate(() => document.activeElement.matches("input, textarea"))).toBe(false);
  await form.getByLabel("New status name", { exact: true }).fill("Blocked");
  await form.getByRole("button", { name: "Add a status", exact: true }).click();
  if (device !== "desktop") expect(await page.evaluate(() => document.activeElement.matches("input, textarea"))).toBe(false);
  await form.locator('[data-workflow-status="backlog"] [data-status-name]').fill("Ideas");
  await form.locator('[data-workflow-status="review"] [data-status-initial]').check();
  await clickControl(form.locator('[data-workflow-status="todo"] [data-status-remove]'));
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await form.getByRole("button", { name: "Back", exact: true }).click();
  await expect(form.locator(".type-table")).toContainText("Initiative");
  await expect(form.locator("[data-hierarchy-mode]")).toHaveValue("enforced");
  for (const _ of [1, 2]) await form.getByRole("button", { name: "Back", exact: true }).click();
  for (const name of ["Alice", "Bob"]) await expect(form.getByRole("checkbox", { name, exact: true })).toBeChecked();
  await expect(form.getByLabel("Description", { exact: true })).toHaveValue("A project with its own rules.");
  await next(form); await next(form); await next(form);
  expect(posts).toHaveLength(0);
  await form.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toHaveLength(1);
  const created = (await app.store.list(app.organisation.id)).projects.find(p => p.title === `New ${device} project`);
  expect(created.people).toEqual(["bob", "alice"]);
  expect(created.teams).toEqual([]);
  expect(created.schema.types).toContain("initiative");
  expect(created.schema.types).not.toContain("bug");
  expect(created.schema.hierarchy.mode).toBe("enforced");
  expect(created.schema.status_labels.backlog).toBe("Ideas");
  expect(created.schema.initial_status).toBe("review");
  expect(created.schema.statuses).toEqual(["backlog", "in-progress", "review", "done", "blocked"]);
  // The new project's cards use its own workflow at once.
  if (device === "desktop") {
    // The dialog closes before the new project opens.
    await page.locator(".breadcrumb strong").filter({ hasText: `New ${device} project` }).waitFor();
    await newCard(page);
    await expect.poll(() => page.locator("#task-form [name=status] option").evaluateAll((els) => els.map((el) => el.value))).toEqual(created.schema.statuses);
  }
}));

test("project setup validates each step, resets people on organisation change and preserves edits after a failed create", async ({ page }) => {
  const form = await open(page);
  await next(form);
  await expect(form).toHaveAttribute("data-step", "1");
  await expect(form.locator(".dialog-body > .form-error[role=alert]")).toBeVisible();
  await form.locator('[name="title"]').fill("Retry project");
  await form.locator('[name="key"]').fill("1invalid");
  await next(form);
  await expect(form).toHaveAttribute("data-step", "1");
  await form.locator('[name="key"]').fill("TRY");
  await form.locator('[data-project-person="alice"]').check();
  await form.locator('[name="organisation"]').selectOption(app.other.id);
  await expect(form.locator('[name="people"]')).toHaveValue("[]");
  await next(form); await next(form);
  // The last type stays.
  while (await form.locator("[data-type-remove]:not(:disabled)").count()) await form.locator("[data-type-remove]").first().click();
  await expect(form.locator("[data-type-remove]")).toHaveCount(1);
  await next(form);
  await page.route("**/api/projects", route => route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "Project key already used." } }) : route.continue());
  await form.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(form.locator(".dialog-body > .form-error[role=alert]")).toContainText("Project key already used");
  await expect(form.getByRole("button", { name: "Create project", exact: true })).toBeEnabled();
  for (const _ of [1, 2, 3]) await form.getByRole("button", { name: "Back", exact: true }).click();
  await expect(form.locator('[name="title"]')).toHaveValue("Retry project");
});

test("a project draft restores every step without creating a project", async ({ page }) => {
  let form = await open(page);
  const before = (await app.store.list(app.organisation.id)).projects.length;
  await form.locator('[name="title"]').fill("Restored project");
  await form.locator('[data-project-person="bob"]').check();
  await form.locator('[name="title"]').press("Enter");
  await expect(form).toHaveAttribute("data-step", "2");
  await form.locator("[data-source-choice]").first().selectOption("all");
  await next(form);
  await form.getByLabel("New type name", { exact: true }).fill("research");
  await form.getByRole("button", { name: "Add a type", exact: true }).click();
  await next(form);
  await form.locator("[data-workflow-rules]").check();
  // Reload keeps the existing browser draft without submitting a partial project.
  page.once("dialog", dialog => dialog.accept());
  await page.reload();
  await clickControl(page.locator('.sidebar [data-action="project-new"]'));
  form = page.locator("#project-form");
  await form.locator("[data-feature=form-restore]").click();
  await expect(form).toHaveAttribute("data-step", "1");
  await expect(form.locator('[name="title"]')).toHaveValue("Restored project");
  await expect(form.locator('[data-project-person="bob"]')).toBeChecked();
  await next(form);
  await expect(form.locator("[data-source-choice]").first()).toHaveValue("all");
  await next(form);
  await expect(form.locator(".type-table")).toContainText("Research");
  await next(form);
  await expect(form.locator("[data-workflow-rules]")).toBeChecked();
  expect((await app.store.list(app.organisation.id)).projects).toHaveLength(before);
});

// Owner report (F0.22-92): on iPad the Workflow step's status rows ran past the dialog, cutting off
// Remove, and removing a status jumped the step back to its top.
onDevices(["ipad", "desktop"], () => test("the Workflow step's status rows fit the dialog and removing one keeps your place", async ({ page }) => {
  const form = await open(page);
  await form.locator('[name="title"]').fill("Fitting project");
  await next(form); await next(form); await next(form);
  await expect(form).toHaveAttribute("data-step", "4");
  const body = form.locator(".dialog-body");
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth), "no sideways scroll").toBeLessThanOrEqual(1);
  const edge = await body.evaluate((el) => el.getBoundingClientRect().right);
  for (const more of await form.locator("[data-workflow-status] .board-menu > summary").all()) expect((await more.boundingBox()).x + (await more.boundingBox()).width).toBeLessThanOrEqual(edge);
  // The table of moves makes the step longer than the dialog.
  await form.locator("[data-workflow-rules]").check();
  const before = await body.evaluate((el) => (el.scrollTop = 120, el.scrollTop));
  expect(before, "the step scrolls").toBeGreaterThan(60);
  await clickControl(form.locator('[data-workflow-status="review"] [data-status-remove]'));
  await expect(form.locator('[data-workflow-status="review"]')).toHaveCount(0);
  expect(Math.abs((await body.evaluate((el) => el.scrollTop)) - before), "the step stays where it was").toBeLessThan(60);
}));

// Owner requests (F0.22-93, F0.22-94): the key is checked as you type, a taken key names the project using it,
// and Details is compact, with the people listed down the right of the name, key and organisation.
test("the project key is checked as you type and names the project using it", async ({ page }) => {
  const form = await open(page), key = form.locator('[name="key"]'), status = form.locator("[data-key-status]");
  await form.locator('[name="title"]').fill("Cooking");
  await key.fill("rec");
  await expect(status).toHaveText("REC is used by Recipes.");
  await expect(key).toHaveAttribute("aria-invalid", "true");
  await next(form);
  await expect(form).toHaveAttribute("data-step", "1");
  await expect(form.locator(".dialog-body > .form-error[role=alert]")).toHaveText("REC is used by Recipes.");
  await key.fill("1x");
  await expect(status).toHaveText("Use 2–12 letters or digits, starting with a letter.");
  await key.fill("CKG");
  await expect(status).toBeEmpty();
  await expect(key).not.toHaveAttribute("aria-invalid", "true");
  await next(form);
  await expect(form).toHaveAttribute("data-step", "2");
});

onDevices(["desktop", "ipad", "phone"], () => test("Details is compact, with the people listed beside the name, key and organisation", async ({ page, device }) => {
  const form = await open(page);
  const box = (selector) => form.locator(selector).boundingBox();
  const [name, key, organisation, people] = await Promise.all(['[name="title"]', '[name="key"]', '[name="organisation"]', ".project-people-settings"].map(box));
  const names = await form.locator(".project-people-settings .team-members label").evaluateAll((labels) => labels.map((l) => l.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y) })));
  expect(names.length).toBe(2);
  expect(names[1].x, "one person per line").toBe(names[0].x);
  expect(names[1].y).toBeGreaterThan(names[0].y);
  expect(key.y, "key under the name").toBeGreaterThan(name.y);
  expect(organisation.y, "organisation under the key").toBeGreaterThan(key.y);
  if (device === "phone") expect(people.y, "people under the organisation on phones").toBeGreaterThan(organisation.y);
  else {
    expect(people.x, "people to the right").toBeGreaterThanOrEqual(Math.max(name.x + name.width, organisation.x + organisation.width));
    expect(Math.abs(people.y - name.y), "people start level with the name").toBeLessThan(40);
  }
  expect((await box("#project-step-1")).width, "the step's heading is for screen readers only").toBeLessThanOrEqual(1);
  await expect(form.getByText("Leave blank to generate", { exact: false })).toBeHidden();
  await expect(form.getByText("The people who can be assigned", { exact: false })).toBeHidden();
  if (device !== "phone") expect(await form.locator(".dialog-body").evaluate((el) => el.scrollHeight - el.clientHeight), "Details fits without scrolling").toBeLessThanOrEqual(1);
}));
