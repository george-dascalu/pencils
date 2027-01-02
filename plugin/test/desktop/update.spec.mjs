// Obsidian loads a plugin only at its start, and a phone stays open for days. When Sync brings a newer version, a message has the button "Restart".
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { OTHER_HOME, inTab, noFaults, note, openCardsIn, openPlace, page, phone, rows, shot, useObsidian, vault } from "./obsidian.mjs";

useObsidian();

const { version } = JSON.parse(await fs.readFile(new URL("../../../package.json", import.meta.url), "utf8"));
const notices = () => page.locator(".notice"), button = () => page.locator(".notice .notice-cta", { hasText: "Restart" });
// The two files, as Sync or the release puts them over the old ones. The new code says that it runs.
const put = (name, text) => fs.writeFile(path.join(vault, ".obsidian", "plugins", "pencils", name), text);
const manifest = async (next) => put("manifest.json", (await fs.readFile(new URL("../../dist/manifest.json", import.meta.url), "utf8")).replace(version, next));
const code = async (next) => put("main.js", `window.pencilsRuns="${next}";${(await fs.readFile(new URL("../../dist/main.js", import.meta.url), "utf8")).replaceAll(`"${version}"`, `"${next}"`)}`);
const runs = (next) => page.waitForFunction((one) => window.pencilsRuns === one && window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.pencils, next, { timeout: 20000 });
const idOf = async (title) => /^id: (.*)$/m.exec(await fs.readFile(await note(title), "utf8"))[1];
const openList = async () => { await openPlace("List"); await expect(rows()).toHaveCount(8, { timeout: 8000 }); };

test("the message comes after both files, one time for each version", async () => {
  await manifest("99.0.0");
  await page.waitForTimeout(2500); // there is no state to wait for: nothing must happen
  await expect(notices()).toHaveCount(0);
  await code("99.0.0");
  await expect(notices()).toHaveText(/^Pencils 99\.0\.0 is on this device\. Restart Obsidian to use it\.\s*Restart$/, { timeout: 6000 });
  await shot(page, "update");
  await notices().click();
  await expect(notices()).toHaveCount(0);
  await manifest("99.0.0"); await code("99.0.0");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the app comes back to the front
  await page.waitForTimeout(2500);
  await expect(notices()).toHaveCount(0);
  await code("99.0.1"); await manifest("99.0.1");
  await expect(notices()).toContainText("Pencils 99.0.1", { timeout: 6000 });
  await expect(notices()).toHaveCount(1);
  noFaults();
});

test("the button loads the new code, and no text goes away", async () => {
  await fs.writeFile(path.join(vault, "Diary.md"), "First line\n");
  await page.setViewportSize({ width: 2000, height: 900 }); // the List keeps its fields beside a note
  await openList();
  const field = page.frameLocator("iframe[data-page]").locator('.task-row [data-row-field="title"]').first(), id = await idOf(await field.inputValue());
  await code("99.0.0"); await manifest("99.0.0");
  await expect(button()).toBeVisible({ timeout: 6000 });
  await page.evaluate(() => window.app.workspace.getLeaf("split").openFile(window.app.vault.getAbstractFileByPath("Diary.md"))); // Obsidian saves it two seconds after the last key
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("typed in a note");
  await field.fill("Typed in the List"); // the page saves it when the field loses the focus
  await button().click();
  await runs("99.0.0");
  expect(await fs.readFile(path.join(vault, "Diary.md"), "utf8")).toContain("typed in a note");
  expect(await idOf("Typed in the List"), "the card has the new title").toBe(id);
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await expect(notices()).toHaveCount(0);
  noFaults();
});

test("a typed text without a save stops the restart, and the message names its page", async () => {
  await openList();
  await page.locator('.view-action[aria-label="New card"]').first().click();
  const title = inTab().locator('#task-form [name="title"]');
  await title.fill("Half a thought");
  await code("99.0.0"); await manifest("99.0.0");
  await button().click({ timeout: 6000 });
  await expect(notices()).toContainText('"List" has a change that is not saved. Save it or close it, then restart Obsidian.', { timeout: 8000 });
  await expect(notices()).toHaveCount(1);
  await expect(title).toHaveValue("Half a thought");
  await inTab().locator('#task-form [type="submit"]').click();
  await expect(rows()).toHaveCount(9, { timeout: 8000 });
  await button().click();
  await runs("99.0.0");
  await note("Half a thought");
  noFaults();
});

// Each text that a person typed and that nothing saves or keeps. The page stays, so that one test sees all of them.
test("a saved title in an open card does not stop the restart, and a text that would go away does", async () => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openList();
  await openCardsIn("A panel in the view");
  await page.evaluate(() => { window.app.commands.commands["app:reload"].callback = () => { window.restarts = (window.restarts || 0) + 1; }; });
  await code("99.0.0"); await manifest("99.0.0");
  const frame = page.frameLocator("iframe[data-page]"), editor = frame.locator("dialog.task-dialog"), comment = editor.locator(".comment-input"), source = editor.locator("#board-comment-text");
  const pane = (name) => editor.locator(`[data-editor-pane="${name}"]`).click();
  const stops = async (why) => { await button().click(); await expect(notices(), why).toContainText('"List" has a change that is not saved.', { timeout: 8000 }); };
  await rows().first().locator('[data-action="task-open"]:visible').first().click();
  await pane("comments");
  await comment.click();
  await page.keyboard.type("Half a comment");
  await stops("a comment");
  await editor.locator('[name="title"]').fill("Typed in the card");
  await stops("a comment, after the card saved another field");
  await comment.fill("");
  await editor.locator(".comment-rich-tools [data-rich-mode]").first().evaluate((one) => one.click());
  await expect(source).toBeVisible();
  await source.fill("Half a comment in Markdown");
  await stops("a comment in Markdown");
  await source.fill("");
  await editor.locator('[name="title"]').fill("Typed in the card again");
  await button().click();
  await expect.poll(() => page.evaluate(() => window.restarts), { timeout: 8000 }).toBe(1);
  await note("Typed in the card again");
  noFaults();
});

