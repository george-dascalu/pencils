// Defect report: New, then Document, gave no name box. The page opened as "Untitled document"
// and typed text went nowhere. It uses the same path as the + button of the document list.
import { test, expect, useApp, onDevices } from "../fixtures.mjs";
import { documentName, editorSource } from "../helpers/documents.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Naming", key: "NM" });
  await store.createDocument(project.id, { title: "Existing", body: "Text." });
  return { project };
});

async function newDocument(page, tap) {
  const press = (locator) => (tap ? locator.tap() : locator.click());
  await press(page.locator(".topbar .new-menu:not(.phone-new-task) > summary:visible, .topbar .phone-new-task > summary:visible").first());
  await press(page.locator('.topbar .new-menu-panel:visible [data-action="document-new"]'));
}
const panel = (page) => page.getByRole("dialog", { name: "Rename document", exact: true });

for (const from of ["documents", "list"]) {
  test(`New, then Document from ${from} asks for the name, and Enter puts the caret in the text`, async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/${from}`);
    await page.locator(from === "list" ? "#view-content" : "#document-form .cm-content").waitFor();
    await newDocument(page);
    const name = panel(page).getByLabel("Document name", { exact: true });
    await expect(name).toBeFocused();
    await page.keyboard.type(`Plan from ${from}`);
    await page.keyboard.press("Enter");
    await expect(panel(page)).toBeHidden();
    await expect(documentName(page)).toHaveText(`Plan from ${from}`);
    const text = page.getByRole("textbox", { name: "Document content", exact: true });
    await expect(text).toBeFocused();
    await page.keyboard.type("First line");
    await expect.poll(() => editorSource(page)).toBe("First line");
    await expect.poll(async () => (await app.store.snapshot(app.project.id)).documents.map((d) => d.title)).toContain(`Plan from ${from}`);
    await expect(text).toBeFocused();
  });
}

onDevices(["phone"], () => {
  test("on a phone, New then Document opens the name box and leaves the keyboard closed", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await page.locator("#view-content").waitFor();
    await newDocument(page, true);
    const name = panel(page).getByLabel("Document name", { exact: true });
    await expect(name).toHaveValue("Untitled document");
    await expect(name).not.toBeFocused();
    await name.tap();
    await name.fill("Phone plan");
    await name.press("Enter");
    await expect(panel(page)).toBeHidden();
    await expect(documentName(page)).toHaveText("Phone plan");
    await expect(page.locator('#document-form [data-document-action="tools"]')).toBeFocused();
  });
});
