// What a closed frame does not have: the clipboard, storage that lasts, and the pictures of the server.
import { test, expect } from "@playwright/test";
import { active, app, inTab, lines, noFaults, openCardsIn, openPlace, page, rows, start, useObsidian } from "./obsidian.mjs";

useObsidian();

const openList = async () => { await openPlace("List"); await expect(rows()).toHaveCount(8, { timeout: 8000 }); };
const closeTab = () => page.evaluate(() => window.app.workspace.activeLeaf.detach());
const saved = () => page.evaluate(() => window.app.loadLocalStorage("pencils-page") || {});
const storage = (work, value) => inTab().locator("body").evaluate(work, value);
const sort = () => inTab().locator("#sort");
const pick = async (name) => { await inTab().locator("#sort-button").click(); await inTab().getByRole("option", { name, exact: true }).click(); }; // the control of the page

test("Copy ID in the menu of a card puts the ID on the clipboard of Obsidian", async () => {
  await openList();
  // The clipboard of the headless Obsidian is its own: it is not the clipboard of the computer.
  await page.evaluate(() => navigator.clipboard.writeText("before"));
  await rows().first().click({ button: "right", position: { x: 5, y: 5 } });
  const copy = inTab().locator('[data-card-action="copy-id"]'), id = await copy.locator(".card-menu-value").innerText();
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(id);
  noFaults();
});

test("the settings of a view stay: a new tab, a moved tab and a restart", async () => {
  await openList();
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  const titles = () => rows().allInnerTexts(), before = await titles();
  await pick("Title A–Z");
  await expect.poll(titles).not.toEqual(before);
  const sorted = await titles();
  await closeTab();
  await openList();
  await expect(sort()).toHaveValue("title");
  expect(await titles()).toEqual(sorted);
  // Obsidian moves a tab: the frame loads again with its first text, and must still have the later choice.
  await page.locator(`${active} .view-action[aria-label="Search and filter"]`).click();
  await pick("Priority");
  await page.locator(`${active} iframe[data-page]`).evaluate((frame) => frame.parentElement.append(frame));
  await expect(rows()).toHaveCount(8, { timeout: 8000 });
  await expect(sort()).toHaveValue("priority");
  await closeTab();
  await app.close();
  await start();
  await openList();
  await expect(sort()).toHaveValue("priority");
  noFaults();
});

test("the size of a card and the place of the Unscheduled list stay: another open tab, a new tab and a restart", async () => {
  await openCardsIn("A panel in the view");
  await openPlace("Calendar");
  const dialog = () => inTab().locator("dialog.task-dialog"), list = () => inTab().locator(".calendar-unscheduled");
  const width = () => dialog().evaluate((el) => Math.round(el.getBoundingClientRect().width));
  const place = () => list().evaluate((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); });
  const openList = async () => { await inTab().locator("[data-calendar-unscheduled]:visible").click(); await expect(list()).toBeVisible(); await expect(list()).not.toHaveAttribute("data-opening"); };
  const openCard = async () => { await list().locator('[data-action="task-open"]').first().click(); await expect(dialog()).toBeVisible(); };
  const drag = async (part, dx, dy) => {
    const at = await part.boundingBox();
    await page.mouse.move(at.x + 20, at.y + 20);
    await page.mouse.down();
    await page.mouse.move(at.x + 20 + dx, at.y + 20 + dy, { steps: 4 });
    await page.mouse.up();
  };
  await page.evaluate(async () => { // the same calendar in a second tab, which is open all the time
    const { workspace } = window.app, first = workspace.activeLeaf, other = workspace.getLeaf("tab");
    await other.setViewState(first.getViewState());
    window.tabs = [first, other];
    workspace.setActiveLeaf(other, { focus: true });
  });
  const go = (n) => page.evaluate((n) => window.app.workspace.setActiveLeaf(window.tabs[n], { focus: true }), n);
  await openList();
  await go(0);
  await openList();
  await drag(list().locator("> header"), 60, 30);
  await drag(list().locator(".calendar-unscheduled-size"), 40, -50);
  const there = await place();
  await openCard();
  const before = await width();
  await inTab().locator(".task-panel-resizer").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  const chosen = await width();
  expect(chosen).toBe(before - 80);
  await go(1);
  await openCard();
  expect(await width(), "the other tab was open before").toBe(chosen);
  await page.keyboard.press("Escape");
  await expect(dialog()).toHaveCount(0);
  await inTab().getByRole("button", { name: "Close Unscheduled" }).click();
  await openList();
  expect(await place(), "and the list there").toEqual(there);
  await closeTab();
  await app.close();
  await start();
  await openPlace("Calendar");
  await openList();
  expect(await place(), "after a restart").toEqual(there);
  await openCard();
  expect(await width()).toBe(chosen);
  noFaults();
});

