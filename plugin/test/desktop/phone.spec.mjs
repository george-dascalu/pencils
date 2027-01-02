// The phone and the iPad, in the emulation of Obsidian. A real device is the owner's check (task D2).
import { test, expect } from "@playwright/test";
import { active, command, fingers, inTab, noFaults, openPlace, page, panel, phone, rows, shot, useObsidian } from "./obsidian.mjs";

useObsidian();
const box = async (one) => { const { x, y, width, height } = await one.boundingBox(); return { x, y, width, height, bottom: y + height }; };

test("on a phone a board has the full screen, one finger moves the view and two fingers zoom it", async () => {
  await phone();
  await openPlace("Project canvas");
  const sticky = inTab().locator('[data-node="n-note"]'), nodes = inTab().locator(".canvas [data-node]"), places = () => nodes.evaluateAll((all) => all.map((one) => one.style.cssText));
  await expect(nodes).toHaveCount(4, { timeout: 8000 });
  await inTab().getByRole("button", { name: "Navigate" }).click();
  await inTab().locator('[data-tool="hand"]').click();
  const frame = await box(page.locator(`${active} iframe[data-page]`));
  expect([frame.y, frame.bottom]).toEqual([0, 844]);
  await shot(page, "phone-board");
  const touch = await fingers(), first = await box(sticky), at = await places(), middle = [first.x + first.width / 2, first.y + first.height / 2];
  await touch([middle], [[middle[0] - 40, middle[1] + 70]]);
  await expect.poll(async () => Math.round((await box(sticky)).y - first.y), "the view follows the finger").toBeGreaterThan(40);
  const moved = await box(sticky);
  await touch([[150, 400], [240, 400]], [[90, 400], [300, 400]]);
  await expect.poll(async () => (await box(sticky)).width / moved.width, "the board is larger").toBeGreaterThan(1.5);
  expect(await places(), "no object has a new place").toEqual(at);
  noFaults();
});

test("on an iPad a card opens beside the List, and the last row is above the home indicator", async () => {
  await phone("is-tablet", 1180, 820);
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await page.evaluate(() => document.body.style.setProperty("--safe-area-inset-bottom", "20px"));
  await page.setViewportSize({ width: 1180, height: 620 }); // a new size sends the insets again, and the List must scroll. Below 600 it is a phone.
  await expect(page.locator("body")).toHaveClass(/is-tablet/);
  await inTab().locator("#view-content").evaluate((one) => { one.scrollTop = 9999; });
  await expect.poll(async () => (await box(rows().last())).bottom).toBeLessThanOrEqual(600);
  expect(await inTab().locator("#view-content").evaluate((one) => one.scrollTop)).toBeGreaterThan(0);
  const list = page.locator(`.workspace-leaf:has(iframe[data-page])`);
  await inTab().locator('.task-row [data-action="task-open"]:visible').last().click();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toBeVisible();
  const [left, right] = [await box(list), await box(page.locator(".workspace-leaf:has(.pencils-card)"))];
  expect(right.x, "the List stays, and the card is at its side").toBeGreaterThanOrEqual(left.x + left.width - 2);
  await shot(page, "ipad-card");
  noFaults();
});

test("a page that loads while the bars of Obsidian are away gets the same insets", async () => {
  await phone();
  await page.evaluate(() => window.app.vault.setConfig("autoFullScreen", true));
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  const inset = () => inTab().locator(":root").evaluate((root) => root.style.getPropertyValue("--inset-top")), before = await inset();
  expect(before).not.toBe("");
  await inTab().locator("#view-content").evaluate((one) => { one.scrollTop = 120; });
  await expect(page.locator("body")).toHaveClass(/is-hidden-nav/);
  await inTab().locator(":root").evaluate((root) => { root.dataset.old = ""; });
  await page.evaluate(() => window.app.workspace.activeLeaf.view.draw());
  await expect(inTab().locator(":root:not([data-old])")).toBeAttached();
  await rows().first().waitFor({ timeout: 8000 });
  expect(await inset()).toBe(before);
});

