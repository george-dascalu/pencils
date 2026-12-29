// An editor that shows older content than the page's record (review of the lost-edit routes). A save
// of Properties or a rename gives the page the file's record, and a merged save gives it the joined
// one, and none of them draws the editor again. The next edit starts from what the editor showed: it
// joins the other writer's change, or it keeps its text on screen and asks for a review.
import { test as base, expect, useApp } from "../fixtures.mjs";
import { documentBarAction, documentTool } from "../helpers/documents.mjs";
import { openList } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Stale editors", key: "SE" }) }));
// The second page, in the same browser context. The fixtures watch only `page`.
const test = base.extend({
  other: async ({ context, page: _ }, use) => {
    const other = await context.newPage(), errors = [];
    other.on("pageerror", (error) => errors.push(error.message));
    await use(other);
    expect(errors, "no page errors in the second page").toEqual([]);
  },
});

const saved = (id) => app.store.getDocument(app.project.id, id);
const address = (doc) => `${app.base}/#project/${app.project.id}/documents/${doc.id}`;
const text = (page) => page.getByRole("textbox", { name: "Document content", exact: true });
// A page gets no live update here, as when its cursor stays in a text field: an empty answer to the
// background refresh. The page then learns of another writer's change only from its own saves.
const noLiveUpdates = (page) => page.route(/\/delta\?since=/, (route) => route.fulfill({ json: { version: 0, records: [] } }));
const anotherWriter = async (doc, body) => app.store.updateDocument(app.project.id, doc.id, { revision: (await saved(doc.id)).revision, body });

