// Owner request (iPhone review, 31 December 2026): a board opened on a phone showed one and a half
// notes. With no saved camera it now fits its first frame, or all its objects, to the width.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { seedBoard, boardSettled, canvasZoom, presetCamera } from "../helpers/board-canvas.mjs";

const note = (id, x, y, w = 300, h = 200) => ({ id, type: "sticky", text: id, x, y, w, h, color: "#f5e7a2" });
const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Fit", key: "FI" });
  const board = async (title) => (await store.createBoard(project.id, { title })).id;
  const framed = await board("Framed"), loose = await board("Loose"), tiny = await board("Tiny"), empty = await board("Empty"), wide = await board("Wide");
  await seedBoard(store, project.id, {
    nodes: [
      { id: "second", type: "frame", text: "Second", x: 2000, y: 100, w: 400, h: 300 },
      { id: "first", type: "frame", text: "First", x: 400, y: 300, w: 900, h: 600 },
      note("outside", -900, -900),
    ],
    presentation: ["first", "second"],
  }, framed);
  await seedBoard(store, project.id, { nodes: [note("a", -200, 100), note("b", 900, 500)] }, loose);
  await seedBoard(store, project.id, { nodes: [note("c", 500, 500, 160, 120)] }, tiny);
  await seedBoard(store, project.id, { nodes: [note("near", 100, 100), note("far", 9000, 100)] }, wide);
  return { project, framed, loose, tiny, empty, wide };
});
const open = async (page, id, more = "") => {
  await page.goto(`${app.base}/#project/${app.project.id}/board/${id}${more}`);
  await page.locator(`.board-tools[data-board="${id}"]`).waitFor({ state: "attached" });
  await boardSettled(page);
};
// Where the objects are on the screen, from the canvas's own edges.
const span = (page, ids) => page.evaluate((ids) => {
  const c = document.querySelector("#canvas").getBoundingClientRect();
  const boxes = ids.map((id) => document.querySelector(`[data-node="${id}"]`).getBoundingClientRect());
  return { left: Math.min(...boxes.map((b) => b.left)) - c.left, right: c.right - Math.max(...boxes.map((b) => b.right)), top: Math.min(...boxes.map((b) => b.top)) - c.top, width: c.width };
}, ids);
const fits = (s) => {
  expect(s.left, "nothing is cut at the left").toBeGreaterThanOrEqual(0);
  expect(s.right, "nothing is cut at the right").toBeGreaterThanOrEqual(0);
  expect(s.left + s.right, "it takes the width").toBeLessThanOrEqual(40);
  expect(s.top, "it is in view at the top").toBeGreaterThanOrEqual(0);
};

onDevices(["phone", "small"], () => {
  test("a board opens with its first frame across the width", async ({ page }) => {
    await open(page, app.framed);
    fits(await span(page, ["first"]));
  });
  test("a board with no frame opens with all its objects across the width", async ({ page }) => {
    await open(page, app.loose);
    fits(await span(page, ["a", "b"]));
  });
  test("a small board stays at 100%, and an empty one as it was", async ({ page }) => {
    await open(page, app.tiny);
    expect(await canvasZoom(page)).toBe(1);
    await expect(page.locator('[data-node="c"]')).toBeInViewport({ ratio: 1 });
    await open(page, app.empty);
    expect(await canvasZoom(page)).toBeCloseTo(0.85, 5);
  });
  test("a board with no frame that is too wide opens at its usual place, not as a small picture", async ({ page }) => {
    await open(page, app.wide);
    expect(await canvasZoom(page)).toBeCloseTo(0.85, 5);
  });
  test("a saved camera stays as it is", async ({ page }) => {
    await presetCamera(page, app.loose, { x: 40, y: 30, z: 0.5 });
    await open(page, app.loose);
    expect(await canvasZoom(page)).toBeCloseTo(0.5, 5);
  });
  test("a link to a frame is not fitted to another frame, and shows its frame on the open board", async ({ page }) => {
    // A first load by link keeps the usual camera.
    await open(page, app.framed, "/frame/second");
    expect(await canvasZoom(page)).toBeCloseTo(0.85, 5);
    await page.evaluate((hash) => { location.hash = hash; }, `project/${app.project.id}/board/${app.framed}/frame/second`);
    await expect(page.locator('[data-node="second"]')).toBeVisible();
    await expect.poll(async () => { const s = await span(page, ["second"]); return Math.min(s.left, s.right); }, { message: "the linked frame is in view" }).toBeGreaterThanOrEqual(0);
  });
});

onDevices(["ipad", "desktop"], () => {
  test("a wider screen opens a board at 85% as before", async ({ page }) => {
    await open(page, app.framed);
    expect(await canvasZoom(page)).toBeCloseTo(0.85, 5);
  });
});
