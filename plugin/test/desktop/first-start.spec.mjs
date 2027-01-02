import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { active, app, command, inTab, noFaults, openPlace, page, panel, phone, rows, settingsWindow, shot, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

const WAIT = 'Wait until Obsidian Sync shows "Fully synced". Then start Pencils on this device.';
const project = async () => (await fs.readdir(path.join(vault, "Pencils", "Projects")))[0];
const openTab = async () => page.evaluate((id) => window.app.workspace.getLeaf("tab").setViewState({ type: "pencils-tab", state: { project: id, projectTitle: "A project", view: "list", title: "List" }, active: true }), await project());
const opened = () => page.evaluate(() => Boolean(window.app.plugins.plugins.pencils.store));

test.describe("a new device", () => {
  useObsidian(null, { press: false });

  test("the plugin has the number of the app whose code is in it", async () => {
    const { version } = JSON.parse(await fs.readFile(new URL("../../../package.json", import.meta.url), "utf8"));
    expect(await page.evaluate(() => window.app.plugins.manifests.pencils.version)).toBe(version);
  });

  test("the plugin reads no note before the person starts it, and asks only once", async () => {
    await page.evaluate(() => window.app.workspace.leftSplit.collapse());
    await command(page, "find-card");
    await expect(panel(), "the command shows the button too").toBeVisible();
    await expect(panel()).toContainText(WAIT);
    await openTab();
    await expect(page.locator(`${active} .view-content`)).toContainText(WAIT);
    await expect(page.locator("iframe[data-page]")).toHaveCount(0);
    const file = (await fs.readdir(path.join(vault, "Pencils"), { recursive: true })).find((name) => /tasks\/.*\.md$/.test(name));
    await page.evaluate((name) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(name)), `Pencils/${file}`);
    await expect(page.locator(`${active} .metadata-container`).first(), "a card is still a note of Obsidian").toBeVisible();
    await page.waitForTimeout(500); // there is no state to wait for: nothing must happen
    expect(await opened(), "the store is not open").toBe(false);
    await expect(page.locator(".pencils-head, .pencils-card")).toHaveCount(0);
    await expect(tabTitle()).toHaveText(path.basename(file, ".md"));
    await shot(page, "first-start");
    await panel().getByRole("button", { name: "Start" }).click();
    await expect(panel().getByText("List", { exact: true })).toBeVisible();
    await expect(page.locator(".pencils-head").first(), "the open card gets its fields").toBeAttached();
    await openPlace("List");
    await expect(rows()).toHaveCount(8, { timeout: 8000 });
    await page.evaluate(() => window.app.workspace.saveLayout());
    await app.close();
    await start({ press: false });
    await expect(rows(), "the device stays started").toHaveCount(8, { timeout: 8000 });
    await expect(page.getByText(WAIT)).toHaveCount(0);
    noFaults();
  });

  test("on a phone the menu of the panel has no action before the person starts Pencils", async () => {
    await phone();
    await command(page, "projects");
    const more = page.locator(".workspace-drawer.mod-left .workspace-drawer-tab-menu"), lines = page.locator(".menu .menu-item");
    await expect(panel().getByRole("button", { name: "Start" })).toBeVisible();
    test.skip(!await more.count(), "Obsidian 1.12 has no menu for a side panel");
    await more.click();
    await expect(lines.filter({ hasText: "Close" })).toBeVisible();
    await expect(lines.filter({ hasText: /New project|Find a card/ })).toHaveCount(0);
    noFaults();
  });
});

test.describe("the folder", () => {
  useObsidian(async (vault) => {
    await fs.cp(path.join(vault, "Pencils"), path.join(vault, "Work", "Pencils"), { recursive: true });
    const folder = path.join(vault, "Work", "Pencils", "Projects"), note = path.join(folder, (await fs.readdir(folder))[0], "project.md");
    await fs.writeFile(note, (await fs.readFile(note, "utf8")).replace(/^title: .*$/m, "title: The other project"));
  });

  test("a change of the folder shows the projects of the new one without a restart", async () => {
    const data = () => fs.readFile(path.join(vault, ".obsidian", "plugins", "pencils", "data.json"), "utf8").then((text) => JSON.parse(text).folder).catch(() => null); // Obsidian can be in the middle of its write
    let other;
    const settings = () => other.locator(".modal.mod-settings"), field = () => settings().locator('input[type="text"]').first();
    const choose = async (folder) => {
      await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById("pencils"); });
      other = await settingsWindow();
      await field().fill(folder);
      await field().blur(); // Tab does not move the focus in the headless second window
    };
    const close = () => page.evaluate(() => window.app.setting.close());
    await openPlace("List");
    await expect(rows()).toHaveCount(8, { timeout: 8000 });
    await choose("Nothing/");
    await expect.poll(data).toBe("Nothing");
    await close();
    await expect(panel()).toContainText("This folder has no Pencils projects.");
    await expect(panel().getByRole("button", { name: "New project" }), "the computer has it in its row only").toHaveCount(1);
    await expect(page.locator(`${active} .view-content`)).toContainText("is not here");
    await expect(page.locator("iframe[data-page]")).toHaveCount(0);
    await expect(fs.access(path.join(vault, "Nothing"))).rejects.toThrow("ENOENT");
    await choose("Work/Pencils/");
    await expect.poll(data).toBe("Work/Pencils");
    await close();
    await expect(panel().getByText("The other project", { exact: true })).toBeVisible();
    await expect(rows(), "the open tab shows the same place of the new folder").toHaveCount(8, { timeout: 8000 });
    await choose(".hidden");
    await expect(other.locator(".notice")).toContainText("Enter a folder of this vault");
    expect(await data()).toBe("Work/Pencils");
    await field().fill("Work/Pencils");
    await field().blur(); // Tab does not move the focus in the headless second window
    await expect(settings()).toContainText(/Last start: \d+\.\d s, \d+ cards\./);
    await expect(settings(), "this part is for a report").not.toContainText("file calls");
    await other.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copied = text; }; });
    await settings().getByRole("button", { name: "Copy for a report" }).click();
    await expect.poll(() => other.evaluate(() => window.copied)).toMatch(/^Pencils \d+\.\d+\.\d+\. Last start: \d+ ms to the list of projects\. \d+ cards\. 0 notes from the index\. \d+ file calls \(/);
    await shot(other, "settings");
    await close();
    await expect(inTab().locator("#toasts")).toBeEmpty();
    noFaults();
  });
});