test("a comment that a board keeps after its panel closed stops the restart", async () => {
  await openPlace("Project canvas");
  await inTab().locator('[data-node="n-note"]').click({ timeout: 8000 });
  await inTab().locator("#selection-tools [data-pro=comments]").click();
  const comments = inTab().locator(".board-comments");
  await comments.locator(".comment-input").fill("Half a comment");
  await comments.locator("[data-comments-close]").click();
  await expect(comments).toHaveCount(0);
  await code("99.0.0"); await manifest("99.0.0");
  await button().click({ timeout: 6000 });
  await expect(notices()).toContainText('"Project canvas" has a change that is not saved.', { timeout: 8000 });
  noFaults();
});

test("a subtask that is typed below a note, and a note that Obsidian saves at that moment", async () => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openList();
  await page.evaluate(() => { window.app.commands.commands["app:reload"].callback = () => { window.restarts = (window.restarts || 0) + 1; }; });
  await rows().first().locator('[data-action="task-open"]:visible').first().click();
  const add = page.locator(".pencils-card .pencils-add"), text = page.locator(".pencils-card .cm-content");
  await add.fill("Half a subtask");
  await code("99.0.0"); await manifest("99.0.0");
  await button().click({ timeout: 6000 });
  await expect(notices()).toContainText("has a change that is not saved.", { timeout: 8000 });
  await expect(add).toHaveValue("Half a subtask");
  await add.fill("");
  const file = await page.evaluate(() => { // each write is slow, as while Sync brings many files
    const { adapter } = window.app.vault, { view } = window.app.workspace.getLeavesOfType("markdown")[0];
    for (const name of ["write", "process"]) { const real = adapter[name]; adapter[name] = async function (...all) { await new Promise((done) => setTimeout(done, 1500)); return real.apply(this, all); }; }
    return view.file.path;
  });
  await text.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("first part");
  await page.evaluate(() => { window.app.workspace.getLeavesOfType("markdown")[0].view.save(); });
  await page.keyboard.type(" and the last part");
  await button().click();
  await expect.poll(() => page.evaluate(() => window.restarts), { timeout: 12000 }).toBe(1);
  expect(await fs.readFile(path.join(vault, file), "utf8")).toContain("first part and the last part");
});

test("a device that only reads restarts too, and its two messages are one", async () => {
  const home = path.join(vault, "Pencils", "Home device.md"), old = page.locator(".notice", { hasText: "Another device has a newer version" });
  await page.setViewportSize({ width: 2000, height: 900 });
  await openList();
  await fs.writeFile(home, OTHER_HOME);
  await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.home)).toBe(false);
  await fs.writeFile(home, OTHER_HOME.replace("name:", "format: 99\nname:"));
  await expect(old).toBeVisible({ timeout: 8000 });
  const field = rows().first().locator('[data-row-field="title"]');
  await field.fill("Refused here");
  await field.blur(); // the page keeps the change that the store refuses, and would stop the restart
  await expect(inTab().locator("#save-warning-cause")).toContainText("read-only", { timeout: 8000 });
  await code("99.0.0"); await manifest("99.0.0");
  await expect(button()).toBeVisible({ timeout: 6000 });
  await expect(notices().filter({ hasText: "Pencils 99.0.0" })).toContainText("Until then, this device saves no change.");
  await expect(old).toHaveCount(0);
  await fs.writeFile(home, OTHER_HOME.replace("name:", "format: 100\nname:"));
  await page.waitForTimeout(1500);
  await expect(old).toHaveCount(0);
  const warned = (on) => page.evaluate((value) => { window.app.workspace.getLeavesOfType("pencils-tab")[0].view.warned = value; }, on);
  await warned(true); // the device has no copy of the change, for example of a large board
  await button().click();
  await expect(notices().filter({ hasText: "has a change that is not saved." })).toBeVisible({ timeout: 8000 });
  await warned(false);
  await button().click();
  await runs("99.0.0");
});

test("the message of a device that got the files first says later that it saves no change", async () => {
  const home = path.join(vault, "Pencils", "Home device.md");
  await openList();
  await code("99.0.0"); await manifest("99.0.0");
  await expect(button()).toBeVisible({ timeout: 6000 });
  await notices().click(); // the person closes it
  await expect(notices()).toHaveCount(0);
  await fs.writeFile(home, OTHER_HOME.replace("name:", "format: 99\nname:"));
  await expect(notices()).toContainText("Until then, this device saves no change.", { timeout: 8000 });
  await expect(notices()).toHaveCount(1);
});

test("on a phone the message is above the page, and a tap restarts Obsidian", async () => {
  await phone();
  await openList();
  await code("99.0.0"); await manifest("99.0.0");
  await expect(button()).toBeVisible({ timeout: 6000 });
  await shot(page, "phone-update");
  const { x, width, y, height } = await notices().boundingBox();
  expect([x >= 0, x + width <= 390, y >= 0, y + height < 200]).toEqual([true, true, true, true]);
  await button().click();
  await runs("99.0.0");
  await expect(page.locator("body")).toHaveClass(/is-phone/);
  noFaults();
});
