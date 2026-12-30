import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, inTab, noFaults, openPlace, page, panel, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let made;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0];
  await store.mutate(async () => {
    const other = await store.createOrganisation({ title: "Another team" });
    await store.createProject({ organisation: other.id, title: "Their project" });
    await store.updateProject(project.id, { revision: project.revision, document_folders: [{ id: "f-plans", title: "Plans", parent: null }] });
    made = { project, document: await store.createDocument(project.id, { title: "The plan", folder: "f-plans", body: "Beans in spring.\n" }) };
  });
  store.close();
});

const own = () => panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: made.project.title }) }).last();

test("two organisations give two groups, and the overview opens in a tab", async () => {
  await openPlace("Their project"); // shows the panel; the click closes their project
  for (const title of ["Another team", "Our organisation"]) await expect(panel().locator(".nav-folder-title", { hasText: title })).toBeVisible();
  await own().getByText("Overview", { exact: true }).click();
  await expect(tabTitle()).toHaveText("Overview");
  await expect(inTab().locator(".project-overview .dashboard-metric").first()).toBeVisible({ timeout: 8000 });
  await expect(panel().locator(".is-active")).toHaveText("Overview");
  await shot(page, "panel-overview");
  noFaults();
});

test("a document opens as its note, and the panel follows the files", async () => {
  await openPlace("Plans"); // a folder starts closed
  await panel().getByText("The plan", { exact: true }).click();
  await expect(page.locator(`${active} .cm-content`)).toContainText("Beans in spring.");
  await expect(panel().locator(".is-active")).toHaveText("The plan");
  const notes = () => page.evaluate(() => window.app.workspace.getLeavesOfType("markdown").length);
  expect(await notes()).toBe(1);
  await panel().getByText("The plan", { exact: true }).click({ modifiers: ["Control"] });
  await expect.poll(notes).toBe(2);
  await shot(page, "panel-document");
  const file = path.join(vault, "Pencils", made.document.file), copy = path.join(path.dirname(file), "d-copy0001.md");
  await fs.writeFile(copy, (await fs.readFile(file, "utf8")).replace(made.document.id, "d-copy0001").replace("title: The plan", "title: A second plan"));
  await expect(panel().getByText("A second plan", { exact: true })).toBeVisible();
  await fs.rm(copy);
  await expect(panel().getByText("A second plan", { exact: true })).toHaveCount(0);
  await expect(panel().getByText("The plan", { exact: true })).toBeVisible();
  noFaults();
});
