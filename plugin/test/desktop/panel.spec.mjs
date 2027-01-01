import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { active, inTab, noFaults, openPlace, page, panel, placeOf, rows, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let made;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0];
  await store.mutate(async () => {
    const other = await store.createOrganisation({ title: "Another team" });
    const theirs = await store.createProject({ organisation: other.id, title: "Their project" }), card = await store.createTask(theirs.id, { title: "Their card" });
    await store.updateProject(project.id, { revision: project.revision, document_folders: [{ id: "f-plans", title: "Plans", parent: null }, { id: "f-later", title: "Later", parent: "f-plans" }] });
    made = { project, theirs, card, document: await store.createDocument(project.id, { title: "The plan", folder: "f-plans", body: "Beans in spring.\n" }) };
    const { boards: [board] } = await store.snapshot(project.id);
    await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [...board.nodes, { id: "txt1", type: "text", x: 140, y: 420, w: 200, h: 60, text: "See [[The plan]]." }] });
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
  // A number opens its cards in the page, so the tab gets the name and the button of the List.
  await inTab().getByRole("button", { name: /Open cards/ }).click();
  await expect(rows()).toHaveCount(7);
  await expect(tabTitle()).toHaveText("List");
  await expect(panel().locator(".is-active")).toHaveText("List");
  await expect(page.locator(`${active} .view-action[aria-label="Search and filter"]`)).toBeVisible();
  await expect(rows(), "the filter stays").toHaveCount(7);
  noFaults();
});

test("a link in a tab opens the note of its document, or of a card in another project", async () => {
  await openPlace("Their project");
  await own().getByText("Project canvas", { exact: true }).click();
  await inTab().getByRole("button", { name: "The plan" }).press("Enter", { timeout: 8000 }); // on a board, only the keyboard reaches a link
  await expect(page.locator(`${active} .cm-content`)).toContainText("Beans in spring.");
  await expect(tabTitle(), "the note has an ID as its file name").toHaveText("The plan");
  await expect(page.locator(`${active} .pencils-head h1`)).toHaveText("The plan");
  for (const part of [".inline-title", ".metadata-container"]) await expect(page.locator(`${active} ${part}`)).toBeHidden();
  await page.evaluate(() => window.app.workspace.activeLeaf.history.back());
  await expect(tabTitle()).toHaveText("Project canvas");
  await inTab().getByRole("button", { name: "The plan" }).waitFor({ timeout: 8000 });
  await inTab().locator("body").evaluate((body, { project, id }) => { // as Capacity draws a card
    const card = body.appendChild(document.createElement("button"));
    Object.assign(card.dataset, { feature: "global-open", project, id });
    card.click();
  }, { project: made.theirs.id, id: made.card.id });
  await expect(tabTitle()).toHaveText("Their card");
  noFaults();
});

test("a document opens as its note, and the panel follows the files", async () => {
  await openPlace("Plans"); // a folder starts closed
  await expect(panel().locator(".nav-folder-title", { hasText: "Later" }), "an empty folder shows too").toBeVisible();
  await panel().getByText("The plan", { exact: true }).click();
  await expect(page.locator(`${active} .cm-content`)).toContainText("Beans in spring.");
  await expect(panel().locator(".is-active")).toHaveText("The plan");
  const notes = () => page.evaluate(() => window.app.workspace.getLeavesOfType("markdown").length);
  expect(await notes()).toBe(1);
  await panel().getByText("The plan", { exact: true }).click({ modifiers: ["Control"] });
  await expect.poll(notes).toBe(2);
  await shot(page, "panel-document");
  const file = path.join(vault, "Pencils", placeOf(made.document)), copy = path.join(path.dirname(file), "d-copy0001.md");
  await fs.writeFile(copy, (await fs.readFile(file, "utf8")).replace(made.document.id, "d-copy0001").replace("title: The plan", "title: A second plan"));
  await expect(panel().getByText("A second plan", { exact: true })).toBeVisible();
  await fs.rm(copy);
  await expect(panel().getByText("A second plan", { exact: true })).toHaveCount(0);
  await expect(panel().getByText("The plan", { exact: true })).toBeVisible();
  noFaults();
});
