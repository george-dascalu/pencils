// A board change that waits in the browser over a restart. When it was saved before the board itself came, the page had no
// base for the next change: it sent an empty change, and the work was gone without a message (found 30 December 2026).
import { test, expect, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Waiting", key: "WAIT" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "s", type: "sticky", x: 120, y: 120, w: 180, h: 140, text: "Move me" }] });
  return { project, board: board.id };
});

test("the first change after a restart is saved when an older change waited for it", async ({ page }) => {
  const { store, base, project, board } = app, sticky = page.locator('#canvas [data-node="s"]');
  const saved = async () => (await store.snapshot(project.id)).boards[0].nodes[0].x;
  const move = async () => {
    const box = await sticky.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + 40, { steps: 6 });
    await page.mouse.up();
  };
  await page.goto(`${base}/#project/${project.id}/board`);
  await sticky.waitFor();
  const start = await saved();
  // The server gets this change only after the restart.
  let hold = true;
  const change = (url) => url.pathname === `/api/projects/${project.id}/boards/${board}`;
  await page.route(change, async (route) => { if (!hold) await route.continue().catch(() => {}); });
  await move();
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease") && localStorage.getItem(key).includes('"x"')));
  // The page starts with the list of the boards, and the board itself comes later.
  await page.goto("about:blank");
  hold = false;
  await page.goto(`${base}/#project/${project.id}/list`);
  await expect.poll(saved).not.toBe(start);
  const first = await saved();
  await page.evaluate((project) => { location.hash = `#project/${project}/board`; }, project.id);
  await sticky.waitFor();
  await move();
  await expect.poll(saved).not.toBe(first);
  await page.reload();
  await sticky.waitFor();
  expect(await saved()).not.toBe(first);
});
