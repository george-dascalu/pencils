// The inbox note, and what the home device does with a note that another program changed, in Obsidian itself.
import { expect, test } from "@playwright/test";
import { command, openPlace, page, settingsWindow, shot, useObsidian } from "./obsidian.mjs";
useObsidian();

const adapter = (name, ...values) => page.evaluate(([name, values]) => window.app.vault.adapter[name](...values), [name, values]);

test("the lines of the inbox note become cards of the chosen project", async () => {
  await openPlace("List"); // the plugin knows the projects then
  await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById("pencils"); });
  const other = await settingsWindow();
  await other.locator(".setting-item", { hasText: "Inbox note" }).getByRole("combobox").selectOption({ index: 1 });
  await expect.poll(() => adapter("exists", "Pencils/Inbox.md")).toBe(true);
  await shot(other, "inbox-setting");
  await page.evaluate(() => window.app.setting.close());
  await adapter("write", "Pencils/Inbox.md", "- 2026-12-30 14:05 Buy soil for the bed\n\t10 bags\n");
  const project = await page.evaluate(() => window.app.plugins.plugins.pencils.settings.inbox);
  const texts = () => page.evaluate(async (project) => {
    const { adapter } = window.app.vault, { files } = await adapter.list(`Pencils/Projects/${project}/tasks`);
    return (await Promise.all(files.map((file) => adapter.read(file)))).filter((text) => text.includes("Buy soil for the bed"));
  }, project);
  expect(await texts()).toHaveLength(0);
  await command(page, "inbox");
  await expect.poll(async () => (await texts()).length).toBe(1);
  expect((await texts())[0]).toContain("10 bags");
  expect(await adapter("read", "Pencils/Inbox.md")).toBe("");
  await expect(page.locator(".notice", { hasText: "The line of the inbox note is a card now." })).toBeVisible();
});

test("after a new title and a new person in the properties, the home device corrects the note", async () => {
  const file = await page.evaluate(async () => {
    const { adapter } = window.app.vault;
    for (const folder of (await adapter.list("Pencils/Projects")).folders) for (const file of (await adapter.list(`${folder}/tasks`).catch(() => ({ files: [] }))).files)
      if (/^assignee_id: \S/m.test(await adapter.read(file))) return file;
  });
  await expect.poll(() => page.evaluate((file) => { const { store } = window.app.plugins.plugins.pencils; return Boolean(store?.home && store.cache.has(`/${file}`)); }, file)).toBe(true); // it knows the note
  await adapter("write", file, (await adapter("read", file)).replace(/^title: .*$/m, "title: A better name").replace(/^priority: .*$/m, "priority: highlow"));
  await expect.poll(() => adapter("read", file), { timeout: 15_000 }).toMatch(/aliases:\n( +- .*\n)* +- A better name\n/);
  expect(await adapter("read", file)).not.toContain("highlow");
});
