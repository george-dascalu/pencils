// A touch screen: Pencils shows other parts there than for a mouse, also on a wide screen.
import { test, expect } from "@playwright/test";
import { active, inTab, noFaults, openCardsIn, openPlace, page, phone, rows, useObsidian } from "./obsidian.mjs";

useObsidian(null, { touch: true });

test("on an iPad the button in the header shows the search and the filters of List, Tree, Table and Kanban", async () => {
  await phone("is-tablet", 1180, 820);
  for (const name of ["List", "Tree", "Table", "Kanban"]) {
    await openPlace(name);
    await inTab().locator("#view-content > *").first().waitFor({ timeout: 8000 });
    expect(await inTab().locator(":root").evaluate(() => matchMedia("(pointer: coarse)").matches), "the test is a touch screen").toBe(true);
    await expect(inTab().locator("#search"), name).toBeHidden();
    await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
    await expect(inTab().locator("#search"), name).toBeVisible();
    await expect(inTab().locator('#view-toolbar [data-board-menu="filters"] > summary'), name).toBeVisible();
  }
  noFaults();
});

for (const [name, ...size] of [["landscape", 1180, 820], ["portrait", 820, 1180]]) test(`on an iPad in ${name} a person drags the edge of the card panel, and the text has the toolbar of Obsidian`, async () => {
  await openCardsIn("A panel in the view");
  await phone("is-tablet", ...size);
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await inTab().locator('.task-row [data-action="task-open"]:visible').first().click();
  const card = inTab().locator("dialog.task-dialog"), handle = inTab().getByRole("separator", { name: "Resize card panel" });
  await expect(handle).toBeVisible();
  const frame = await page.locator(`${active} iframe[data-page]`).boundingBox(), grip = await handle.boundingBox(), wide = (await card.boundingBox()).width;
  expect(Math.min(grip.width, grip.height)).toBeGreaterThanOrEqual(44);
  expect(grip.x, "all of it is in the tab").toBeGreaterThanOrEqual(frame.x);
  await card.locator(".task-description .inline-rich").click();
  await expect(page.locator(".mobile-toolbar")).toBeVisible(); // the row of Pencils and its … menu are away (F0.25-33)
  await expect(card.locator(".task-description .rich-toolbar-shell")).toBeHidden();
  await page.mouse.move(grip.x + 22, grip.y + 48);
  await page.mouse.down();
  await page.mouse.move(grip.x + 142, grip.y + 48, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round(wide - (await card.boundingBox()).width)).toBe(120);
  noFaults();
});
