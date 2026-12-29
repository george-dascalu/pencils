// Defect report: a [[document]] link in a card description was unresolved and a click did nothing.
import { test, expect, useApp } from "../fixtures.mjs";
import { documentName } from "../helpers/documents.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Card links", key: "CL" });
  const doc = await store.createDocument(project.id, { title: "Programme outline", body: "Outline." });
  const task = await store.createTask(project.id, { title: "Plan", body: "Read [[Programme outline]] and [[No such page]].\n" });
  return { project, doc, task };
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
