// Boards in a tab: a stroke stays, two devices keep both changes, the keys of a board, and Obsidian's own Canvas.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { active, app, inTab, noFaults, openPlace, page, panel, phone, shot, start, tabTitle, useObsidian, vault } from "./obsidian.mjs";

useObsidian();

const boardFile = async () => { const folder = path.join(vault, "Pencils", "Projects"), boards = path.join(folder, (await fs.readdir(folder))[0], "boards"); return path.join(boards, (await fs.readdir(boards)).find((name) => name.endsWith(".canvas"))); };
const text = async () => fs.readFile(await boardFile(), "utf8"), board = async () => JSON.parse(await text());
const strokes = async () => (await board()).nodes.filter(({ pencils }) => pencils?.type === "drawing" || pencils?.points).length;
const open = async () => { await openPlace("Project canvas"); await expect(inTab().locator(".canvas [data-node]").first()).toBeVisible({ timeout: 8000 }); };
const draw = async (y = 40) => {
  await inTab().locator('[data-tool="draw"]').first().click();
  const box = await inTab().locator("#canvas").boundingBox();
  await page.mouse.move(box.x + 60, box.y + box.height - y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) await page.mouse.move(box.x + 60 + step * 12, box.y + box.height - y - (step % 2) * 14);
  await page.mouse.up();
};
const putAway = () => inTab().locator('[data-tool="cursor"]').click(); // a page shows a change from outside when the pen is away
const nodes = () => inTab().locator(".canvas [data-node]");

test("a stroke stays when its tab closes at once, and after a restart", async () => {
  await open();
  const before = await nodes().count();
  await draw();
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  await open();
  await expect(nodes()).toHaveCount(before + 1);
  await expect.poll(async () => (await board()).nodes.length, { timeout: 8000 }).toBe(before + 1);
  await draw(90);
  await expect(nodes()).toHaveCount(before + 2);
  await app.close(); await start();
  await open();
  await expect(nodes()).toHaveCount(before + 2);
  await expect.poll(async () => (await board()).nodes.length, { timeout: 8000 }).toBe(before + 2);
  expect(await text()).not.toContain('"operations"');
  noFaults();
});

