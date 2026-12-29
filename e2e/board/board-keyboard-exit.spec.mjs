// WCAG 2.1.2 (No Keyboard Trap): Tab moves through the board's objects and then leaves the canvas.
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Tab exit", key: "TX" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, {
    revision: board.revision,
    nodes: ["a", "b", "c"].map((id, i) => ({ id, type: "sticky", text: id, x: 200 + i * 280, y: 200, w: 240, h: 180, color: "#f5e7a2" })),
    edges: [],
  });
  return { project, empty: await store.createProject({ title: "Empty", key: "EM" }) };
});
const open = async (page, project) => {
  await page.goto(`${app.base}/#project/${project.id}/board`);
  await page.locator("#canvas").focus();
};
const node = (page, id) => page.locator(`.board-node[data-node="${id}"]`);
const tool = (page) => page.locator('.board-tools button[data-tool="cursor"]');

test("Tab moves through the objects, then reaches the tool bar", async ({ page }) => {
  await open(page, app.project);
  for (const id of ["a", "b", "c"]) {
    await page.keyboard.press("Tab");
    await expect(node(page, id)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(tool(page)).toBeFocused();
});

test("Shift+Tab before the first object leaves the canvas backwards", async ({ page }) => {
  await open(page, app.project);
  await page.keyboard.press("Tab");
  await expect(node(page, "a")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => page.evaluate(() => {
    const el = document.activeElement, canvas = document.querySelector("#canvas");
    return el !== document.body && !canvas.contains(el) && !!(canvas.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING);
  })).toBe(true);
});

test("a board with no objects does not hold Tab", async ({ page }) => {
  await open(page, app.empty);
  await page.keyboard.press("Tab");
  await expect(tool(page)).toBeFocused();
});
