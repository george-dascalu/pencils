import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { active, app, inTab, note, noFaults, openPlace, page, panel, phone, rows, scratch, shot, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

useObsidian();

test("a view opens in a tab without the bars of Pencils", async () => {
  await openPlace("List");
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await expect(tabTitle()).toHaveText("List");
  await expect(page.locator(`${active} .view-header-title-container`)).toContainText("A little more possibility");
  for (const bar of [".topbar", ".sidebar", ".hero", ".stats-strip"]) await expect(inTab().locator(bar), bar).toBeHidden();
  await expect(page.locator(`${active} .view-header-title`)).toHaveText("List");
  await expect(inTab().locator("#view-toolbar"), "the search and the filters wait behind the button in the header").toBeHidden();
  const tabs = page.locator("iframe[data-page]");
  await shot(page, "tab-list");
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  await inTab().getByRole("searchbox", { name: "Search cards" }).fill("dashboard");
  await expect(rows()).toHaveCount(1);
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  await expect(inTab().locator("#search"), "a search that is on stays in view").toBeVisible();
  await inTab().locator("#search").fill("");
  await expect(inTab().locator("#search")).toBeHidden();
  await openPlace("List");
  await expect(tabs, "the same view does not open two times").toHaveCount(1);
  await expect(page.locator(`${active} iframe[data-page]`), "it becomes the active tab").toBeVisible();
  noFaults();
});

for (const views of [{ Tree: ".tree-wrapper", Table: ".table-scroll", Kanban: ".kanban-card", "Project canvas": ".canvas [data-node]" }, { Calendar: ".calendar-agenda", Timeline: "[data-timeline]", Capacity: "#view-content > *" }])
  test(`the tab in use shows each view: ${Object.keys(views).join(", ")}`, async () => {
    for (const [name, content] of Object.entries(views)) {
      await openPlace(name);
      await expect(tabTitle()).toHaveText(name);
      await expect(inTab().locator(content).first(), name).toBeVisible();
      await expect(inTab().locator(".topbar"), name).toBeHidden();
      await expect(panel().locator(".is-active"), "the panel shows the open place").toHaveText(name);
      await shot(page, `tab-${name.toLowerCase().replace(" ", "-")}`);
    }
    await expect(page.locator("iframe[data-page]"), "as a note, a view opens in the tab in use").toHaveCount(1);
    await expect(panel().locator(".nav-file-title.is-active"), "the panel marks the view that the tab shows").toHaveText(Object.keys(views).at(-1));
    await page.locator(`${active} .view-header-nav-buttons [aria-label^="Navigate back"]`).click();
    await expect(tabTitle(), "Back goes to the view before").toHaveText(Object.keys(views).at(-2));
    await expect(inTab().locator("#toasts")).toBeEmpty();
    if (views["Project canvas"]) { // a card on a board opens as its note too
      await openPlace("Project canvas");
      await inTab().locator('[data-pro="task-details"]').first().click();
      await expect(page.locator(`${active} .pencils-card`)).toBeVisible();
    }
    noFaults();
  });

test("the tab has the colours and the font of Obsidian, also after a change", async () => {
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  const obsidian = () => page.evaluate(() => { const one = document.body.createDiv(); one.style.cssText = "background:var(--background-primary);color:var(--text-normal);font-family:var(--font-interface)"; const { backgroundColor, color, fontFamily } = getComputedStyle(one); one.remove(); return [backgroundColor, color, fontFamily]; });
  const pencils = () => inTab().locator("body").evaluate((body) => { const { color, fontFamily } = getComputedStyle(body); return [getComputedStyle(document.documentElement).backgroundColor, color, fontFamily]; });
  const seen = [];
  for (const theme of ["moonstone", "obsidian"]) { // the names of light and dark in Obsidian
    await page.evaluate((name) => window.app.changeTheme(name), theme);
    const wanted = await obsidian();
    await expect.poll(pencils, { message: theme }).toEqual(wanted);
    await expect(inTab().locator(":root")).toHaveAttribute("data-theme", theme === "obsidian" ? "dark" : "light");
    seen.push(wanted[0]);
    await shot(page, `look-${theme}`);
  }
  expect(seen[0]).not.toBe(seen[1]);
  await page.evaluate(() => { const style = document.head.createEl("style", { text: "body { --background-primary: rgb(10, 60, 90) !important; }" }); style.id = "a-theme"; window.app.workspace.trigger("css-change"); });
  await expect.poll(async () => (await pencils())[0], { message: "a theme of the community" }).toBe("rgb(10, 60, 90)");
  // Obsidian puts the tab in another place of the window, for example after a drag. A frame then loads again.
  await page.locator(`${active} iframe[data-page]`).evaluate((frame) => frame.parentElement.append(frame));
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  expect((await pencils())[0], "the theme after a move of the tab").toBe("rgb(10, 60, 90)");
  expect(await inTab().locator(":root").evaluate((root) => root.style.getPropertyValue("--inset-bottom")), "the insets after a move of the tab").not.toBe("");
});

test("a card opens as its note, beside the list, and the list follows the note", async () => {
  const title = "Build a calmer workspace", file = await note(title);
  await openPlace("List");
  await rows().filter({ hasText: title }).locator('[data-action="task-open"]:visible').first().click({ timeout: 8000 });
  const card = page.locator(`${active} .workspace-leaf-content.pencils-card`);
  await expect(card).toBeVisible();
  await expect(tabTitle()).toHaveText(title);
  await expect(page.locator("iframe[data-page]"), "the list stays open").toBeVisible();
  await expect(card.locator(".cm-sizer > .pencils-head")).toBeVisible();
  await expect(card.locator(".metadata-container").first()).toBeHidden();
  await expect(card.locator(".inline-title")).toBeHidden();
  const list = page.frameLocator("iframe[data-page]"), group = (name) => list.locator(".task-row[data-task-order-row]").filter({ hasText: name });
  await page.evaluate((name) => window.app.fileManager.processFrontMatter(window.app.vault.getAbstractFileByPath(name), (fields) => { fields.title = "A title from the note"; }), path.relative(vault, file));
  await expect(group("A title from the note")).toHaveCount(1, { timeout: 8000 });
  await expect(tabTitle()).toHaveText("A title from the note");
  // The next card takes the same place, and does not split the window again.
  await list.locator('.task-row [data-action="task-open"]:visible').last().click();
  await expect(tabTitle()).not.toHaveText("A title from the note");
  await expect(page.locator(".pencils-card")).toHaveCount(1);
  noFaults();
});

test("the hotkeys of Obsidian work while a tab has the focus, and text keeps its own keys", async () => {
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  // The trust question can open the settings in a second window, which is then the active one for the hotkeys.
  for (const other of page.context().pages()) if (other !== page) await other.close();
  await page.waitForFunction(() => activeWindow === window);
  await inTab().locator("#view-content").click({ position: { x: 5, y: 5 } });
  await expect.poll(() => page.evaluate(() => document.activeElement.tagName)).toBe("IFRAME");
  await page.keyboard.press("Control+p");
  await expect(page.locator(".prompt")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  const search = inTab().locator("#search");
  await search.fill("one two");
  await search.press("Control+a");
  await page.keyboard.type("three four");
  await search.press("Control+Backspace");
  await expect(search, "the keys that edit a text").toHaveValue("three ");
  expect(await search.evaluate((one) => one.dispatchEvent(new KeyboardEvent("keydown", { key: "€", code: "KeyE", ctrlKey: true, altKey: true, modifierAltGraph: true, bubbles: true, cancelable: true }))), "AltGr writes a character").toBe(true);
  await openPlace("Project canvas");
  const nodes = inTab().locator(".canvas [data-node]");
  await expect(nodes).toHaveCount(4);
  const card = inTab().locator('[data-node="n-task"]');
  await inTab().locator('[data-tool="cursor"]').click();
  await card.click({ position: { x: 4, y: 4 } });
  await expect(card).toHaveClass(/selected/);
  await page.keyboard.press("Control+p");
  await expect(page.locator(".prompt"), "a board, too").toBeVisible();
  const chosen = page.locator(".prompt .suggestion-item.is-selected"), first = await chosen.innerText();
  await page.evaluate(() => window.app.workspace.activeLeaf.view.receive({ key: { key: "ArrowDown", code: "ArrowDown" } }));
  await expect(chosen, "a frame has no keys while Obsidian has the focus").toHaveText(first.replaceAll("\n", ""));
  await page.keyboard.press("ArrowDown");
  await expect(chosen, "the same key from a person").not.toHaveText(first.replaceAll("\n", ""));
});

test("on a phone the bars of Obsidian go when the list scrolls, and a card opens in the same tab", async () => {
  await phone();
  await page.evaluate(() => window.app.vault.setConfig("autoFullScreen", true));
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await expect(page.locator(".workspace-drawer.mod-left")).toBeHidden();
  const frame = page.locator(`${active} iframe[data-page]`), body = page.locator("body"), box = async (one) => { const { y, height } = await one.boundingBox(); return [Math.round(y), Math.round(y + height)]; };
  await expect(body).not.toHaveClass(/is-hidden-nav/);
  const place = await box(frame);
  expect(place, "the tab has the full screen under the bars").toEqual([0, 844]);
  const header = await box(page.locator(`${active} .view-header`)), first = async () => (await box(inTab().locator("#view-content > *").first()))[0];
  expect(await first(), "the list starts below the header").toBeGreaterThanOrEqual(header[1] - 8);
  expect(await first()).toBeLessThan(header[1] + 24);
  await shot(page, "phone-tab");
  const scroll = (y) => inTab().locator("#view-content").evaluate((one, top) => { one.scrollTop = top; }, y);
  await scroll(120);
  await expect(body).toHaveClass(/is-hidden-nav/);
  expect(await box(frame), "nothing moves when the bars go").toEqual(place);
  await shot(page, "phone-tab-scrolled");
  await scroll(10); // a card has one line, so the list is short
  await expect(body).not.toHaveClass(/is-hidden-nav/);
  const filter = page.locator(`${active} .view-action[aria-label="Search and filter"]`);
  await filter.click();
  await expect.poll(async () => (await box(inTab().locator("#view-toolbar")))[0], { message: "the search is below the header" }).toBeGreaterThanOrEqual(header[1] - 8);
  await shot(page, "phone-tools");
  await filter.click();
  await scroll(9999);
  const last = async () => (await box(rows().last()))[1];
  await expect.poll(last, { message: "the last row is above the bar" }).toBeLessThanOrEqual((await box(page.locator(".mobile-navbar")))[0]);
  const top = await inTab().locator("#view-content").evaluate((one) => one.scrollTop);
  await inTab().locator('.task-row [data-action="task-open"]:visible').last().click();
  await expect(page.locator(`${active} .pencils-card`)).toBeVisible();
  await expect(page.locator("iframe[data-page]")).toHaveCount(0);
  await shot(page, "phone-card");
  await page.evaluate(() => window.app.workspace.activeLeaf.history.back());
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await expect.poll(() => inTab().locator("#view-content").evaluate((one) => one.scrollTop), { message: "the list comes back at its place" }).toBe(top);
  noFaults();
});

test("Ctrl-click opens a second tab, and the tabs come back after a restart", async () => {
  await openPlace("Kanban");
  await inTab().locator(".kanban-card").first().waitFor({ timeout: 8000 });
  await panel().getByText("Kanban", { exact: true }).click({ modifiers: ["Control"] });
  await expect(page.locator("iframe[data-page]")).toHaveCount(2);
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  await expect(page.locator("iframe[data-page]")).toHaveCount(1);
  await page.evaluate(() => window.app.workspace.saveLayout());
  await app.close();
  await start();
  await expect(inTab().locator(".kanban-card").first()).toBeVisible({ timeout: 8000 });
  await expect(tabTitle()).toHaveText("Kanban");
  noFaults();
});

test("a tab follows its board: a new name, no board, and a project without boards", async () => {
  const folder = path.join(vault, "Pencils", "Projects"), files = await fs.readdir(folder, { recursive: true });
  const board = path.join(folder, files.find((name) => /boards\/.*\.canvas$/.test(name))), project = path.join(folder, files.find((name) => /^p-[^/]+\/project\.md$/.test(name)));
  const whole = await fs.readFile(board, "utf8");
  await openPlace("Project canvas");
  await inTab().locator(".canvas [data-node]").first().waitFor({ timeout: 8000 });
  await fs.writeFile(board, whole.replace(/("title":\s*)"Project canvas"/, '$1"A new name"'));
  await expect(tabTitle()).toHaveText("A new name");
  await expect(page.locator(`${active} .view-header-title`)).toHaveText("A new name");
  await expect(panel().getByText("A new name", { exact: true })).toBeVisible();
  await fs.rename(board, path.join(scratch, "away.canvas"));
  await expect(page.locator(`${active} .view-content`), "no other board takes its place").toContainText("is not here");
  await expect(page.locator("iframe[data-page]")).toHaveCount(0);
  await fs.writeFile(board, whole);
  await expect(inTab().locator(".canvas [data-node]"), "it comes back").toHaveCount(4, { timeout: 8000 });
  const own = await fs.readFile(project, "utf8");
  expect(own).toContain("\nschema:\n");
  await fs.writeFile(project, own.replace("\nschema:\n", "\nschema:\n  views_off:\n    - board\n"));
  await expect(panel().getByText("Project canvas", { exact: true })).toHaveCount(0);
  await expect(panel().getByText("Kanban", { exact: true })).toBeVisible();
});

test("a link in a card does not put another page in the tab", async () => {
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  const target = (href) => inTab().locator("body").evaluate((body, one) => { // the last listener stops the click, so no browser opens
    const link = document.createElement("a"); link.setAttribute("href", one); body.append(link);
    addEventListener("click", (event) => event.preventDefault(), { once: true });
    link.click(); link.remove(); return link.target;
  }, href);
  expect(await target("HTTPS://example.invalid")).toBe("_blank");
  expect(await target("#project/x"), "a place in Pencils").toBe("");
  // The page stops its live events in the background. A new stream starts with the last version.
  await page.evaluate(() => window.app.workspace.activeLeaf.view.send({ changed: 7 }));
  expect(await inTab().locator("body").evaluate(() => new Promise((ok) => { new EventSource("/api/events").onmessage = ({ data }) => ok(JSON.parse(data).version); setTimeout(() => ok("none"), 2000); }))).toBe(7);
});

test("an answer goes to the page that asked, also when the tab has a new page", async () => {
  await openPlace("List");
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  const answers = await page.evaluate(async () => {
    const { view } = window.app.workspace.activeLeaf, old = new MessageChannel(), seen = { old: [], now: [] };
    old.port2.onmessage = ({ data }) => seen.old.push(data.id);
    const { send } = view; view.send = (message) => { seen.now.push(message.id); send.call(view, message); };
    await view.receive({ id: 1, url: "/api/projects" }, old.port1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    delete view.send;
    return seen;
  });
  expect(answers).toEqual({ old: [1], now: [] });
});

// On an iPhone each drawer is a window of its own, so the panel "Card details" is always in this state there.
test("a view and the card details also work in a window of their own", async () => {
  await openPlace("List");
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await page.setViewportSize({ width: 1000, height: 300 }); // lower than the second window
  const inWindow = async (open) => { const opened = page.context().waitForEvent("page"); await page.evaluate(open); return (await opened).frameLocator("iframe[data-page]"); };
  const list = await inWindow(() => { window.app.workspace.moveLeafToPopout(window.app.workspace.getMostRecentLeaf()); });
  await expect(list.locator(".task-row[data-task-order-row]")).toHaveCount(8, { timeout: 8000 });
  const inset = () => list.locator("body").evaluate((body) => { const one = body.appendChild(document.createElement("i")); one.style.cssText = "position:fixed;height:var(--inset-bottom)"; const { height } = getComputedStyle(one); one.remove(); return height; });
  expect(await inset(), "the space at the bottom comes from the window of the view").toBe("0px");
  await page.evaluate((file) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(file)), path.relative(vault, await note("Map the first user journey")));
  const details = await inWindow(() => { window.app.workspace.openPopoutLeaf().setViewState({ type: "pencils-card", active: true }); });
  await expect(details.getByRole("tab", { name: "Relationships" })).toBeVisible({ timeout: 8000 });
  noFaults();
});

const menuOf = async (name) => { await panel().getByText(name, { exact: true }).click({ button: "right" }); };
test("the menu of a view in the panel opens it in a new tab, and a card keeps its place beside the List", async () => {
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await menuOf("Kanban");
  await page.locator(".menu-item", { hasText: "Open in new tab" }).click();
  await expect(tabTitle()).toHaveText("Kanban");
  await expect(page.locator("iframe[data-page]")).toHaveCount(2);
  await openPlace("List"); // it is open, so its tab comes to the front
  await inTab().locator('.task-row [data-action="task-open"]:visible').first().click();
  await expect(page.locator(`${active} .pencils-card`)).toBeVisible();
  await openPlace("Table");
  await expect(tabTitle()).toHaveText("Table");
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1"), "the card stays").toBeVisible();
  await expect(page.locator("iframe[data-page]")).toHaveCount(2);
  noFaults();
});

test("New card with a card beside Kanban opens in Kanban, and a card without a view beside it gives its tab", async () => {
  const card = () => inTab().locator('.kanban-card [data-action="task-open"]:visible').first();
  await openPlace("Kanban");
  await card().click();
  await expect(page.locator(`${active} .pencils-card`)).toBeVisible();
  await panel().getByRole("button", { name: "Menu of A little more possibility" }).click();
  await page.locator(".menu-item", { hasText: "New card" }).click();
  await expect(tabTitle()).toHaveText("Kanban");
  await expect(inTab().locator('#task-form [name="title"]')).toBeVisible();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1"), "the card stays").toBeVisible();
});

test("a card that took the place of a view gives its tab to the next view", async () => {
  await openPlace("List");
  await menuOf("Kanban");
  await page.locator(".menu-item", { hasText: "Open in new tab" }).click();
  await expect(tabTitle()).toHaveText("Kanban");
  await page.evaluate(() => { // the card of a note list, in the tab in use
    const file = window.app.vault.getMarkdownFiles().find((one) => one.path.includes("/tasks/"));
    return window.app.workspace.getLeaf(false).openFile(file, { active: true });
  });
  await expect(page.locator(`${active} .pencils-card`)).toBeVisible();
  await openPlace("Table");
  await expect(tabTitle()).toHaveText("Table");
  const kinds = await page.evaluate(() => window.app.workspace.getLeavesOfType("markdown").length);
  expect(kinds, "the card gave its tab").toBe(0);
  expect(await page.evaluate(() => window.app.workspace.getLeavesOfType("pencils-tab").map((leaf) => leaf.getViewState().state.view).sort())).toEqual(["list", "table"]);
  noFaults();
});

test("New card from the panel stays in the view that is open", async () => {
  await openPlace("Kanban");
  await inTab().locator(".kanban-card").first().waitFor({ timeout: 8000 });
  await panel().getByRole("button", { name: "Menu of A little more possibility" }).click();
  await page.locator(".menu-item", { hasText: "New card" }).click();
  await expect(inTab().locator('#task-form [name="title"]')).toBeVisible();
  await expect(tabTitle()).toHaveText("Kanban");
  noFaults();
});

test("the menu of a tab has the actions of its view, and a page without actions has no menu", async () => {
  const more = page.locator(`${active} .view-actions [aria-label="More options"]`), item = (text) => page.locator(".menu-item", { hasText: text });
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await more.click();
  await item("Search and filter").click();
  await expect(inTab().locator("#search")).toBeVisible();
  await more.click();
  await item("Sort").click();
  await expect(inTab().getByRole("option", { name: "Priority" })).toBeVisible();
  await page.keyboard.press("Escape");
  await openPlace("Table");
  await inTab().locator(".table-scroll").waitFor({ timeout: 8000 });
  await more.click();
  await item("Sort").click();
  await expect(inTab().locator('[data-board-menu="table-sorts"]')).toHaveAttribute("open", "");
  await openPlace("Tree");
  const cards = inTab().locator(".tree-row");
  await cards.first().waitFor({ timeout: 8000 });
  const all = await cards.count();
  await more.click();
  await item("Open or close all subtasks").click();
  await expect.poll(() => cards.count(), "the tools of the Tree wait behind Search and filter, but this is one tap away").toBeLessThan(all);
  await openPlace("Calendar");
  await inTab().locator("#view-content > *").first().waitFor({ timeout: 8000 });
  await more.click();
  await expect(item("Sort"), "the Calendar has no sort").toHaveCount(0);
  await item("Settings of the project").click();
  await expect(tabTitle()).toHaveText("Settings");
  await expect(more).toBeHidden();
  noFaults();
});
