// Text on the views has enough contrast in the colours of Obsidian. Community themes come with task C4.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { active, inTab, openPlace, page, shot, useObsidian } from "./obsidian.mjs";

useObsidian();
const axe = await fs.readFile("node_modules/axe-core/axe.min.js", "utf8");
for (const theme of ["moonstone", "obsidian"]) test(`the text of each view has enough contrast with the theme ${theme}`, async () => {
  test.setTimeout(60000);
  await page.evaluate((name) => window.app.changeTheme(name), theme);
  // A message had white text on white here: the box has a colour of Obsidian, so the text has one too.
  await openPlace("Project canvas");
  await inTab().locator(".canvas [data-node]").first().waitFor({ timeout: 8000 });
  await inTab().locator(":root").evaluate(() => window.PencilsToast("Board moved."));
  const toast = await inTab().locator(".toast").evaluate((one) => {
    const light = (text) => { const canvas = new OffscreenCanvas(1, 1).getContext("2d"); canvas.fillStyle = text; canvas.fillRect(0, 0, 1, 1); const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const { color, backgroundColor, borderTopWidth } = getComputedStyle(one), [low, high] = [light(color), light(backgroundColor)].sort((a, b) => a - b);
    return { contrast: (high + 0.05) / (low + 0.05), border: borderTopWidth };
  });
  expect(toast.contrast).toBeGreaterThan(4.5);
  expect(toast.border, "the box has an edge on a page of the same colour").toBe("1px");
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
