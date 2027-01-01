// Open the containing disclosure through its visible, keyboard-accessible control. The sidebar
// opens over the content on every device (0.20.24), from the top bar's menu button.
export async function reveal(locator) {
  await locator.waitFor({ state: "attached" });
  if (await locator.evaluate((el) => !!el.closest(".sidebar:not(.open)"))) await openSidebar(locator.page());
  if (await locator.evaluate((el) => !!el.closest("#list-panel[hidden]"))) await openList(locator.page());
  // Phones keep the board's tools in the dock's Navigate and Add rows (0.20.82).
  const row = await locator.evaluate((el) => el.closest(".phone-board-row[hidden]")?.id);
  if (row) await locator.page().locator(`.phone-board-category[aria-controls="${row}"]`).click();
  // Phones keep the search and the filters of Calendar and Capacity behind a button (F0.24-85).
  if (await locator.evaluate((el) => !!el.closest("#view-toolbar .toolbar-left"))) await openViewTools(locator.page());
  const options = locator.locator('xpath=ancestor::details[contains(@class,"mobile-view-options")]');
  if ((await options.count()) && !(await options.evaluate(el => el.open)))
    await options.locator(":scope > summary").click();
  const menu = locator.locator(
    'xpath=ancestor::details[contains(@class,"board-menu") or contains(@class,"selection-menu")]',
  );
  if ((await menu.count()) && !(await menu.evaluate((el) => el.open)))
    await menu.locator("summary").click();
  return locator;
}
export async function openViewTools(page) {
  const button = page.locator("[data-view-tools]");
  if (await button.isVisible() && (await button.getAttribute("aria-expanded")) === "false") await button.click();
}
// The document or board list (0.20.96) opens from the open Documents or Boards tab, or on touch
// screens with a document open, from the Documents button in that tab's tray.
export async function openList(page) {
  if (await page.locator("#list-panel:not([hidden])").isVisible()) return;
  // The shell mounts before the view's explorer; don't choose the Documents tab for a board
  // whose explorer has not filled the panel yet.
  await page.locator("#list-panel[data-kind]").waitFor({ state: "attached" });
  const kind = await page.locator("#list-panel").getAttribute("data-kind");
  const tab = page.locator(`.tabs [data-view="${kind === "boards" ? "board" : "documents"}"][aria-current="page"]`);
  if ((await tab.getAttribute("aria-expanded")) !== "true") await tab.click();
  // The document renderer can mount its tray while the tab click is waiting for actionability.
  // Wait for either result of that click, rather than sampling the tray before it mounts.
  await page.locator('#list-panel:not([hidden]), .layout-tray[data-open] [data-list-toggle]').first().waitFor();
  const choice = page.locator(".layout-tray[data-open] [data-list-toggle]");
  if (await choice.isVisible()) await choice.click();
  await page.locator("#list-panel:not([hidden])").waitFor();
}
export async function clickControl(locator) {
  await (await reveal(locator)).click();
}
// The sidebar's Projects dropdown opens a project (0.20.85): the one with this id, or the first.
export async function chooseProject(page, id) {
  const select = page.locator("#project-select");
  await reveal(select);
  await select.selectOption(id ?? (await select.locator('option:not([value=""])').first().getAttribute("value")));
}

// Phones use the same view tabs as a bottom bar (0.19.33), where tapping the open Documents
// tab lists documents instead, so an open tab is left alone.
export async function selectProjectView(page, view) {
  const taskLayout = ["list", "tree", "table", "kanban"].includes(view);
  const planningLayout = ["calendar", "timeline", "capacity"].includes(view);
  const tab = taskLayout ? "tasks" : planningLayout ? "planning" : view;
  const mobile = page.locator("#project-view-switcher");
  if (await mobile.isVisible()) await mobile.selectOption(tab);
  else {
    const button = page.locator(`.tabs [data-view="${tab}"]`);
    if ((await button.getAttribute("aria-current")) !== "page") await button.click();
  }
  if (taskLayout || planningLayout) {
    const option = page.locator(`.view-layout-switcher [data-view="${view}"]`);
    // Phones show the layouts in a tray above the bottom bar, opened by tapping the open tab again.
    await option.waitFor({ state: "attached" });
    if (!(await option.isVisible())) await page.locator(`.tabs [data-view="${tab}"]`).click();
    await option.click();
  }
}