test("text typed after a save of Properties that brought another writer's text goes to review", async ({ page }) => {
  const doc = await app.store.createDocument(app.project.id, { title: "Plan with properties", body: "Shared text." });
  await noLiveUpdates(page);
  await page.goto(address(doc));
  await expect(text(page)).toContainText("Shared text.");
  await anotherWriter(doc, "Text from another writer.");
  await documentBarAction(page, "Properties");
  const tags = page.locator(".document-panel .document-properties").getByRole("textbox", { name: "Tags", exact: true });
  await tags.fill("plans");
  await tags.press("Tab");
  await expect.poll(async () => (await saved(doc.id)).tags).toEqual(["plans"]);
  await page.keyboard.press("Escape");
  await expect(text(page), "the editor is not drawn again").toContainText("Shared text.");
  await text(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Mine.");
  await expect(page.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your pending save.");
  expect((await saved(doc.id)).body).toBe("Text from another writer.");
});

test("text typed in the second pane after a rename that brought another writer's text goes to review", async ({ page }) => {
  const make = (title, body) => app.store.createDocument(app.project.id, { title, body });
  const paned = await make("Second pane plan", "Pane text."), first = await make("First pane plan", "First text.");
  await noLiveUpdates(page);
  for (const doc of [paned, first]) {
    await page.goto(address(doc));
    await expect(text(page)).toContainText(doc.body);
  }
  await page.locator('#document-form [data-document-action="tools"]').click();
  await page.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Split side by side", exact: true }).click();
  const pane = page.getByRole("region", { name: "Second document" }), content = pane.locator(".cm-content");
  await expect(content).toContainText("Pane text.");
  await anotherWriter(paned, "Text from another writer.");
  await openList(page);
  await page.getByRole("button", { name: "Actions for Second pane plan", exact: true }).click();
  await page.getByRole("dialog", { name: "Document actions" }).getByRole("button", { name: "Rename", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Rename document" });
  await panel.getByLabel("Document name").fill("Renamed pane plan");
  await panel.getByRole("button", { name: "Rename", exact: true }).click();
  await expect.poll(async () => (await saved(paned.id)).title).toBe("Renamed pane plan");
  // The list covers the second pane: close it from its tab.
  await page.locator('.tabs [data-view="documents"][aria-current="page"]').click();
  await expect(page.locator("#list-panel")).toBeHidden();
  await expect(content, "the pane is not drawn again").toContainText("Pane text.");
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Mine.");
  await expect(pane.locator("[data-pane-save-problem]")).toContainText("This document changed elsewhere.");
  expect((await saved(paned.id)).body).toBe("Text from another writer.");
});

test("the second pane shows the links that Link mentions made in its document, and typing keeps them", async ({ page }) => {
  const make = (title, body) => app.store.createDocument(app.project.id, { title, body });
  const notes = await make("Notes in the pane", "We read the pane brief twice."), brief = await make("Pane brief", "Goals.");
  for (const doc of [notes, brief]) {
    await page.goto(address(doc));
    await expect(text(page)).toContainText(doc.body);
  }
  await page.locator('#document-form [data-document-action="tools"]').click();
  await page.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Split side by side", exact: true }).click();
  const pane = page.getByRole("region", { name: "Second document" }), content = pane.locator(".cm-content");
  await expect(content).toContainText("We read the pane brief twice.");
  await documentTool(page, "Backlinks and mentions");
  await page.getByRole("button", { name: "Link mentions in Notes in the pane", exact: true }).click();
  const linked = `We read the [[${(await saved(brief.id)).file.replace(/\.md$/, "")}|pane brief]] twice.`;
  await expect.poll(async () => (await saved(notes.id)).body).toBe(linked);
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Mine.");
  await expect.poll(async () => (await saved(notes.id)).body).toBe(`${linked} Mine.`);
  await expect(pane.locator("[data-pane-save-problem]")).toBeHidden();
});

// Table documents: each page has its own spreadsheet engine, and a save sends the whole workbook.
const table = (title) => app.store.mutate(() => app.store.createDocument(app.project.id, { title, document_type: "table", body: "" }));
const ready = (host) => expect(host.locator(".document-sheet")).toHaveAttribute("data-ready", "true");
async function write(host, cell, value) {
  await host.locator(`[data-sheet-cell=${cell}]`).click();
  const field = host.getByRole("textbox", { name: "Cell value or formula", exact: true });
  await field.fill(value);
  await field.press("Enter");
}
const cells = async (id) => {
  const rows = (await saved(id)).table.workbook.sheets["sheet-1"].cellData;
  return Object.entries(rows).flatMap(([row, columns]) => Object.entries(columns).filter(([, cell]) => cell.v != null && cell.v !== "").map(([column, cell]) => `${"ABCDEFGH"[column]}${Number(row) + 1}=${cell.v}`));
};

test("a cell typed after a merged save keeps the cell that the other page saved", async ({ page, other }) => {
  const doc = await table("Shared table");
  await noLiveUpdates(other);
  for (const each of [page, other]) {
    await each.goto(address(doc));
    await ready(each.locator("#document-form"));
  }
  await write(page.locator("#document-form"), "A1", "From A");
  await expect.poll(() => cells(doc.id)).toEqual(["A1=From A"]);
  const grid = other.locator("#document-form");
  // The second page's save is refused and merged. Its grid does not show the first page's cell.
  await write(grid, "B2", "From B");
  await expect.poll(() => cells(doc.id)).toEqual(["A1=From A", "B2=From B"]);
  await expect(grid.locator("[data-sheet-cell=A1]")).toHaveText("");
  await write(grid, "C3", "Again");
  await expect.poll(() => cells(doc.id)).toEqual(["A1=From A", "B2=From B", "C3=Again"]);
  await expect(other.locator("[data-document-save-problem]")).toBeHidden();
});

test("a cell typed in the second pane after a merged save keeps the cell that the other page saved", async ({ page, other }) => {
  const doc = await table("Shared table in a pane"), first = await app.store.createDocument(app.project.id, { title: "Beside the table", body: "First text." });
  // The first page opens the table first: the pages share one browser storage, and a document that opens ends a split that shows it.
  await page.goto(address(doc));
  await ready(page.locator("#document-form"));
  await noLiveUpdates(other);
  await other.goto(address(first));
  await other.locator('#document-form [data-document-action="tools"]').click();
  await other.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Split side by side", exact: true }).click();
  const pane = other.locator(".document-pane");
  await pane.getByRole("combobox", { name: "Document in the second pane", exact: true }).selectOption(doc.id);
  await ready(pane);
  await write(page.locator("#document-form"), "A1", "From A");
  await expect.poll(() => cells(doc.id)).toEqual(["A1=From A"]);
  await write(pane, "B2", "From B");
  await expect.poll(() => cells(doc.id)).toEqual(["A1=From A", "B2=From B"]);
  await expect(pane.locator("[data-sheet-cell=A1]")).toHaveText("");
  await write(pane, "C3", "Again");
  await expect.poll(() => cells(doc.id)).toEqual(["A1=From A", "B2=From B", "C3=Again"]);
  await expect(pane.locator("[data-pane-save-problem]")).toBeHidden();
});
