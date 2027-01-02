// The names of the files: a tab follows a new title, and the settings give old files their names and take them back.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { OTHER_HOME, inTab, noFaults, openPlace, page, panel, rows, settingsWindow, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

const files = async () => (await fs.readdir(path.join(vault, "Pencils", "Projects"), { recursive: true })).filter((name) => /\.(md|canvas)$/.test(name) && !/identity\.md$/.test(name)).sort();
// The files as an earlier version left them: each has its ID as the name.
const old = async (folder) => { const store = new Store(path.join(folder, "Pencils")); await store.giveNames({ back: true }); store.close(); };
const row = async () => {
  await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById("pencils"); });
  return (await settingsWindow()).locator(".setting-item", { hasText: "Names of the files" });
};
// Obsidian 1.16 has its settings in a window of their own, so the dialog is there too.
const dialog = (settings) => settings.page().locator(".modal", { has: settings.page().locator(".pencils-names") });

test.describe("files with an ID as the name", () => {
  useObsidian(old);

  test("the settings show the new names first, then give them, and take them back, and the open tabs stay", async () => {
    test.setTimeout(60000);
    const before = await files();
    expect(before.every((name) => /^p-[\w-]+\/(project|(tasks|documents|boards)\/[tdb]-[\w-]+)\./.test(name)), before.join("\n")).toBe(true);
    await openPlace("List");
    await expect(rows()).toHaveCount(8, { timeout: 8000 });
    let settings = await row();
    await settings.getByRole("button", { name: "Change old names" }).click();
    await expect(dialog(settings)).toContainText("A little more possibility");
    await shot(settings.page(), "names-plan");
    await dialog(settings).getByRole("button", { name: "Cancel" }).click();
    expect(await files(), "the plan changes nothing").toEqual(before);
    await settings.getByRole("button", { name: "Change old names" }).click();
    await dialog(settings).getByRole("button", { name: /^Change \d+ names$/ }).click();
    await expect(dialog(settings)).toHaveCount(0, { timeout: 15000 });
    const named = await files();
    expect(named).toHaveLength(before.length);
    expect(named.filter((name) => /[ptdb]-[0-9a-f]{8}/.test(name))).toEqual([]);
    expect(named).toContain("A little more possibility/boards/Project canvas.canvas");
    await page.evaluate(() => window.app.setting.close());
    await expect(rows()).toHaveCount(8, { timeout: 8000 });
    await panel().getByText("Project canvas", { exact: true }).click();
    await expect(inTab().locator(".canvas [data-node]").first()).toBeVisible({ timeout: 8000 });
    settings = await row();
    await settings.getByRole("button", { name: "Back to IDs" }).click();
    await dialog(settings).getByRole("button", { name: /^Change \d+ names$/ }).click();
    await expect.poll(files, { timeout: 15000 }).toEqual(before);
    noFaults();
  });
});

test.describe("another device is the home device", () => {
  useObsidian(async (folder) => { await old(folder); await fs.writeFile(path.join(folder, "Pencils", "Home device.md"), OTHER_HOME); });

  test("only the home device can change the names", async () => {
    await expect((await row()).getByRole("button", { name: "Change old names" })).toBeDisabled();
  });
});

test.describe("files with names", () => {
  useObsidian();

  test("the tab of a note stays open when its card gets a new title", async () => {
    const at = path.join(vault, "Pencils", "Projects", "A little more possibility", "tasks"), [first] = (await fs.readdir(at)).sort();
    await page.evaluate((file) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(file), { active: true }), `Pencils/Projects/A little more possibility/tasks/${first}`);
    const [, key, title] = /^([A-Z]+-\d+) (.+)\.md$/.exec(first);
    await expect(tabTitle(), "the tab shows only the title").toHaveText(title);
    await page.evaluate(async (title) => {
      const { store } = window.app.plugins.plugins.pencils, { projects: [{ id }] } = await store.list(), { tasks } = await store.snapshot(id), task = tasks.find((one) => one.title === title);
      await store.mutate(() => store.updateTask(id, task.id, { title: "Another title", revision: task.revision }));
    }, title);
    await expect(tabTitle()).toHaveText("Another title", { timeout: 8000 });
    expect(await fs.readdir(at)).toContain(`${key} Another title.md`);
    noFaults();
  });
});
