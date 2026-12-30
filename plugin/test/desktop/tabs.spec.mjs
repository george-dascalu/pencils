import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { launch } from "./launch.mjs";

const here = new URL(".", import.meta.url).pathname;
let scratch, vault, app, page, lines;

test.beforeEach(async ({}, info) => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-"));
  vault = path.join(scratch, "vault");
  execFileSync("node", [here + "make-vault.mjs", vault]);
  lines = [];
  await start();
  const [agent, api] = await page.evaluate(() => [navigator.userAgent.match(/obsidian\/([\d.]+)/i)?.[1], window.app.plugins.plugins["pencils"].api]);
  console.log(`=== ${info.title} (Obsidian ${agent}, plugin API ${api})`);
});
async function start() {
  app = await launch(scratch, vault);
  page = app.page;
  page.on("console", (message) => lines.push(`${message.type()}: ${message.text()}${message.text().startsWith("Failed to load") ? ` ${message.location().url}` : ""}`));
  page.on("pageerror", (error) => lines.push(`uncaught: ${error.stack || JSON.stringify([error.name, error.message, String(error)])}`));
  const trust = page.getByRole("button", { name: /Trust author and enable plugins/i });
  const loaded = () => page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"], null, { timeout: 20000 });
  await Promise.race([trust.waitFor({ state: "visible", timeout: 20000 }).then(() => trust.click()), loaded()]); // the second start does not ask
  await page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"]);
  await page.keyboard.press("Escape");
  await page.locator(".modal-container").waitFor({ state: "detached" });
}
test.afterEach(async () => {
  await app?.close();
  await fs.rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); // Obsidian's helpers write for a moment after the exit
});
const command = (target, id) => target.evaluate((name) => window.app.commands.executeCommandById(`pencils:${name}`), id);
const shot = async (target, name) => { await fs.mkdir(here + "../../dist", { recursive: true }); await target.screenshot({ path: `${here}../../dist/${name}.png` }); };


async function again(kind) {
  await page.waitForFunction((name) => document.body?.classList.contains(name) && window.app?.workspace?.layoutReady && window.app.plugins?.plugins?.["pencils"], kind, { timeout: 20000 });
}
async function phone(kind = "is-phone", width = 390, height = 844) {
  await page.setViewportSize({ width, height }); // first: the app is a phone only on a narrow screen
  await page.evaluate(() => window.app.emulateMobile(true)).catch(() => {}); // the app loads again
  await again(kind);
}

// "Obsidian navigates" (the owner's choice, 30 December 2026): the projects are a panel in Obsidian's sidebar, each
// view and board is its own tab without the bars of Pencils, and a card opens as its note.
const active = ".workspace-leaf.mod-active", panel = () => page.locator('.workspace-leaf-content[data-type="pencils-projects"]');
const inTab = () => page.frameLocator(`${active} iframe[data-page]`), rows = () => inTab().locator(".task-row[data-task-order-row]");
const tabTitle = () => page.locator(`.workspace-tab-header.is-active.mod-active .workspace-tab-header-inner-title`);
async function openPlace(name) {
  page.setDefaultTimeout(6000);
  await command(page, "projects");
  await panel().getByText(name, { exact: true }).click();
}
const note = async (title) => { // the file of a card, found without Obsidian
  const folder = path.join(vault, "Pencils", "Projects");
  for (const name of await fs.readdir(folder, { recursive: true })) if (/tasks\/.*\.md$/.test(name) && (await fs.readFile(path.join(folder, name), "utf8")).includes(`title: ${title}\n`)) return path.join(folder, name);
  throw new Error(`No note has the title ${title}.`);
};
// A request from the frame to Obsidian's own address is a fault too: Obsidian shows an error window if the tab closes meanwhile.
const noFaults = () => expect.soft(lines.filter((line) => /^uncaught|no answer|FAILED|ERR_BLOCKED_BY_CLIENT/.test(line))).toEqual([]);

