// The tabs edit: a change goes into the note of the card, and no text gets lost.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { OTHER_HOME, active, app, inTab, noFaults, note, openPlace, page, panel, phone, rows, settingsWindow, shot, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

useObsidian();

const openList = async () => { await openPlace("List"); await expect(rows()).toHaveCount(8, { timeout: 8000 }); };
const pick = async (row, field, name) => { await row.locator(`[data-row-field="${field}"]`).click(); await inTab().locator('button[role="option"]', { hasText: name }).click(); };
const text = (file) => fs.readFile(file, "utf8");
const projectFile = async (name) => { const folder = path.join(vault, "Pencils", "Projects"); return path.join(folder, (await fs.readdir(folder))[0], name); };
const titleOf = (row) => row.locator('[data-row-field="title"]').inputValue();
const press = (name) => page.locator(`${active} .view-action[aria-label="${name}"]`).click();
const menu = async (project, item) => { await panel().locator(".nav-folder-title", { hasText: project }).click({ button: "right" }); await page.locator(".menu-item", { hasText: item }).click(); };

test("a field of the List changes only its line of the note, and Obsidian and the other tabs show it", async () => {
  await openPlace("Kanban");
  await inTab().locator(".kanban-card").first().waitFor({ timeout: 8000 });
  await openList();
  const row = rows().first(), title = await titleOf(row), file = await note(title), before = (await text(file)).split("\n");
  await pick(row, "priority", "Urgent");
  await expect.poll(() => text(file)).toContain("priority: urgent");
  expect((await text(file)).split("\n").filter((line) => !before.includes(line)).map((line) => line.split(":")[0])).toEqual(["priority", "updated"]);
  await expect.poll(() => page.evaluate((path) => window.app.metadataCache.getCache(path)?.frontmatter?.priority, path.relative(vault, file))).toBe("urgent");
  const hidden = (await fs.readdir(path.join(vault, "Pencils"), { recursive: true })).filter((name) => name.endsWith(".tmp") || name.includes("transaction") || name.includes("tx-"));
  expect(hidden, "the save leaves nothing behind").toEqual([]);
  await openPlace("Kanban");
  await expect(inTab().locator(".kanban-card", { hasText: title }).locator('[data-row-field="priority"]')).toHaveValue("urgent");
  noFaults();
});

test("a new card from the header, with the next number, and the List and the panel stay", async () => {
  await openList();
  await press("New card");
  const form = inTab().locator("#task-form");
  await form.locator('[name="title"]').fill("Water the beans");
  await shot(page, "new-card");
  await form.locator('[type="submit"]').click();
  await expect(rows()).toHaveCount(9, { timeout: 8000 });
  const made = await text(await note("Water the beans"));
  expect(made).toMatch(/^number: 9$/m);
  expect(await text(await projectFile("identity.md"))).toMatch(new RegExp(`${/^id: (t-\w+)$/m.exec(made)[1]}: 9`));
  noFaults();
});

test("a text that is typed in an open note stays when the List changes a field of the same card", async () => {
  await page.setViewportSize({ width: 2000, height: 900 }); // the List keeps its fields beside the note
  await openList();
  const row = rows().first(), title = await titleOf(row), file = await note(title);
  await row.locator('[data-action="task-open"]:visible').first().click();
  const editor = page.locator(".pencils-card .cm-content");
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Typed a moment ago");
  await page.locator(`.workspace-tab-header[data-type="pencils-tab"]`).click();
  await pick(rows().first(), "priority", "Urgent"); // Obsidian saves the text two seconds after the last key
  await expect.poll(() => text(file)).toContain("priority: urgent");
  await page.waitForTimeout(2500); // a late save of Obsidian must not bring the old fields back
  const now = await text(file);
  expect([now.includes("Typed a moment ago"), now.includes("priority: urgent")]).toEqual([true, true]);
  await expect(editor).toContainText("Typed a moment ago");
  noFaults();
});

test("the form of a new card survives a closed tab and a restart", async () => {
  await openList();
  await press("New card");
  await inTab().locator('#task-form [name="title"]').fill("Half a thought");
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  await app.close(); await start();
  await openList();
  await press("New card");
  await inTab().getByRole("button", { name: "Restore draft" }).click();
  await expect(inTab().locator('#task-form [name="title"]')).toHaveValue("Half a thought");
  noFaults();
});

test("the settings of a project are a tab, and a change shows in the panel", async () => {
  await openList();
  await menu("A little more possibility", "Settings of the project");
  await expect(tabTitle()).toHaveText("Settings");
  const name = inTab().locator('[name="title"]');
  await expect(name).toHaveValue("A little more possibility");
  await expect(inTab().locator('.settings-navigation [data-settings-section="automation"]')).toBeHidden();
  await shot(page, "settings-tab");
  await name.fill("The garden");
  await name.blur();
  await expect(panel().locator(".nav-folder-title", { hasText: "The garden" })).toBeVisible({ timeout: 8000 });
  await press("All settings"); // the tab is narrow, so it shows one section
  await inTab().locator('.settings-navigation [data-settings-section="workflow"]').click();
  await expect(inTab().locator("#settings-page-title")).toHaveText("Statuses");
  await expect(tabTitle()).toHaveText("Settings");
  noFaults();
});

