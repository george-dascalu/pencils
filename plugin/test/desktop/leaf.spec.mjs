// A Leaf in Obsidian: one tab over the cards of several projects (F0.24-59).
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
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