test("the page keeps its settings and its unsaved work, and not the appearance or a very long text", async () => {
  await openList();
  await storage(() => {
    localStorage.setItem("pencils:draft:x", "a draft");
    localStorage.setItem("pencils:pending:shared:one", "a save");
    localStorage.setItem("pencils:pending:shared:one:lease", "1");
    localStorage.setItem("pencils:pending:shared:two:lease", "1"); // a lease without work
    localStorage.setItem("pencils:draft:empty", "null");
    localStorage.setItem("pencils:list", "[]");
    localStorage.setItem("pencils:long", "x".repeat(1_000_000));
    localStorage.setItem("pencils:gone", "1");
    localStorage.removeItem("pencils:gone");
    localStorage.setItem("pencils:last", "1");
  });
  await expect.poll(async () => (await saved())["pencils:last"]).toBe("1");
  const unsaved = () => page.evaluate(() => window.app.loadLocalStorage("pencils-unsaved") || {});
  expect(await unsaved()).toEqual({ "pencils:draft:x": "a draft", "pencils:pending:shared:one": "a save", "pencils:pending:shared:one:lease": "1" });
  expect(Object.keys(await saved()).filter((key) => /appearance|pending|draft|list$|long|gone/.test(key))).toEqual(["pencils:list"]);
  await closeTab(); // the work is free for the next tab
  expect(Object.keys(await unsaved())).toEqual(["pencils:draft:x", "pencils:pending:shared:one"]);
});

test("a saved text cannot leave the script that gives it to the frame", async () => {
  const text = '</script><script>window.broke = 1</script><!--<script> \\</SCRIPT> \u2028';
  await page.evaluate((value) => window.app.saveLocalStorage("pencils-page", { "pencils:participant": value }), text);
  await openList();
  expect(await storage(() => [localStorage.getItem("pencils:participant"), window.broke ?? null])).toEqual([text, null]);
  noFaults();
});

test("a tab asks for no picture that its frame refuses", async () => {
  await openList();
  await expect.poll(() => storage(() => document.querySelector('img[alt=""]')?.complete)).toBe(true);
  expect(lines.filter((line) => line.includes("violates") && line.includes("icon.svg"))).toEqual([]);
});

test("a tab has no sign-in, no presence, no offline copy and no message about a new version", async () => {
  await openPlace("Project canvas");
  await expect(inTab().locator(".canvas [data-node]")).toHaveCount(4, { timeout: 8000 });
  await page.evaluate(() => {
    const view = window.app.workspace.activeLeaf.view, receive = view.receive.bind(view);
    window.asked = [];
    view.receive = (message, port) => { if (message.url) window.asked.push(message.url); return receive(message, port); };
  });
  await storage(() => dispatchEvent(new Event("focus"))); // the page asks for the version again
  await expect.poll(() => page.evaluate(() => window.asked)).toContain("/api/health");
  await page.waitForTimeout(2500); // a request that repeats needs time to show: the presence of a board is every 0.8 s
  expect(await page.evaluate(() => window.asked.filter((url) => url.endsWith("/presence")))).toEqual([]);
  await expect(inTab().locator("#login-form")).toHaveCount(0);
  await expect(inTab().locator("#app-update")).toHaveCount(0);
  expect(await storage(async () => { try { return !!(await navigator.serviceWorker.getRegistration()); } catch { return false; } }), "no service worker").toBe(false);
  noFaults();
});
