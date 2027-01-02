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
  await expect(page.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your unsaved edits.");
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
  const linked = "We read the [[Pane brief|pane brief]] twice.";
  await expect.poll(async () => (await saved(notes.id)).body).toBe(linked);
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Mine.");
  await expect.poll(async () => (await saved(notes.id)).body).toBe(`${linked} Mine.`);
  await expect(pane.locator("[data-pane-save-problem]")).toBeHidden();
});

// Holds each save of a document until the test lets it go, in the order of the requests.
async function holdSaves(page, doc) {
  const saves = { held: [], open: false, go: (index) => saves.held[index](), all: () => { saves.open = true; saves.held.forEach((go) => go()); } };
  await page.route(`**/api/projects/${app.project.id}/documents/${doc.id}`, async (route) => {
    if (route.request().method() === "PATCH" && !saves.open) await new Promise((go) => saves.held.push(go));
    await route.continue();
  });
  return saves;
}
const answered = (page, doc) => page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().endsWith(doc.id));
const nothingWaits = (page) => expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease")).every((key) => localStorage[key] === "[]"))).toBe(true);

test("a name typed in a Rename panel that a merged save left old goes to review", async ({ page }) => {
  const doc = await app.store.createDocument(app.project.id, { title: "Old name", body: "Shared text." });
  await noLiveUpdates(page);
  await page.goto(address(doc));
  await expect(text(page)).toContainText("Shared text.");
  await app.store.updateDocument(app.project.id, doc.id, { revision: (await saved(doc.id)).revision, title: "Their name" });
  const saves = await holdSaves(page, doc);
  await text(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Mine.");
  await expect.poll(() => saves.held.length).toBe(1);
  await page.locator('#document-form [data-document-action="tools"]').click();
  await page.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Rename", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Rename document", exact: true }), name = panel.getByLabel("Document name", { exact: true });
  await expect(name).toHaveValue("Old name");
  saves.all();
  await expect.poll(async () => (await saved(doc.id)).body).toBe("Shared text. Mine.");
  await nothingWaits(page);
  await name.fill("My name");
  await panel.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your unsaved edits.");
  expect((await saved(doc.id)).title).toBe("Their name");
});

// Two documents with a tab each: the second one is open, and the first one is renamed from its tab or from the list.
async function twoTabs(page, title) {
  const doc = await app.store.createDocument(app.project.id, { title, body: "Shared text." }), open = await app.store.createDocument(app.project.id, { title: `${title} (open)`, body: "Open text." });
  for (const one of [doc, open]) {
    await page.goto(address(one));
    await expect(text(page)).toContainText(one.body);
  }
  return doc;
}
const changedElsewhere = async (doc, changes) => app.store.updateDocument(app.project.id, doc.id, { revision: (await saved(doc.id)).revision, ...changes });

test("a name typed on the tab of a document that another window renamed meanwhile goes to review", async ({ page }) => {
  const doc = await twoTabs(page, "Old tab name");
  await page.locator(`[data-document-tab="${doc.id}"]`).press("F2");
  const name = page.getByRole("textbox", { name: "File name", exact: true });
  await expect(name).toHaveValue("Old tab name");
  await changedElsewhere(doc, { title: "Their name" });
  await name.fill("My name");
  await name.press("Enter");
  await expect(page.locator(".app-save-warning")).toBeVisible();
  expect((await saved(doc.id)).title).toBe("Their name");
});

test("a name typed in the list for a document that another window renamed meanwhile goes to review", async ({ page }) => {
  const doc = await twoTabs(page, "Old list name");
  await openList(page);
  await page.getByRole("button", { name: "Actions for Old list name", exact: true }).click();
  await page.getByRole("dialog", { name: "Document actions" }).getByRole("button", { name: "Rename", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Rename document", exact: true }), name = panel.getByLabel("Document name", { exact: true });
  await expect(name).toHaveValue("Old list name");
  await changedElsewhere(doc, { title: "Their name" });
  await name.fill("My name");
  await panel.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.locator(".app-save-warning")).toBeVisible();
  expect((await saved(doc.id)).title).toBe("Their name");
});

test("a second name given while the first one waits for the server is the one that is saved", async ({ page }) => {
  const doc = await twoTabs(page, "Name without a server");
  let gone = true;
  await page.route(`**/api/projects/${app.project.id}/documents/${doc.id}`, (route) => (gone ? route.abort() : route.continue()));
  for (const title of ["First new name", "Second new name"]) {
    await page.locator(`[data-document-tab="${doc.id}"]`).press("F2");
    const name = page.getByRole("textbox", { name: "File name", exact: true });
    await name.fill(title);
    await name.press("Enter");
    await expect(page.locator(`[data-document-tab="${doc.id}"]`)).toContainText(title);
  }
  await expect(page.locator(".toast.error")).toHaveCount(0);
  gone = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await saved(doc.id)).title).toBe("Second new name");
});