test("a version from another device: two changes join, and the same change on both makes a second board", async () => {
  await open();
  const file = await boardFile(), old = await board(), from = (change) => { const next = structuredClone(old); next.pencils.saves = { ...next.pencils.saves, phone000: 1 }; change(next); return JSON.stringify(next); };
  const count = old.nodes.length;
  await draw();
  await expect.poll(async () => (await board()).nodes.length, { timeout: 8000 }).toBe(count + 1);
  await putAway();
  await fs.writeFile(file, from((next) => next.nodes.push({ id: "n-phone", type: "text", text: "From the phone", x: 0, y: 400, width: 200, height: 100, pencils: { type: "sticky" } })));
  await expect.poll(async () => (await board()).nodes.length, { timeout: 8000 }).toBe(count + 2);
  await expect(inTab().locator('[data-node="n-phone"]')).toBeVisible();
  await expect(nodes()).toHaveCount(count + 2);
  await expect(page.locator(".notice")).toHaveCount(0);
  // Both devices write another text into the same note of the board.
  const both = await board(), device = Object.keys(both.pencils.saves).find((name) => name !== "phone000");
  await page.evaluate(async ([project, id]) => {
    const { pencils } = window.app.workspace.getLeavesOfType("pencils-projects")[0].view, now = await pencils.ask("GET", `/${project}/boards/${id}`);
    await pencils.ask("PATCH", `/${project}/boards/${id}`, { revision: now.revision, nodes: now.nodes.map((node) => (node.id === "n-phone" ? { ...node, text: "Tulips" } : node)) });
  }, [old.pencils.project, old.pencils.id]);
  both.pencils.saves.phone000 = 2;
  both.nodes.find(({ id }) => id === "n-phone").text = "Roses";
  expect(both.pencils.saves[device]).toBeGreaterThan(0);
  await fs.writeFile(file, JSON.stringify(both));
  await expect(page.locator(".notice", { hasText: "Two devices changed the same part of the board" })).toBeVisible({ timeout: 8000 });
  await expect(panel().getByText(/^Project canvas \(.*PC, /)).toBeVisible();
  await shot(page, "board-copy");
  expect(await fs.readFile(file, "utf8")).toContain("Roses");
  await expect(inTab().locator('[data-node="n-phone"]')).toContainText("Roses");
  await fs.writeFile(file, JSON.stringify(old)); // a person restores an older version
  await expect(page.locator(".notice", { hasText: "An older version of the board" })).toBeVisible({ timeout: 8000 });
  await expect(inTab().locator('[data-node="n-phone"]')).toHaveCount(0);
  noFaults();
});

test("a board has its own keys, and Obsidian gets the others", async () => {
  await open();
  for (const other of page.context().pages()) if (other !== page) await other.close();
  await page.waitForFunction(() => activeWindow === window);
  const count = await nodes().count();
  await inTab().locator('[data-tool="cursor"]').click();
  await inTab().locator('[data-node="n-task"]').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Control+a");
  await expect(inTab().locator(".canvas [data-node].selected")).toHaveCount(count);
  await page.keyboard.press("Control+d");
  await expect(nodes()).toHaveCount(count * 2);
  await page.keyboard.press("Control+z");
  await expect(nodes()).toHaveCount(count);
  await page.keyboard.press("Control+k");
  await expect(inTab().locator("dialog[open]"), "the search of the app").toHaveCount(0);
  await page.keyboard.press("Control+p");
  await expect(page.locator(".prompt")).toBeVisible();
  noFaults();
});

test("Obsidian's Canvas shows the card of a board, and its file menu opens the board in Pencils", async () => {
  await open();
  await draw(); // the first save writes the paths of the vault
  await expect.poll(text, { timeout: 8000 }).toContain('"file":"Pencils/Projects/');
  const file = path.relative(vault, await boardFile());
  await page.evaluate((file) => window.app.workspace.getLeaf("tab").openFile(window.app.vault.getAbstractFileByPath(file)), file);
  const card = page.locator(".canvas-node", { has: page.locator(".markdown-embed, .markdown-embed-content") }).first();
  await expect(card).toBeVisible({ timeout: 8000 });
  await expect(card).not.toContainText(/cannot (?:find|load)/);
  await shot(page, "board-in-canvas");
  await page.locator(`${active} .view-action[aria-label="More options"]`).click();
  await page.locator(".menu-item", { hasText: "Open as a Pencils board" }).click();
  await expect(page.locator(`${active} iframe[data-page]`)).toBeVisible();
  noFaults();
});

// Owner's review, 31 December 2026: a row for three small things, and two menus one above the other.
for (const [kind, ...size] of [["the desktop"], ["a phone", "is-phone"], ["an iPad", "is-tablet", 1180, 820]]) test(`on ${kind} the menu of the header has the actions of a board, and no row is above the board`, async () => {
  if (size.length) await phone(...size);
  await open();
  const more = page.locator(`${active} .view-actions [aria-label="More options"]`), item = (text) => page.locator(".menu-item", { hasText: text });
  const bar = inTab().locator(".board-toolbar"), top = () => inTab().locator("#canvas").evaluate((one) => one.getBoundingClientRect().top - document.querySelector(".main").getBoundingClientRect().top - parseFloat(getComputedStyle(document.querySelector(".main")).paddingTop));
  await expect(bar).toBeHidden();
  await expect.poll(top, "the board starts below the header").toBeLessThanOrEqual(1);
  await more.click();
  for (const text of ["Present", "Activity", "History", "Rename", "Move to folder", "Copy board link", "Link cards", "Connections", "Export SVG", "Export PNG", "Delete board", "Settings of the project"]) await expect(item(text), text).toHaveCount(1);
  expect((await page.locator(".menu-item").allTextContents()).at(-1), "away from the other actions").toBe("Delete board");
  await item("Move to folder").click();
  const box = inTab().locator(".document-panel", { hasText: "Move board" });
  await expect(box).toBeInViewport({ ratio: 1 });
  const [panelBox, tab] = [await box.boundingBox(), await page.locator(`${active} iframe[data-page]`).boundingBox()];
  expect(tab.x + tab.width - panelBox.x - panelBox.width, "below the menu that opened it").toBeLessThan(20);
  await inTab().locator(":root").press("Escape");
  await more.click();
  await item("Link cards").click(); // also for a board that has no settings yet
  await inTab().locator('#drawing-links [name="task"]').first().check();
  await inTab().getByRole("button", { name: "Save links" }).click();
  await expect.poll(async () => (await text()).includes("linked_tasks")).toBe(true);
  await more.click();
  await item("Rename").click();
  await inTab().getByLabel("Board name").fill("The garden");
  await inTab().getByRole("button", { name: "Save name" }).click();
  await expect(tabTitle()).toHaveText("The garden");
  if (kind !== "a phone") await expect(inTab().locator(".board-controls #expanded-board-settings"), "one home for the look of the board").toBeVisible();
  noFaults();
});
