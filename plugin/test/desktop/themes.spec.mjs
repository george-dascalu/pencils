// Text on the views has enough contrast in the colours of Obsidian. Community themes come with task C4.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { active, inTab, openPlace, page, shot, useObsidian } from "./obsidian.mjs";

useObsidian();
const axe = await fs.readFile("node_modules/axe-core/axe.min.js", "utf8");
for (const theme of ["moonstone", "obsidian"]) test(`the text of each view has enough contrast with the theme ${theme}`, async () => {
  test.setTimeout(60000);
  await page.evaluate((name) => window.app.changeTheme(name), theme);
  for (const view of ["List", "Kanban", "Table", "Calendar", "Timeline", "Capacity", "Project canvas"]) {
    await openPlace(view);
    await inTab().locator("#view-content > *, .canvas [data-node]").first().waitFor({ timeout: 8000 });
    await expect(inTab().locator("html")).toHaveAttribute("data-theme", theme === "moonstone" ? "light" : "dark");
    await page.waitForTimeout(300); // the colours have a short transition
    const frame = await (await page.locator(`${active} iframe[data-page]`).elementHandle()).contentFrame();
    await frame.evaluate(axe);
    const { faint, good } = await frame.evaluate(async () => {
      const { violations, passes } = await window.axe.run(document, { runOnly: ["color-contrast"] }), all = (list) => list.flatMap(({ nodes }) => nodes);
      return { good: all(passes).length, faint: all(violations).map(({ target, any }) => `${target} ${any[0].data.fgColor} on ${any[0].data.bgColor} = ${any[0].data.contrastRatio}`) };
    });
    expect(good, `${view} has text to compare`).toBeGreaterThan(5);
    expect.soft(faint, view).toEqual([]);
    await shot(page, `look-${theme}-${view.replace(/\W+/g, "-")}`);
  }
});