export async function openBoardSearch(page) {
  if (await page.locator("#canvas-find").isVisible()) return;
  await page.locator('[data-pro="search-toggle"]').click();
}

// Shows a section of the open Settings page. A phone goes back to the list of the sections first.
// Resolves once the section's page has loaded.
export async function showSettingsSection(page, section) {
  const link = page.locator(`.settings-navigation [data-settings-section="${section}"]`), list = page.getByRole("button", { name: "All settings", exact: true });
  await link.or(list).filter({ visible: true }).first().waitFor();
  if (!(await link.isVisible())) await list.click();
  await link.click();
  await page.waitForFunction((section) => location.hash.split("/")[3] === section && !location.hash.split("/")[4], section);
  await page.locator(".settings-loading").waitFor({ state: "detached" });
}
export const selectSettingsPage = showSettingsSection;
// Leaves Settings for the page it was opened from: on a phone, a section goes back to the list first.
export async function closeSettings(page) {
  const list = page.getByRole("button", { name: "All settings", exact: true });
  if (await list.isVisible()) await list.click();
  await page.locator("[data-action=settings-close]").click();
  await page.locator(".settings-navigation").waitFor({ state: "detached" });
}

// Calendar uses an icon toggle; Timeline keeps its labelled checkbox.
// Timeline's Show weekends checkbox, or Calendar's Days: 7 days with weekends, 5 without (F0.23-54).
export async function setWeekends(page, on) {
  const toggle = page.locator("[data-timeline-weekends], #calendar-days").first();
  await toggle.waitFor({ state: "attached" });
  if ((await weekendsShown(page)) === on) return;
  if (await toggle.evaluate(el => el.matches("select"))) await (await reveal(toggle)).selectOption(on ? "7" : "5");
  else await clickControl(toggle);
}
export async function weekendsShown(page) {
  return page.locator("[data-timeline-weekends], #calendar-days").first().evaluate(el => el.matches("select") ? el.value !== "5" : el.checked);
}

// Destructive actions confirm through the shared anchored popover.
export async function acceptConfirm(page) {
  await page.locator(".confirm-popover [data-confirm-accept]").click();
  await page.locator(".confirm-popover").waitFor({ state: "detached" });
}
export async function cancelConfirm(page) {
  await page.locator(".confirm-popover [data-confirm-cancel]").click();
  await page.locator(".confirm-popover").waitFor({ state: "detached" });
}

export async function openSidebar(page) {
  if (!(await page.locator(".sidebar.open").count())) await page.locator(".topbar .mobile-menu").click();
  await page.locator(".sidebar.open").waitFor();
}
export async function closeSidebar(page) {
  if (await page.locator(".sidebar.open").count()) await page.locator(".sidebar .phone-drawer-close").click();
  await page.locator(".sidebar.open").waitFor({ state: "detached" });
}
// One Settings button, at the bottom of the sidebar, opens the Settings page: General, or the list
// of the sections on a phone. Pass a section's ID (public/settings-sections.js) to show it. Leave
// with closeSettings.
export async function openSettingsPage(page, section) {
  await clickControl(page.locator(".sidebar .phone-drawer-utilities [data-action=settings]"));
  await page.locator(".settings-navigation h1").waitFor();
  if (section) await showSettingsSection(page, section);
}
export async function openHelp(page) {
  await clickControl(page.locator(".sidebar .phone-drawer-utilities [data-action=help]"));
}

// Settings save as they change (T72): commit the field being edited, then wait for its save.
export async function settingsSaved(page) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator('[data-settings-save-state]:text-is("Saved")').waitFor();
}
