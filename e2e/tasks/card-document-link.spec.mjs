// Defect report: a [[document]] link in a card description was unresolved and a click did nothing.
import { test, expect, useApp } from "../fixtures.mjs";
import { documentName } from "../helpers/documents.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Card links", key: "CL" });
  const doc = await store.createDocument(project.id, { title: "Programme outline", body: "Outline." });
  const task = await store.createTask(project.id, { title: "Plan", body: "Read [[Programme outline]] and [[No such page]].\n" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "note", type: "sticky", text: "See [[Programme outline]] here", x: 80, y: 150, w: 300, h: 200, color: "#f5e7a2" }] });
  return { project, doc, task, board };
});

test("a [[document]] link in a card description opens the document", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action=task-open][data-id="${app.task.id}"]:visible`).first().click();
  const form = page.locator("#task-form");
  await expect(form.locator(".unresolved-link")).toHaveText("No such page");
  await form.getByRole("button", { name: "Programme outline", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(documentName(page)).toHaveText("Programme outline");
  await expect(page).toHaveURL(new RegExp(`documents/${app.doc.id}`));
  expect((await app.store.snapshot(app.project.id)).tasks[0].body).toContain("[[Programme outline]] and [[No such page]]");
});

// Review, 29 December 2026: the same editor edits board text, where a click on the link left the board.
test("a click on a document link in a board note that is open for editing stays on the board", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/board/${app.board.id}`);
  await page.locator("[data-node=note]").dblclick();
  const editor = page.locator(".inline-editing .inline-rich");
  await expect(editor).toBeVisible();
  await editor.locator('[data-kind="document"]').click();
  await expect(editor, "the note stays open").toBeVisible();
  await expect(page).toHaveURL(new RegExp(`board/${app.board.id}`));
});