test("each view and board opens in its own tab, without the bars of Pencils", async () => {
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
  test(`a tab for each view: ${Object.keys(views).join(", ")}`, async () => {
    for (const [name, content] of Object.entries(views)) {
      await openPlace(name);
      await expect(tabTitle()).toHaveText(name);
      await expect(inTab().locator(content).first(), name).toBeVisible();
      await expect(inTab().locator(".topbar"), name).toBeHidden();
      await expect(panel().locator(".is-active"), "the panel shows the open place").toHaveText(name);
      await shot(page, `tab-${name.toLowerCase().replace(" ", "-")}`);
    }
    await expect(page.locator("iframe[data-page]")).toHaveCount(Object.keys(views).length);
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

test("a tab refuses an edit and a new card, says so, and changes no file", async () => {
  const title = "Sketch the project dashboard", file = await note(title), before = await fs.readFile(file, "utf8"), said = inTab().getByText("This copy is read-only.").filter({ visible: true }).first();
  await openPlace("List");
  await rows().first().waitFor({ timeout: 8000 });
  await rows().filter({ hasText: title }).locator('select[data-row-field="status"]').evaluate((one) => { one.value = "done"; one.dispatchEvent(new Event("change", { bubbles: true })); });
  await expect(said).toBeVisible();
  await page.locator(`${active} .view-action[aria-label="New card"]`).click();
  await inTab().locator('#task-form.task-create-form [name="title"]').fill("A card from the tab", { timeout: 5000 });
  await inTab().locator('#task-form [type="submit"]:visible').first().click();
  await expect(said).toBeVisible();
  await expect(note("A card from the tab")).rejects.toThrow("No note");
  expect(await fs.readFile(file, "utf8")).toBe(before);
  await expect(rows()).toHaveCount(8);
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
  await page.locator(`${active} .view-action[aria-label="New card"]`).click();
  const field = inTab().locator('#task-form.task-create-form [name="title"]');
  await field.fill("one two");
  await field.press("Control+a");
  await page.keyboard.type("three");
  await expect(field).toHaveValue("three");
  await field.press("Control+Enter");
  await expect(inTab().getByText("This copy is read-only.").filter({ visible: true }).first(), "a key that Pencils uses in a text stays with Pencils").toBeVisible();
  await field.press("Escape");
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  const search = inTab().locator("#search");
  await search.fill("three four");
  await search.press("Control+Backspace");
  await expect(search, "a key that edits a text").toHaveValue("three ");
  expect(await search.evaluate((one) => one.dispatchEvent(new KeyboardEvent("keydown", { key: "€", code: "KeyE", ctrlKey: true, altKey: true, modifierAltGraph: true, bubbles: true, cancelable: true }))), "AltGr writes a character").toBe(true);
  await openPlace("Project canvas");
  const nodes = inTab().locator(".canvas [data-node]");
  await expect(nodes).toHaveCount(4);
  const card = inTab().locator('[data-node="n-task"]');
  await card.click({ position: { x: 4, y: 4 } });
  await expect(card).toHaveClass(/selected/);
  await page.keyboard.press("Control+d");
  await expect(nodes, "and the same on a board: the page shows the copy, and no file has it (task C3 removes it)").toHaveCount(5);
  await page.keyboard.press("Control+p");
  await expect(page.locator(".prompt"), "the other keys on a board go to Obsidian").toBeVisible();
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
  await scroll(60);
  await expect(body).not.toHaveClass(/is-hidden-nav/);
  const filter = page.locator(`${active} .view-action[aria-label="Search and filter"]`);
  await filter.click();
  await expect.poll(async () => (await box(inTab().locator("#view-toolbar")))[0], { message: "the search is below the header" }).toBeGreaterThanOrEqual(header[1] - 8);
  await shot(page, "phone-tools");
  await filter.click();
  await page.locator(`${active} .view-action[aria-label="New card"]`).click();
  const title = inTab().locator('#task-form.task-create-form [name="title"]');
  await expect.poll(async () => (await box(title))[0], { message: "the form of a new card is below the header" }).toBeGreaterThanOrEqual(header[1] - 8);
  await shot(page, "phone-new-card");
  await title.press("Escape");
  await expect(title).toHaveCount(0);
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
