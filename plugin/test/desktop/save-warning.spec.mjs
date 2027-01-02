// A change that the store did not take (F0.25-23). The page had its warning only in its own top bar, which a tab of Obsidian does
// not have: on a phone, an empty place at the end of the Calendar's bar was all that a person saw (owner's report, 2 January 2027).
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { active, inTab, noFaults, note, openCardsIn, openPlace, OTHER_HOME, page, phone, rows, shot, useObsidian, vault } from "./obsidian.mjs";

useObsidian();
const line = () => inTab().locator(".page-notices .app-save-warning-toggle"), box = async (one) => { const { x, y, width, height } = await one.boundingBox(); return { x, y, right: x + width, bottom: y + height }; };

for (const kind of ["the desktop", "a phone"]) test(`on ${kind} a line above the view says that a change is not saved and why, until it is saved`, async () => {
  const home = path.join(vault, "Pencils", "Home device.md");
  await openCardsIn("A panel in the view");
  if (kind === "a phone") await phone();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await expect(line()).toBeHidden();
  await fs.writeFile(home, OTHER_HOME);
  await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.home)).toBe(false);
  await fs.writeFile(home, OTHER_HOME.replace("name:", "format: 99\nname:")); // from now, this device saves nothing
  await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.readOnly), { timeout: 8000 }).toBe(true);
  const [waits, other] = await Promise.all([0, 1].map(async (at) => note("", `id: ${await rows().nth(at).getAttribute("data-task-order-row")}`)));
  await rows().first().locator('[data-action="task-open"]:visible').first().click();
  const editor = inTab().locator("dialog.task-dialog");
  await editor.locator('[name="title"]').fill("Kept on this device");
  await expect(line()).toContainText("Changes could not be saved", { timeout: 8000 });
  await expect(editor.getByText("changes kept on this device"), "the card says it too, because it lies over the line on a phone").toBeVisible();
  await page.locator(".notice").evaluateAll((all) => all.forEach((one) => one.remove())); // it lies over the page
  await editor.locator('[data-action="dialog-close"]:visible').first().click();
  await expect(editor).toHaveCount(0);
  // The change that waits does not stop what Sync brings: the Calendar had an old time and an old status, and the note was correct (owner's report, 2 January 2027).
  for (const [file, line, text] of [[waits, /^priority: .*$/m, "priority: urgent"], [other, /^title: .*$/m, "title: From the other device"]]) await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(line, text));
  await expect(rows().filter({ hasText: "From the other device" }), "another card").toHaveCount(1, { timeout: 8000 });
  const shown = rows().filter({ hasText: "Kept on this device" });
  await expect(shown, "the change that waits").toHaveCount(1);
  await expect(shown.getByText("Urgent").or(shown.locator('[title*="Urgent"], [aria-label*="Urgent"]')).first(), "the other values are those of the note").toBeAttached();
  for (const view of ["List", "Calendar"]) {
    await openPlace(view);
    await expect(line(), view).toBeVisible({ timeout: 8000 });
    const first = await box(line()), content = await box(inTab().locator("#view-content")), header = await box(page.locator(`${active} .view-header`));
    expect(first.y, `${view}: below the header of Obsidian`).toBeGreaterThanOrEqual(header.bottom - 1);
    expect(content.y, `${view}: the view is below the line`).toBeGreaterThanOrEqual(first.bottom);
    expect(first.right - first.x, `${view}: the line has the width of the view`).toBeGreaterThan((content.right - content.x) * 0.9);
    expect(first.bottom - first.y).toBeLessThanOrEqual(48);
    await shot(page, `save-warning-${view}-${kind.replace(/ /g, "-")}`);
  }
  if (kind === "a phone") expect((await box(inTab().locator("#calendar-mode-button"))).right, "no empty place at the end of the bar").toBeGreaterThan(376);
  await line().click();
  const details = inTab().locator("#save-warning-details");
  await expect(details).toBeVisible();
  await expect(details).toContainText("read-only");
  await expect(details).toContainText("kept on this device");
  await shot(page, `save-warning-details-${kind.replace(/ /g, "-")}`);
  await fs.writeFile(home, OTHER_HOME.replace("name:", "format: 3\nname:"));
  await expect.poll(() => page.evaluate(() => window.app.plugins.plugins.pencils.store.readOnly), { timeout: 8000 }).toBe(false);
  await details.getByRole("button", { name: "Recovery" }).click();
  await inTab().getByRole("button", { name: "Retry save" }).first().click({ timeout: 8000 });
  await expect.poll(() => note("Kept on this device").then(() => true, () => false), { timeout: 8000 }).toBe(true);
  await expect(line()).toBeHidden();
  noFaults();
});
