// A touch screen: Pencils shows other parts there than for a mouse, also on a wide screen.
import { test, expect } from "@playwright/test";
import { active, inTab, noFaults, openPlace, page, phone, useObsidian } from "./obsidian.mjs";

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
