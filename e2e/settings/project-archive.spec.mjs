// UX review, 29 December 2026: "Archive project" acted on one press, with no question and no
// message, and the project left the Projects list. It now asks first and says what it did.
import { test, expect, useApp } from "../fixtures.mjs";
import { openSettingsPage } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Old venue", key: "OV" });
  await store.createProject({ title: "New venue", key: "NV" });
  return { project };
});
const archived = async () => (await app.store.snapshot(app.project.id)).project.archived;

test("Archive project asks first, says what it did, and Cancel changes nothing", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/overview`);
  await page.locator("#view-content").waitFor();
  await openSettingsPage(page, "advanced");
  await page.getByRole("button", { name: "Archive project", exact: true }).click();
  const question = page.getByRole("alertdialog", { name: "Archive this project?" });
  await expect(question).toContainText("Old venue leaves the Projects list");
  await question.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(question).toHaveCount(0);
  expect(await archived()).toBeFalsy();
  await page.getByRole("button", { name: "Archive project", exact: true }).click();
  await question.getByRole("button", { name: "Archive project", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("Old venue is archived.");
  await expect.poll(archived).toBe(true);
});

test("Move project to Trash names the place that brings it back", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/advanced`);
  const place = "Settings → Appearance & workspace → Recovery & backups";
  await expect(page.locator(".setting-group.danger")).toContainText(place);
  await page.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(page.getByRole("alertdialog", { name: "Move this project to Trash?" })).toContainText(place);
  await page.keyboard.press("Escape");
});
