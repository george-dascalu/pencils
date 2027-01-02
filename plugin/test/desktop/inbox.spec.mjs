// The inbox note, and what the home device does with a note that another program changed, in Obsidian itself.
import { expect, test } from "@playwright/test";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { localDate } from "../../../public/task-visibility.js";
import { command, page, panel, settingsWindow, shot, useObsidian } from "./obsidian.mjs";
let orchard;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils"));
  orchard = await store.createProject({ title: "Orchard", key: "ORCH" });
  store.close();
});

const adapter = (name, ...values) => page.evaluate(([name, values]) => window.app.vault.adapter[name](...values), [name, values]);

test("the lines of the inbox note become cards of the chosen project, or of the one that a line names", async () => {
  await command(page, "projects");
  await panel().locator(".nav-folder-title", { hasText: "Orchard" }).waitFor({ timeout: 8000 }); // the plugin knows the projects then
  await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById("pencils"); });
  const other = await settingsWindow();
  await other.locator(".setting-item", { hasText: "Inbox note" }).getByRole("combobox").selectOption({ index: 1 });
  await expect.poll(() => adapter("exists", "Pencils/Inbox.md")).toBe(true);
  await shot(other, "inbox-setting");
  await page.evaluate(() => window.app.setting.close());
  await adapter("write", "Pencils/Inbox.md", "- 2026-12-30 14:05 Buy soil for the bed\n\t10 bags\n");
  const project = await page.evaluate(() => window.app.plugins.plugins.pencils.settings.inbox);
  const texts = (of = project, title = "Buy soil for the bed") => page.evaluate(async ([project, title]) => {
    const { adapter } = window.app.vault, { files } = await adapter.list(`Pencils/${window.app.plugins.plugins.pencils.store.placeOf(`Projects/${project}/tasks`)}`).catch(() => ({ files: [] }));
    return (await Promise.all(files.map((file) => adapter.read(file)))).filter((text) => text.includes(title));
  }, [of, title]);
  expect(await texts()).toHaveLength(0);
  await command(page, "inbox");
  await expect.poll(async () => (await texts()).length).toBe(1);
  expect((await texts())[0]).toContain("10 bags");
  expect(await adapter("read", "Pencils/Inbox.md")).toBe("");
  await expect(page.locator(".notice", { hasText: "New from the inbox note: 1 card." })).toBeVisible();

  // A line with the name of a tracker and its value (F0.25-32). The other line is a plan, so it is a card.
  await page.evaluate((id) => window.app.plugins.plugins.pencils.store.mutate(() => window.app.plugins.plugins.pencils.store.createTask(id, { title: "Rain", type: "tracker", log: ["Rain: mm"], show: "total" })), orchard.id);
  await adapter("write", "Pencils/Inbox.md", "- 2026-12-30 07:12 Rain: 5.4 mm, a storm\n- Rain: 6 mm tomorrow\n");
  await command(page, "inbox");
  await expect(page.locator(".notice", { hasText: "New from the inbox note: 1 card and 1 entry in trackers." })).toBeVisible();
  expect((await texts(orchard.id, "title: Rain\n"))[0]).toContain("\n- 2026-12-30 07:12 5.4 mm, a storm\n");
  expect(await texts(project, "Rain: 6 mm")).toHaveLength(1);

  await adapter("write", "Pencils/Inbox.md", "- Orchard bug: Oil the hinge tomorrow 14:00-15:30 #tools\n");
  const day = localDate(new Date(Date.now() + 86_400_000));
  await command(page, "inbox");
  await expect.poll(async () => (await texts(orchard.id, "Oil the hinge")).length).toBe(1);
  const note = (await texts(orchard.id, "Oil the hinge"))[0].replace(/["']/g, "");
  for (const line of ["title: Oil the hinge", "type: bug", `start: ${day}`, "start_time: 14:00", `due: ${day}`, "due_time: 15:30"]) expect(note).toContain(`\n${line}\n`);
  expect(note).toMatch(/\ntags:\n *- tools\n/);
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