test("a new project has its form in a tab, and the tab goes to its List", async () => {
  await openList();
  await panel().getByRole("button", { name: "New project" }).click();
  const form = inTab().locator("#project-form");
  await form.locator('[name="title"]').fill("Orchard");
  await shot(page, "new-project");
  for (let step = 0; step < 3; step++) await form.locator('[type="submit"], [data-project-next]').locator("visible=true").first().click();
  await expect(tabTitle()).toHaveText("List", { timeout: 8000 });
  await expect(panel().locator(".nav-folder-title", { hasText: "Orchard" })).toBeVisible();
  await expect(inTab().getByRole("heading", { name: "Create your first card" })).toBeVisible({ timeout: 8000 });
  // Without a project, a closed form closes its tab.
  await panel().getByRole("button", { name: "New project" }).click();
  const tabs = await page.locator("iframe[data-page]").count();
  await inTab().locator('#project-form [data-action="dialog-close"]').first().click();
  await expect(page.locator("iframe[data-page]")).toHaveCount(tabs - 1);
  noFaults();
});

test("a new document and a new board open at once", async () => {
  await openList();
  await menu("A little more possibility", "New document");
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("Untitled", { timeout: 8000 });
  await menu("A little more possibility", "New board");
  await expect(tabTitle()).toHaveText("Untitled board", { timeout: 8000 });
  noFaults();
});

test("Back returns to the Overview after one of its numbers opened the List", async () => {
  await openPlace("Overview");
  await inTab().locator('[data-feature="overview-open"][data-query="open"]').click({ timeout: 8000 });
  await expect(tabTitle()).toHaveText("List");
  await page.evaluate(() => window.app.workspace.activeLeaf.history.back());
  await expect(tabTitle()).toHaveText("Overview");
  noFaults();
});

test("this desktop becomes the home device, and it gives a number to a card from another device", async () => {
  await openList();
  const home = path.join(vault, "Pencils", "Home device.md");
  await expect.poll(() => text(home).catch(() => "")).toMatch(/^device: [\da-f-]{36}\nname: ".*(PC|Mac)"$/m);
  const first = await note(await titleOf(rows().first())), other = path.join(path.dirname(first), "t-ipad0001.md");
  const taken = /^number: (\d+)$/m.exec(await text(first))[1];
  await fs.writeFile(other, (await text(first)).replace(/^id: .*$/m, "id: t-ipad0001").replace(/^title: .*$/m, "title: From the iPad").replace(/^created: .*$/m, "created: 2099-01-01T00:00:00.000Z"));
  await expect.poll(async () => /^number: (\d+)$/m.exec(await text(other))?.[1], { timeout: 12000 }).toBe("9"); // the number was taken
  expect(/^number: (\d+)$/m.exec(await text(first))[1]).toBe(taken);
  expect(await text(await projectFile("identity.md"))).toContain("t-ipad0001: 9");
  noFaults();
});

test.describe("another device is the home device", () => {
  useObsidian((vault) => fs.writeFile(path.join(vault, "Pencils", "Home device.md"), OTHER_HOME));

  test("this desktop corrects nothing until a person chooses it in the settings", async () => {
    const home = path.join(vault, "Pencils", "Home device.md"), file = path.join(await projectFile("tasks"), (await fs.readdir(await projectFile("tasks")))[0]);
    await openList();
    await fs.writeFile(file, (await text(file)).replace(/^priority: .*$/m, "priority: highlow"));
    await expect(rows()).toHaveCount(7, { timeout: 8000 });
    await page.waitForTimeout(6000); // longer than the wait of the home device
    expect(await text(file)).toContain("priority: highlow");
    expect(await text(home)).toBe(OTHER_HOME);
    await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById("pencils"); });
    const settings = await settingsWindow();
    await expect(settings.locator(".setting-item", { hasText: "Home device" }).first()).toContainText("Desk");
    await settings.getByRole("button", { name: "Use this device" }).click();
    await expect.poll(() => text(home)).not.toContain("Desk");
    await fs.writeFile(home, OTHER_HOME); // the other device takes it back
    await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.home)).toBe(false);
    noFaults();
  });

  test("a phone writes a new card with the next number, and leaves the register to the home device", async () => {
    const register = await projectFile("identity.md"), before = await text(register);
    await phone();
    await openList();
    await press("New card");
    await inTab().locator('#task-form [name="title"]').fill("From the bus");
    await shot(page, "phone-new-card");
    const create = inTab().locator('#task-form [type="submit"]');
    await create.scrollIntoViewIfNeeded();
    const [button, bar] = [await create.boundingBox(), await page.locator(".mobile-navbar").boundingBox()];
    expect(button.y + button.height, "the button is above the bar of Obsidian").toBeLessThanOrEqual(bar.y);
    await create.click();
    await expect(rows()).toHaveCount(9, { timeout: 8000 });
    expect(await text(await note("From the bus"))).toMatch(/^number: 9$/m);
    expect(await text(register)).toBe(before);
    noFaults();
  });
});