test("a new name for a document whose text another window changed meanwhile keeps that text", async ({ page }) => {
  const doc = await twoTabs(page, "Plan to rename");
  await page.locator(`[data-document-tab="${doc.id}"]`).press("F2");
  const name = page.getByRole("textbox", { name: "File name", exact: true });
  await expect(name).toHaveValue("Plan to rename");
  await changedElsewhere(doc, { body: "Their text." });
  await name.fill("Renamed plan");
  await name.press("Enter");
  await expect.poll(async () => (await saved(doc.id)).title).toBe("Renamed plan");
  expect((await saved(doc.id)).body).toBe("Their text.");
  await expect(page.locator(`[data-document-tab="${doc.id}"]`)).toContainText("Renamed plan");
  await expect(page.locator(".app-save-warning")).toBeHidden();
});

test("text typed and taken back while a save of Properties was in flight does not stay in the file", async ({ page }) => {
  const doc = await app.store.createDocument(app.project.id, { title: "Plan with a slow save", body: "Original" });
  await page.goto(address(doc));
  await expect(text(page)).toContainText("Original");
  const saves = await holdSaves(page, doc);
  await documentBarAction(page, "Properties");
  const tags = page.locator(".document-panel .document-properties").getByRole("textbox", { name: "Tags", exact: true });
  await tags.fill("plans");
  await tags.press("Tab");
  await expect.poll(() => saves.held.length, "the save of Properties is in flight").toBe(1);
  await page.keyboard.press("Escape");
  await text(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await expect.poll(() => saves.held.length, "the save of the text is in flight").toBe(2);
  // The answer gives the page the file's record, with the text from before the "!".
  const properties = answered(page, doc);
  saves.go(0);
  await properties;
  await expect.poll(async () => (await saved(doc.id)).tags).toEqual(["plans"]);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.keyboard.press("Backspace");
  await expect(text(page)).not.toContainText("!");
  saves.all();
  await nothingWaits(page);
  expect((await saved(doc.id)).body).toBe("Original");
  await expect(page.locator("[data-document-save-problem]")).toBeHidden();
});

test("Link mentions keeps text typed in the second pane while its save was in flight", async ({ page }) => {
  const make = (title, body) => app.store.createDocument(app.project.id, { title, body });
  const notes = await make("Notes typed in", "We read the slow brief twice."), brief = await make("Slow brief", "Goals.");
  for (const doc of [notes, brief]) {
    await page.goto(address(doc));
    await expect(text(page)).toContainText(doc.body);
  }
  await page.locator('#document-form [data-document-action="tools"]').click();
  await page.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Split side by side", exact: true }).click();
  const pane = page.getByRole("region", { name: "Second document" }), content = pane.locator(".cm-content");
  await expect(content).toContainText("We read the slow brief twice.");
  const saves = await holdSaves(page, notes);
  await documentTool(page, "Backlinks and mentions");
  await page.getByRole("button", { name: "Link mentions in Notes typed in", exact: true }).click();
  await expect.poll(() => saves.held.length, "the save of the links is in flight").toBe(1);
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" TYPED");
  await expect.poll(() => saves.held.length, "the save of the typed text is in flight").toBe(2);
  const links = answered(page, notes);
  saves.go(0);
  await links;
  await expect.poll(async () => (await saved(notes.id)).body).toContain("[[");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(content, "the pane is not drawn again over the typed text").toContainText("TYPED");
  saves.all();
  // The typed text met the links: it stays on screen and goes to review.
  await expect(pane.locator("[data-pane-save-problem]")).toContainText("This document changed elsewhere.");
  await expect(content).toContainText("TYPED");
});

test("text typed and taken back in the second pane while a rename was in flight does not stay in the file", async ({ page }) => {
  const make = (title, body) => app.store.createDocument(app.project.id, { title, body });
  const paned = await make("Pane with a slow rename", "Original"), first = await make("First with a slow rename", "First text.");
  for (const doc of [paned, first]) {
    await page.goto(address(doc));
    await expect(text(page)).toContainText(doc.body);
  }
  await page.locator('#document-form [data-document-action="tools"]').click();
  await page.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Split side by side", exact: true }).click();
  const pane = page.getByRole("region", { name: "Second document" }), content = pane.locator(".cm-content");
  await expect(content).toContainText("Original");
  const saves = await holdSaves(page, paned);
  // F2 on a tab renames its document and does not open it.
  await page.locator(`[data-document-tab="${paned.id}"]`).press("F2");
  const name = page.getByRole("textbox", { name: "File name", exact: true });
  await name.fill("Renamed slowly");
  await name.press("Enter");
  await expect.poll(() => saves.held.length, "the rename is in flight").toBe(1);
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  const renamed = answered(page, paned);
  saves.go(0);
  await renamed;
  await expect.poll(async () => (await saved(paned.id)).title).toBe("Renamed slowly");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.keyboard.press("Backspace");
  await expect(content).not.toContainText("!");
  saves.all();
  await nothingWaits(page);
  expect((await saved(paned.id)).body).toBe("Original");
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
