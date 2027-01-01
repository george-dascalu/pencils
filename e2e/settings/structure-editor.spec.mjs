// Settings → Statuses and Card types are tables (F0.24-19): a row for each status or type, the
// allowed moves and parents in a table of boxes, and the diagram on request. The New project
// dialog has the same tables.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { clickControl, settingsSaved } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Lamp tour", key: "LT", schema: { statuses: ["todo", "doing", "done"], done: ["done"], types: ["epic", "task", "bug"] } });
  await store.createTask(project.id, { title: "Count the lamps", type: "task", status: "todo" });
  return { project };
});
const schema = async () => (await app.store.snapshot(app.project.id)).project.schema;
const open = async (page, section) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/${section}`);
  await expect(page.locator(".workflow-statuses, .type-table")).toBeVisible();
};
const status = (page, id) => page.locator(`[data-workflow-status="${id}"]`);
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

onDevices(["desktop", "ipad", "phone"], () => {
  test("each status is a row, its other actions are in one menu, and the allowed moves are a table", { tag: "@gate" }, async ({ page, device }) => {
    await open(page, "workflow");
    await expect(status(page, "todo").getByRole("textbox")).toHaveValue("To do");
    await expect(status(page, "todo").locator("[data-status-moves]")).toHaveText("Each status");
    await expect(page.locator(".rule-matrix"), "no table while each move is allowed").toHaveCount(0);
    // The menu: a status in use says why it stays.
    await status(page, "todo").getByLabel("More for To do").click();
    await expect(status(page, "todo").locator("[data-status-up]")).toBeDisabled();
    await expect(status(page, "todo").locator("[data-status-remove]")).toBeDisabled();
    await expect(status(page, "todo").locator("[data-status-remove]")).toContainText("1 card uses it");
    await status(page, "todo").locator("[data-status-down]").click();
    await expect(page.locator("[data-workflow-status]").first()).toHaveAttribute("data-workflow-status", "doing");
    await expect(status(page, "todo").getByLabel("More for To do"), "the row keeps the focus").toBeFocused();
    await settingsSaved(page);
    expect((await schema()).statuses).toEqual(["doing", "todo", "done"]);
    await status(page, "todo").getByLabel("More for To do").click();
    await status(page, "todo").locator("[data-status-up]").click();
    // Restrict the moves, then take one away.
    await page.getByRole("switch", { name: "Restrict status changes" }).click();
    const box = page.getByRole("checkbox", { name: "To do to Done", exact: true });
    const cell = await box.locator("xpath=ancestor::td").boundingBox();
    if (device !== "desktop") expect(Math.min(cell.width, cell.height), "a finger finds the box").toBeGreaterThanOrEqual(44);
    const mark = await box.boundingBox();
    expect(Math.abs(mark.x + mark.width / 2 - cell.x - cell.width / 2), "the box is in the middle of its cell").toBeLessThan(2);
    await box.click();
    await expect(status(page, "todo").locator("[data-status-moves]")).toHaveText("Doing");
    await settingsSaved(page);
    expect((await schema()).transitions.todo).toEqual(["doing"]);
    // A new name shows in each place at once.
    await status(page, "doing").getByRole("textbox").fill("In work");
    await expect(status(page, "todo").locator("[data-status-moves]")).toHaveText("In work");
    await expect(page.locator(".rule-matrix thead")).toContainText("In work");
    await expect(page.getByLabel("More for In work"), "also for a screen reader").toBeVisible();
    await expect(page.getByRole("checkbox", { name: "To do to In work", exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: "In work is for new cards" })).toBeVisible();
    // The diagram is there on request. The bottom bar comes back once the field has lost the focus.
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-rule-diagram="workflow"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Show as a diagram" }).click();
    await expect(page.locator('[data-rule-diagram="workflow"]')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await status(page, "doing").getByRole("textbox").fill("Doing");
    await page.getByRole("switch", { name: "Restrict status changes" }).click();
    await settingsSaved(page);
    await expect.poll(async () => (await schema()).transitions ?? null).toBe(null);
  });

  test("each card type is a row with its icon, its colours and what it can be under", { tag: "@gate" }, async ({ page, device }) => {
    await open(page, "hierarchy");
    const type = (name) => page.locator(`[data-card-type="${name}"]`);
    await expect(type("task").locator("[data-type-under]")).toHaveText("Each type");
    await expect(type("bug").getByLabel("Bug icon")).toHaveValue("bug");
    await expect(type("task").getByRole("button", { name: "Remove task" })).toBeDisabled();
    await expect(type("task").getByRole("button", { name: "Remove task" })).toHaveAttribute("title", "1 card uses this type");
    // The icon in the row is the one that is chosen.
    const before = await type("bug").locator(".type-icon-choice svg").first().innerHTML();
    await type("bug").getByLabel("Bug icon").selectOption("leaf");
    await expect.poll(() => type("bug").locator(".type-icon-choice svg").first().innerHTML()).not.toBe(before);
    await settingsSaved(page);
    expect((await schema()).type_icons).toEqual({ bug: "leaf" });
    await type("bug").getByLabel("Bug icon").selectOption("bug");
    // A rule for the parents.
    await expect(page.locator(".rule-matrix")).toHaveCount(0);
    await page.getByLabel("Rule", { exact: true }).selectOption("enforced");
    // Free keeps the rules of the table for later, so the last device's are still there.
    await page.getByRole("checkbox", { name: "Bug under Bug", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Bug under Task", exact: true }).uncheck();
    if (device !== "phone") await expect(type("bug").locator("[data-type-under]")).toHaveText("Epic");
    await settingsSaved(page);
    const { hierarchy } = await schema();
    expect(hierarchy.mode).toBe("enforced");
    expect(["epic", "task", "bug"].filter((parent) => hierarchy.children[parent].includes("bug"))).toEqual(["epic"]);
    expect(await fits(page)).toBe(true);
    // Add and remove a type.
    await page.getByLabel("New type name").fill("Site visit");
    await page.getByRole("button", { name: "Add a type" }).click();
    await expect(type("site-visit")).toContainText("Site visit");
    await page.getByRole("button", { name: "Remove site visit" }).click();
    await expect(type("site-visit")).toHaveCount(0);
    await page.getByLabel("Rule", { exact: true }).selectOption("free");
    await settingsSaved(page);
    await expect.poll(async () => (await schema()).types).toEqual(["epic", "task", "bug"]);
  });

  test("the New project dialog has the same tables, and its icons and colours are saved", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await clickControl(page.locator('.sidebar [data-action="project-new"]'));
    const form = page.locator("#project-form"), next = () => form.getByRole("button", { name: "Next", exact: true }).click();
    await form.getByLabel("Project name", { exact: true }).fill("Bridge walk");
    await next();
    await next(); // past the data sources
    await expect(form.locator(".type-table")).toBeVisible();
    await expect(form.locator(".workflow-statuses")).toBeHidden();
    await form.getByLabel("Story icon").selectOption("star");
    await next();
    await expect(form.locator(".workflow-statuses")).toBeVisible();
    await expect(form.locator(".type-table")).toBeHidden();
    expect(await form.locator(".dialog-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await form.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.locator(".project-create-dialog")).toHaveCount(0);
    await expect.poll(async () => (await app.store.list(app.project.organisation)).projects.filter((p) => p.title === "Bridge walk").at(-1)?.schema.type_icons).toEqual({ story: "star" });
  });
});

test("a name that a type cannot have is refused with the reason", async ({ page }) => {
  await open(page, "hierarchy");
  await page.getByLabel("New type name").fill("café");
  await page.getByRole("button", { name: "Add a type" }).click();
  await expect(page.locator("[data-type-error]")).toHaveText("Use letters, numbers, hyphens or underscores.");
  await expect(page.locator("[data-card-type]")).toHaveCount(3);
});

test("a box or a default keeps the focus, so the keyboard goes on from there", async ({ page }) => {
  await open(page, "workflow");
  const first = status(page, "todo").getByRole("radio"), next = status(page, "doing").getByRole("radio");
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(next).toBeChecked();
  await expect(next).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(first).toBeFocused();
  const completed = status(page, "doing").getByRole("checkbox");
  await completed.focus();
  await page.keyboard.press("Space");
  await expect(completed).toBeFocused();
  await page.keyboard.press("Space");
  await settingsSaved(page);
});

test("New project over Settings has its own controls: no id is on the page two times", async ({ page }) => {
  await open(page, "workflow");
  await page.locator(".workflow-statuses").waitFor();
  await clickControl(page.locator('.sidebar [data-action="project-new"]'));
  const form = page.locator("#project-form.project-create-form, dialog #project-form");
  await form.getByLabel("Project name", { exact: true }).fill("Bridge walk");
  for (const _ of [1, 2]) await form.getByRole("button", { name: "Next", exact: true }).click();
  await expect(form.getByLabel("Rule", { exact: true })).toBeVisible();
  await form.getByRole("button", { name: "Next", exact: true }).click();
  await expect(form.getByRole("switch", { name: "Restrict status changes" })).toBeVisible();
  const twice = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((el) => el.id).filter((id, i, all) => all.indexOf(id) !== i));
  expect(twice).toEqual([]);
});

onDevices(["desktop", "ipad", "phone"], () => test("the headings of the columns stay apart, and the page has no block of another colour", { tag: "@gate" }, async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const section of ["workflow", "hierarchy"]) {
    await open(page, section);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const heads = page.locator("#settings-panel .structure-table thead th:visible");
    await expect(heads.first()).toBeVisible();
    const gaps = await heads.evaluateAll((all) => all.map((th) => {
      const range = document.createRange();
      range.selectNodeContents(th);
      return range.getBoundingClientRect();
    }).filter((box) => box.width > 1).map((box, i, boxes) => (i ? box.left - boxes[i - 1].right : 99)));
    expect(Math.min(...gaps), section).toBeGreaterThanOrEqual(6);
    expect(await page.locator("#settings-panel .dialog-body").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  }
}));