// Owner's choice, 2 January 2027 (F0.25-31): the row with two icons took the height of one project and a half. Since 1.16
// Obsidian keeps the actions of its own side panels in their menu. 1.12 has no such menu, so the buttons stay there.
const more = () => page.locator(".workspace-drawer.mod-left .workspace-drawer-tab-menu"), line = (name) => page.locator(".menu .menu-item", { hasText: name });
for (const [name, ...kind] of [["a phone"], ["an iPad", "is-tablet", 1180, 820]]) test(`on ${name} the projects start at the top of the panel, its menu has the actions, and a finger has 44px`, async () => {
  await phone(...kind);
  await command(page, "projects");
  const project = panel().locator(".nav-folder-title").first(), dots = panel().locator(".pencils-more").first(), button = panel().getByRole("button", { name: "New project" });
  await expect(project).toBeVisible();
  const width = await page.evaluate(() => { // a long name must not take the width of the button
    const { view } = window.app.workspace.getLeavesOfType("pencils-projects")[0];
    view.draw(JSON.parse(view.drawn).map((one) => ({ ...one, title: `${one.title} `.repeat(4) })));
    return view.contentEl.querySelector(".pencils-more").getBoundingClientRect().width;
  });
  expect(Math.round(width)).toBe(44);
  for (const one of [project, panel().locator(".nav-file-title").first(), dots]) expect(Math.round((await box(one)).height)).toBe(44);
  if (!await more().count()) {
    expect((await box(button)).bottom, "in Obsidian 1.12 the buttons are above the projects, and not below the bar of iOS").toBeLessThanOrEqual((await box(project)).y);
    return noFaults();
  }
  await expect(button).toHaveCount(0);
  expect((await box(project)).y - (await box(panel())).y, "no row is above the projects").toBeLessThanOrEqual(16);
  await shot(page, `panel-${kind[0] || "is-phone"}`);
  await more().click();
  await expect(page.locator(".menu .menu-item-title"), "the last line is from Obsidian").toHaveText(["Find a card", "New project", "Close"]);
  await shot(page, `panel-menu-${kind[0] || "is-phone"}`);
  await line("Find a card").click();
  await expect(page.locator(".prompt-input")).toHaveAttribute("placeholder", "Find a card");
  noFaults();
});

test("on a phone a folder with no projects has a button for the first one", async () => {
  await phone();
  await command(page, "projects");
  await expect(panel().locator(".nav-folder-title").first()).toBeVisible();
  const buttons = await page.evaluate(() => { // in one step, because the next look at the files draws the projects again
    const { view } = window.app.workspace.getLeavesOfType("pencils-projects")[0];
    view.draw([]);
    const all = [...view.contentEl.querySelectorAll("button")].filter((one) => (one.ariaLabel || one.textContent) === "New project");
    all[0]?.click();
    return all.length;
  });
  expect(buttons, "one button, in the menu's version and in the version with the row").toBe(1);
  await expect(inTab().locator("#project-form")).toBeVisible({ timeout: 8000 });
  noFaults();
});

test("on a phone the form of a project is between the bars", async () => {
  await phone();
  await command(page, "projects");
  await expect(panel().locator(".nav-folder-title").first()).toBeVisible();
  if (await more().count()) { await more().click(); await line("New project").click(); } else await panel().getByRole("button", { name: "New project" }).click();
  const form = inTab().locator("#project-form"), next = form.locator('.dialog-foot [type="submit"]');
  await next.waitFor({ timeout: 8000 });
  const [above, below] = await inTab().locator(":root").evaluate((root) => ["top", "bottom"].map((side) => { const one = document.body.appendChild(document.createElement("div")); one.style.height = `var(--inset-${side})`; const { height } = one.getBoundingClientRect(); one.remove(); return height; }));
  expect(above).toBeGreaterThan(40);
  expect((await box(form.locator(".project-steps"))).y, "the steps are below the header of Obsidian").toBeGreaterThanOrEqual(above);
  expect((await box(next)).bottom, "Next is above the bar of Obsidian").toBeLessThanOrEqual(844 - below);
  await shot(page, "phone-new-project");
  noFaults();
});

// Owner's review, 31 December 2026: the form of a new card had the header of the List.
test("on a phone the header has the name of the form of a new card, and the List again after it", async () => {
  await phone();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  const header = page.locator(`${active} .view-header-title`), tools = page.locator(`${active} .view-action:is([aria-label="Search and filter"], [aria-label="New card"])`);
  await page.locator(`${active} .view-action[aria-label="New card"]`).click();
  await expect(inTab().locator("#task-form")).toBeVisible();
  await expect(header).toHaveText("New card");
  for (const one of await tools.all()) await expect(one).toBeHidden();
  await inTab().locator('#task-form [data-action="dialog-close"]').click();
  await expect(header).toHaveText("List");
  for (const one of await tools.all()) await expect(one).toBeVisible();
  noFaults();
});

