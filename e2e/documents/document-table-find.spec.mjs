// Defect report: Ctrl+F from a table cell in Live preview left focus in the cell, so the typed
// word went into the table and was saved.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { documentTool, editorSource, openNewDocument } from "../helpers/documents.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Table find", key: "TF" }) }));
const body = "Intro words.\n\n| A | B |\n| --- | --- |\n| one | two |\n";

for (const key of ["Control+f", "Meta+f"]) {
  test(`${key} from a table cell moves to Find and leaves the table unchanged`, async ({ page }) => {
    await findFrom(page, key);
  });
}
async function findFrom(page, key) {
  const doc = await openNewDocument(page, app, app.project.id, { body, waitFor: '[aria-label="Row 1, column 1"]' });
  const cell = page.getByRole("textbox", { name: "Row 1, column 1", exact: true });
  await cell.click();
  await expect(cell).toBeFocused();
  await page.keyboard.press(key);
  const find = page.getByRole("searchbox", { name: "Find in document", exact: true });
  await expect(find).toBeFocused();
  await page.keyboard.type("two");
  await expect(find).toHaveValue("two");
  await expect(cell).toHaveText("one");
  expect(await editorSource(page)).toBe(body);
  expect((await app.store.getDocument(app.project.id, doc.id)).body).toBe(doc.body);
  // Find again, with the panel open: from the cell back to the field.
  await cell.click();
  await page.keyboard.press(key);
  await expect(find).toBeFocused();
}

test("Control+f from a paragraph moves to Find", async ({ page }) => {
  await openNewDocument(page, app, app.project.id, { body });
  await page.locator(".cm-line").first().click();
  await page.keyboard.press("Control+f");
  await expect(page.getByRole("searchbox", { name: "Find in document", exact: true })).toBeFocused();
});

// Review, 29 December 2026: on touch, only a tap on a text field may open the keyboard (AGENTS.md).
// Find from Document tools is a button, so the field waits for a tap and focus goes to Close.
onDevices(["ipad"], () => {
  test("Find from Document tools leaves the keyboard closed", async ({ page }) => {
    await openNewDocument(page, app, app.project.id, { body });
    await documentTool(page, "Find in document", { tap: true });
    const find = page.getByRole("searchbox", { name: "Find in document", exact: true });
    await expect(find).toBeVisible();
    await expect(find).not.toBeFocused();
    await find.tap();
    await expect(find).toBeFocused();
  });
});
