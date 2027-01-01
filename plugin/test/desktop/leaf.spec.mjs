// A Leaf in Obsidian: one tab over the cards of several projects (F0.24-59).
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { inTab, noFaults, page, panel, rows, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let garden, house, kitchen;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils"));
  garden = await store.createProject({ title: "Garden", key: "GAR" });
  house = await store.createProject({ title: "House", key: "HOU", schema: { statuses: ["idea", "todo", "built"], done: ["built"], types: ["task"], fields: [] } });
  await store.createTask(garden.id, { title: "Dig the bed", status: "todo" });
  await store.createTask(garden.id, { title: "Order seeds", status: "done" });
  kitchen = await store.createTask(house.id, { title: "Kitchen", status: "idea" });
  await store.createProject({ title: "Diary", leaf: { wells: [{ project: garden.id }] } });
  store.close();
});

test("a person makes a Leaf from the panel, works with a card of each project, and a card opens as its note", async () => {
  await panel().getByRole("button", { name: "New Leaf" }).click();
  const form = inTab().locator("#leaf-form");
  await form.getByLabel("Leaf name").fill("My week");
  await form.getByLabel("Garden").selectOption("open");
  await form.getByLabel("House").selectOption("all");
  await shot(page, "new-leaf");
  await form.getByRole("button", { name: "Create Leaf" }).click();
  await expect(tabTitle()).toHaveText("List", { timeout: 8000 });
  await expect(rows()).toHaveCount(2);
  const own = panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "My week" }) }).last();
  await expect(own.locator(".nav-file-title")).toHaveText(["Overview", "List", "Tree", "Table", "Kanban", "Calendar", "Timeline", "Capacity"]);
  // A change goes to the note of the card, in its own project.
  const note = path.join(vault, "Pencils", kitchen.file), row = inTab().locator(".task-row", { has: page.locator('[data-row-field="title"][value="Kitchen"]') });
  await row.locator('[data-row-field="status"]').selectOption("built");
  await expect.poll(() => fs.readFile(note, "utf8")).toMatch(/^status: built$/m);
  await own.scrollIntoViewIfNeeded();
  await shot(page, "leaf-list");
  // The menu of a Leaf has no document and no board.
  await own.locator(":scope > .nav-folder-title").click({ button: "right" });
  await expect(page.locator(".menu .menu-item-title")).toHaveText(["New card", "Settings of the Leaf"]);
  await page.keyboard.press("Escape");
  await row.locator(".task-id, .task-type").first().click();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("Kitchen", { timeout: 8000 });
  noFaults();
});

test("a calendar link of a Leaf shows its events, the vault has no link, and the events stay without the network", async () => {
  const day = new Date().toLocaleDateString("sv").replaceAll("-", "");
  const feed = http.createServer((_req, res) => res.end(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Team call\r\nDTSTART:${day}T100000\r\nDTEND:${day}T110000\r\nURL:https://meet.example/abc\r\nEND:VEVENT\r\nEND:VCALENDAR`));
  await new Promise((done) => feed.listen(0, "127.0.0.1", done));
  try {
    const own = panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Diary" }) }).last();
    await own.locator(":scope > .nav-folder-title").click({ button: "right" });
    await page.locator(".menu .menu-item-title", { hasText: "Settings of the Leaf" }).click();
    await page.locator(`.workspace-leaf.mod-active .view-action[aria-label="All settings"]`).click(); // the tab is narrow, so it shows one section
    await inTab().locator(".settings-navigation a", { hasText: "Wells" }).click();
    await inTab().getByRole("button", { name: "Add a calendar" }).click();
    const form = inTab().locator("#well-form");
    await expect(form).toContainText("The link stays on this device");
    await form.getByLabel("Calendar name").fill("Work");
    await form.getByLabel("Calendar link").fill(`http://127.0.0.1:${feed.address().port}/private-7781.ics`);
    await form.getByRole("button", { name: "Add the calendar" }).click();
    await expect(inTab().getByRole("switch", { name: "Work" })).toBeChecked({ timeout: 8000 });
    await expect(inTab().locator("[data-settings-save]")).toHaveText("Saved");
    await shot(page, "leaf-calendar-settings");
  } finally { feed.closeAllConnections(); await new Promise((done) => feed.close(done)); }
  for (const file of await fs.readdir(vault, { recursive: true, withFileTypes: true })) if (file.isFile()) expect(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), file.name).not.toContain("private-7781");
  // A new start of the plugin has nothing in its memory, and the calendar does not answer now.
  await page.evaluate(async () => { await app.plugins.disablePlugin("pencils"); await app.plugins.enablePlugin("pencils"); });
  const own = panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Diary" }) }).last();
  await own.locator(".nav-file-title", { hasText: "Calendar" }).click();
  await expect(inTab().locator(".calendar-event", { hasText: "Team call" }).first()).toBeVisible({ timeout: 10000 });
  await inTab().locator("[data-calendar-event]").first().click();
  await expect(inTab().getByRole("dialog", { name: "Team call" })).toContainText("Work (calendar, read-only)");
  await shot(page, "leaf-calendar");
  noFaults();
});
