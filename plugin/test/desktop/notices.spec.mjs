// Owner's report from the iPhone (F0.25-12): with a warning above it, the week was cut in the middle of the page.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { inTab, noFaults, openPlace, page, phone, rows, shot, useObsidian } from "./obsidian.mjs";

useObsidian(async (vault) => {
  const projects = path.join(vault, "Pencils", "Projects");
  for (const name of await fs.readdir(projects)) {
    const id = /^id: *"?([\w-]+)/m.exec(await fs.readFile(path.join(projects, name, "project.md"), "utf8"))[1];
    await fs.mkdir(path.join(projects, name, "tasks"), { recursive: true });
    await fs.writeFile(path.join(projects, name, "tasks", "t-deadbeef.md"), `---\nid: t-0badcafe\nproject: ${id}\ntitle: Odd\n---\n`);
  }
});

test("on a phone a warning is below Obsidian's header, and the view has the rest of the page", async () => {
  await phone();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  const warning = inTab().getByText("1 vault issue needs attention"), view = inTab().locator("#view-content"), box = async (one) => { const { y, height } = await one.boundingBox(); return [y, y + height]; };
  const inset = await inTab().locator(":root").evaluate(() => { const one = document.body.appendChild(document.createElement("div")); one.style.height = "var(--inset-top)"; const { height } = one.getBoundingClientRect(); one.remove(); return height; });
  expect(inset).toBeGreaterThan(40);
  const right = async (name) => {
    const [[top, bottom], [start, end]] = [await box(warning), await box(view)];
    expect.soft(top, `${name}: the warning is below the header`).toBeGreaterThanOrEqual(inset);
    expect.soft(start - bottom, `${name}: the view starts below the warning`).toBeGreaterThanOrEqual(0);
    expect.soft(start - bottom, `${name}: the view starts there`).toBeLessThan(70);
    expect.soft(Math.round(end), `${name}: the view goes to the end of the page`).toBe(844);
  };
  await right("List");
  expect((await box(rows().first()))[0], "the rows start with the view").toBeLessThan((await box(view))[0] + 80);
  await shot(page, "phone-warning-list");
  await openPlace("Calendar");
  await inTab().locator("#calendar-mode").selectOption("week", { force: true });
  await expect(inTab().locator(".calendar-hours-scroll")).toBeVisible({ timeout: 8000 });
  await right("Calendar");
  await shot(page, "phone-warning-week");
  noFaults();
});
