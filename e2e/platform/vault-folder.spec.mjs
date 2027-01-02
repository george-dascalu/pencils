// Owner request (2027-01-01): "I want to be able to use the same project in multiple places." The app opens the folder of
// Pencils in an Obsidian vault as a second place for projects, while the plugin in Obsidian uses the same files.
import fs from "node:fs/promises";
import path from "node:path";
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";
import { HOME, homeNote } from "../../server/home-note.js";
import { SavingLock } from "../../server/saving-lock.js";
import { Store } from "../../server/store.js";
import { withFolder } from "../../server/vault-folder.js";
import { VaultStore } from "../../server/vault-store.js";

let desk, folder, garden, dig; // desk: the plugin on a desktop, which gives the files their names
const app = useCustomApp({
  open: async (root) => {
    folder = path.join(root, "obsidian", "Pencils");
    await fs.mkdir(path.join(folder, "Projects"), { recursive: true });
    await fs.writeFile(path.join(folder, HOME), homeNote("0f0f0f0f-0000-4000-8000-000000000001", "Desk"));
    desk = Object.assign(new VaultStore(folder), { place: "Pencils", home: true, device: "desk0001", person: "Desk", saving: new SavingLock(fs, folder, "plugin"), recordHistory: async () => {}, autoBackup: async () => {} });
    garden = await desk.mutate(() => desk.createProject({ title: "Garden" }));
    dig = await desk.mutate(() => desk.createTask(garden.id, { title: "Dig the beds", status: "todo" }));
    return withFolder(new Store(path.join(root, "server")), folder, "Pencils");
  },
  seed: async (store) => { await store.mutate(() => store.createProject({ title: "House" })); store.watch(); return {}; },
});
const note = async () => fs.readFile(desk.file(garden.id, "tasks", dig.id), "utf8").catch(() => "");
const away = async (work) => { await fs.rename(folder, `${folder} away`); try { await work(); } finally { await fs.rename(`${folder} away`, folder); } };
test.use({ allowErrors: [/503/] }); // the folder is away

test("a project in Obsidian opens in the app, and a change on each side shows on the other", async ({ page }) => {
  await page.goto(`${app.base}/#project/${garden.id}/list`);
  const row = page.locator(".task-row");
  await expect(row).toContainText("Dig the beds");
  await desk.mutate(async () => desk.updateTask(garden.id, dig.id, { title: "Dig deep", revision: (await desk.children(garden.id, "tasks")).items[0].revision }));
  await expect(row, "the plugin gave the file a new name").toContainText("Dig deep");
  await page.locator(`[data-action="task-open"][data-id="${dig.id}"]:visible`).first().click();
  const title = page.locator("#task-form [name=title]");
  await title.fill("Dig deeper");
  await title.blur();
  await desk.ready();
  await expect.poll(async () => { desk.stale = true; await desk.ready(); return note(); }).toContain("title: Dig deeper");
});

onDevices(["desktop", "phone"], () => {
  test("Home shows both places, and says so when the folder is away", async ({ page }) => {
    const project = (title) => page.locator('.home-panel[data-type="projects"]').getByRole("button", { name: title });
    await page.goto(app.base);
    await expect(project("Garden")).toBeVisible();
    await expect(project("House")).toBeVisible();
    await away(async () => {
      await page.reload();
      await expect(project("House")).toBeVisible();
      await page.getByText("1 vault issue needs attention").first().click();
      await expect(page.getByText('The folder "Pencils" of your Obsidian vault is not there').first()).toBeVisible();
      await expect(project("Garden")).toHaveCount(0);
      await page.goto(`${app.base}/#project/${garden.id}/list`);
      await expect(page.locator("#toasts, .toast, [role=alert]").filter({ hasText: "of your Obsidian vault is not there" }).first()).toBeVisible();
      expect(await fs.readdir(path.dirname(folder))).toEqual(["Pencils away"]);
    });
    await page.goto(app.base);
    await page.reload();
    await expect(project("Garden")).toBeVisible();
  });
});
