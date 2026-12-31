// What stays between two starts of Obsidian, and what a start does with files that changed meanwhile.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { OTHER_HOME, active, app, inTab, noFaults, openPlace, page, panel, rows, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

// Another device is the home device: this one reads only what it shows.
useObsidian((vault) => fs.writeFile(path.join(vault, "Pencils", "Home device.md"), OTHER_HOME));
const only = async (kind) => { const folder = path.join(vault, "Pencils", "Projects"), [project] = await fs.readdir(folder); return path.join(folder, project, kind); };

test("the second start reads no card and no board again, also when a tab read them long after the start", async () => {
  test.setTimeout(60000);
  const kept = () => fs.readFile(path.join(vault, ".obsidian", "plugins", "pencils", "index.json"), "utf8").catch(() => "");
  await expect.poll(kept, { timeout: 9000 }).toContain("Project canvas");
  expect(await kept(), "the panel needs no card").not.toContain('"kind":"task"');
  await openPlace("List");
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  const first = await page.evaluate(() => ({ ...window.app.plugins.plugins.pencils.store.calls }));
  await expect.poll(kept, { timeout: 9000 }).toContain('"kind":"task"');
  await app.close(); await start();
  await openPlace("List");
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  const [cards, second] = await page.evaluate(() => { const { kept, store } = window.app.plugins.plugins.pencils; return [kept, { ...store.calls }]; });
  console.log("calls of the first and the second start", JSON.stringify([first, cards, second]));
  expect(cards).toBeGreaterThan(8);
  expect(second.read ?? 0).toBe(0);
});

test("a tab from the last start follows what changed meanwhile", async () => {
  await openPlace("List");
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await panel().getByText("Project canvas", { exact: true }).click({ modifiers: ["ControlOrMeta"] }); // in a tab of its own
  await expect(inTab().locator(".canvas [data-node]").first()).toBeVisible({ timeout: 8000 });
  await page.evaluate(() => window.app.workspace.saveLayout());
  await app.close();
  const boards = await only("boards"), [board] = await fs.readdir(boards), note = await only("project.md");
  await fs.writeFile(path.join(boards, "b-other001.canvas"), (await fs.readFile(path.join(boards, board), "utf8")).replaceAll(board.replace(".canvas", ""), "b-other001").replace("Project canvas", "Another board"));
  await fs.rm(path.join(boards, board));
  await fs.writeFile(note, (await fs.readFile(note, "utf8")).replace(/^title: .*$/m, "title: A new name"));
  await start({ press: false });
  await expect(tabTitle()).toHaveText("Project canvas");
  await expect(page.locator(`${active} .view-content`), "not the other board under this title").toContainText('"Project canvas" is not here.', { timeout: 8000 });
  await page.locator(".workspace-tab-header", { hasText: "List" }).click(); // Obsidian loads this tab only now
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await expect(page.locator(`${active} .view-header-title-container`)).toContainText("A new name");
  noFaults();
});

test("a folder that loads slowly does not come back after the change to another one", async () => {
  await page.evaluate(async () => {
    const { plugins, commands, vault: { adapter } } = window.app, { read } = adapter;
    let ask, answer;
    const asked = new Promise((done) => { ask = done; }), wait = new Promise((done) => { answer = done; });
    await plugins.disablePlugin("pencils");
    adapter.read = async function (file, ...rest) { if (file.endsWith("index.json")) { ask(); await wait; } return read.call(this, file, ...rest); };
    await plugins.enablePlugin("pencils");
    commands.executeCommandById("pencils:projects");
    await asked;
    await adapter.write(".obsidian/plugins/pencils/data.json", '{"folder":"Nothing"}');
    await plugins.plugins.pencils.onExternalSettingsChange();
    adapter.read = read;
    answer();
  });
  await page.waitForTimeout(1000); // the old folder needs more time than the new one
  await expect(panel()).toContainText("This folder has no Pencils projects.");
});
