// On a low screen the board's tool bar uses two columns, so every tool shows without a scroll.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Tool columns", key: "TC" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, {
    revision: board.revision,
    nodes: [0, 2400].map((x, i) => ({ id: `n${i}`, type: "sticky", text: `Note ${i}`, x, y: 0, w: 240, h: 180, color: "#f5e7a2" })),
    edges: [],
  });
  return { project };
});
const open = async (page) => {
  await page.goto(`${app.base}/#project/${app.project.id}/board`);
  await page.locator('.board-node[data-node="n0"]').waitFor();
};
// Each tool's place, the bar's right edge and the scroll that is left.
const measure = (page) => page.evaluate(() => {
  const bar = document.querySelector(".board-tools"), scroll = bar.querySelector(".board-tools-scroll");
  const tools = [...bar.querySelectorAll("button, summary")].filter((el) => !el.closest(".board-menu-panel") && el.getClientRects().length);
  return {
    count: tools.length,
    outside: tools.filter((el) => { const r = el.getBoundingClientRect(), b = bar.getBoundingClientRect(); return r.left < b.left || r.right > b.right || r.top < b.top || r.bottom > Math.min(b.bottom, innerHeight); }).map((el) => el.getAttribute("aria-label") || el.id),
    overflow: [scroll.scrollHeight - scroll.clientHeight, scroll.scrollWidth - scroll.clientWidth],
    columns: new Set(tools.map((el) => Math.round(el.getBoundingClientRect().x))).size,
    right: bar.getBoundingClientRect().right,
    smallest: Math.min(...tools.map((el) => Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height))),
  };
});
async function twoColumns(page) {
  await open(page);
  const bar = await measure(page);
  expect(bar.count).toBeGreaterThanOrEqual(20);
  expect(bar.outside, "every tool shows").toEqual([]);
  expect(bar.overflow, "no scroll").toEqual([0, 0]);
  expect(bar.columns).toBe(2);
  // Insert, the outline and Fit board keep clear of the wider bar.
  await page.locator("[data-board-menu=insert] > summary").click();
  const panel = page.locator("[data-board-menu=insert] .board-menu-panel");
  await expect(panel).toBeInViewport({ ratio: 1 });
  expect((await panel.boundingBox()).x).toBeGreaterThanOrEqual(bar.right);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+1");
  await expect.poll(async () => (await page.locator('.board-node[data-node="n0"]').boundingBox()).x).toBeGreaterThanOrEqual(bar.right);
  await page.locator('.board-tools [data-pro="outline"]').click();
  await expect(page.locator("#canvas-outline")).toBeVisible();
  expect((await page.locator("#canvas-outline").boundingBox()).x).toBeGreaterThanOrEqual(bar.right);
  return bar;
}

onDevices(["ipad"], () => test("a touch iPad on its side shows every tool in two columns", async ({ page }) => {
  expect((await twoColumns(page)).smallest, "44px touch targets").toBeGreaterThanOrEqual(44);
}));

test.describe("low desktop window", () => {
  test.use({ viewportSize: { width: 1366, height: 768 } });
  test("shows every tool in two columns", async ({ page }) => { await twoColumns(page); });
});

test("a tall screen keeps one column", async ({ page }) => {
  await open(page);
  const bar = await measure(page);
  expect(bar.columns).toBe(1);
  expect(bar.outside).toEqual([]);
  expect(bar.overflow[0]).toBe(0);
});