test("on a phone the word Settings is one time above the list of the settings", async () => {
  await phone();
  await openPlace("List");
  await page.evaluate(() => { const { view } = window.app.workspace.activeLeaf; return view.pencils.openSettings(view.place.project); });
  await page.locator(`${active} .view-action[aria-label="All settings"]`).click();
  const find = inTab().locator("#settings-find");
  await expect(find).toBeVisible({ timeout: 8000 });
  await expect(page.locator(`${active} .view-header-title`)).toHaveText("Settings");
  expect(await inTab().locator(".settings-navigation h1").evaluate((one) => one.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
  expect((await box(find)).y, "the search is directly below the header").toBeLessThan(130);
  noFaults();
});

test("on a phone the search starts at the left edge, below the header", async () => {
  await phone();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  expect((await box(inTab().locator("#view-toolbar .search"))).x).toBeLessThanOrEqual(12);
  noFaults();
});

// Owner request, 1 January 2027: fewer bars on a phone. The search of the Calendar waits behind the same button as in the List.
test("on a phone the Calendar has one bar, and the header's button shows its search and its filters", async () => {
  await phone();
  await openPlace("Calendar");
  const find = page.locator(`${active} .view-action[aria-label="Search and filter"]`), bar = inTab().locator("#view-toolbar"), search = bar.locator("#search"), layout = bar.locator("#calendar-mode-button");
  await expect(layout).toBeVisible({ timeout: 8000 });
  await expect(search).toBeHidden();
  await expect(bar.locator("[data-view-tools]"), "one button, in the header").toBeHidden();
  await layout.click();
  await bar.getByRole("button", { name: "Planner", exact: true }).click();
  await expect(inTab().locator(".week-board")).toBeVisible();
  const one = await box(bar), period = await box(bar.locator(".planning-period > h2"));
  expect(one.height).toBeLessThanOrEqual(60);
  expect(period.x, "no space for a menu button that is not here").toBeLessThanOrEqual(16);
  expect((await box(layout)).x + 44).toBeGreaterThan(370);
  await shot(page, "phone-calendar");
  await find.click();
  await expect(search).toBeVisible();
  expect((await box(search)).y).toBeGreaterThanOrEqual(period.bottom);
  expect((await box(search)).x).toBeLessThanOrEqual(12);
  await shot(page, "phone-calendar-tools");
  await find.click();
  await expect(search).toBeHidden();
  await openPlace("Timeline");
  await expect(inTab().locator(".task-timeline")).toBeVisible({ timeout: 8000 });
  await expect(bar).toBeHidden();
  await find.click();
  await expect(search).toBeVisible();
  noFaults();
});

test("the header's button also works when the phone lies on its side", async () => {
  await phone();
  await page.setViewportSize({ width: 844, height: 390 });
  await openPlace("Calendar");
  const find = page.locator(`${active} .view-action[aria-label="Search and filter"]`), search = inTab().locator("#search");
  await expect(inTab().locator("#calendar-mode-button")).toBeVisible({ timeout: 8000 });
  await expect(search).toBeHidden();
  await find.click();
  await expect(search).toBeVisible();
  await shot(page, "phone-calendar-side");
  noFaults();
});

test("on a desktop the Calendar keeps its search in its bar, and the header has no button for it", async () => {
  await openPlace("Calendar");
  await expect(inTab().locator("#search")).toBeVisible({ timeout: 8000 });
  await expect(page.locator(`${active} .view-action[aria-label="Search and filter"]`)).toBeHidden();
  noFaults();
});

// Owner request, 1 January 2027: in Obsidian the bar started 12px inside the calendar, and Week had two scrollbars (F0.24-100).
test("the Calendar bar lines up with the calendar, and a part without a scrollbar in the app has none in a tab", async () => {
  await openPlace("Calendar");
  await inTab().locator("#calendar-mode").selectOption("week", { force: true });
  const hours = inTab().locator(".calendar-hours-scroll");
  await hours.waitFor({ timeout: 8000 });
  await expect(hours).toHaveCSS("scrollbar-width", "none");
  const [view, search, layout] = await Promise.all(["#view-content > *", "#search", "#calendar-mode-button > .icon"].map((part) => inTab().locator(part).filter({ visible: true }).first().boundingBox()));
  expect(Math.abs(search.x - view.x), "the search starts with the calendar").toBeLessThanOrEqual(1);
  expect(Math.abs(layout.x + layout.width - view.x - view.width), "the last icon ends with the calendar").toBeLessThanOrEqual(1);
  await shot(page, "calendar-bar");
  noFaults();
});
