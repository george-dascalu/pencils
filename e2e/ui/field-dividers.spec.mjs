// Owner request, 30 December 2026 (F0.24-21): the fields of a group stand apart by space alone, with no
// divider, border or shadow between them, on board cards too. A group uses one text size.
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";

const app = useCustomApp({ server: () => ({ productionAssets: true }), seed: async (store) => {
  const project = await store.createProject({ title: "No dividers", key: "LINE" });
  const parent = await store.createTask(project.id, { title: "Parent card", assignee: "George", priority: "high", status: "in-progress", start: "2026-11-01", due: "2026-11-05" });
  await store.createTask(project.id, { title: "Related card", assignee: "Alex", priority: "low", status: "todo", parent: parent.id, due: "2026-11-06" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "card", type: "task", task: parent.id, x: 140, y: 120, w: 520, h: 240 }] });
  return { project, parent, board };
} });

async function apart(groups) {
  const paint = await groups.evaluateAll((groups) => groups.filter((group) => group.getClientRects().length).map((group) => ({
    group: group.className,
    border: getComputedStyle(group).borderTopWidth,
    fields: [...group.children].filter((el) => el.getClientRects().length && !el.matches(".sr-only")).map((el) => {
      const cs = getComputedStyle(el);
      return { field: el.className, shadow: cs.boxShadow, line: cs.backgroundImage.includes("linear-gradient"), top: Math.round(el.getBoundingClientRect().top), bottom: Math.round(el.getBoundingClientRect().bottom), left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right) };
    }),
  })));
  expect(paint.length).toBeGreaterThan(0);
  for (const { group, border, fields } of paint) {
    expect(border, `${group}: no border`).toBe("0px");
    for (const [index, field] of fields.entries()) {
      expect([field.shadow, field.line], `${group}/${field.field}: no divider`).toEqual(["none", false]);
      // Beside the field before it, or below it in the list of the card editor (F0.24-74).
      if (index) expect(field.left >= fields[index - 1].right - 1 || field.top >= fields[index - 1].bottom - 1, `${group}/${field.field}: clear of the field before it`).toBe(true);
    }
  }
}

const values = ".task-assignee, .field-chip-status, .canvas-task-status, .canvas-task-date, .due, .row-due";
async function oneTextSize(boxes, view) {
  const sizes = await boxes.evaluateAll((boxes, values) => boxes.map((box) => [...box.querySelectorAll(values)]
    .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden")
    .map((el) => ({ field: el.className, size: getComputedStyle(el).fontSize }))).filter((fields) => fields.length > 1), values);
  expect(sizes.length, view).toBeGreaterThan(0);
  for (const fields of sizes) expect(new Set(fields.map((field) => field.size)).size, `${view}: ${JSON.stringify(fields)}`).toBe(1);
}

onDevices(["desktop", "ipad", "phone"], () => test("grouped fields share one text size and have no dividers, and a board card keeps its status dot and arrow @gate", async ({ page }) => {
  for (const view of [`board/${app.board.id}`, "list", "tree", "kanban"]) {
    await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
    await expect(page.locator(".field-box:visible").first()).toBeVisible();
    // The look written below stays for the next view.
    await page.evaluate(() => window.PencilsAppearance.write({ look: "default", theme: "light" }));
    await oneTextSize(page.locator(".field-box:visible"), view);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => window.PencilsAppearance.write({ look: "paper", theme }), theme);
      await apart(page.locator(".field-box:visible"));
    }
    if (view.startsWith("board")) {
      const status = page.locator(".canvas-task-status").first();
      const style = await status.evaluate((el) => ({ image: getComputedStyle(el).backgroundImage, sizes: getComputedStyle(el).backgroundSize.split(",").map((size) => size.trim()) }));
      expect(style.image).toContain("data:image/svg+xml");
      expect(style.image).toContain("radial-gradient");
      expect(style.sizes).toHaveLength(2);
      expect(parseFloat(style.sizes[0]), "the arrow keeps its own size beside the dot").toBeGreaterThan(8);
      expect(style.sizes[1]).toBe("8px 8px");
      await status.click();
      await expect(page.locator("#shared-select-menu")).toBeVisible();
      await page.locator("#shared-select-menu").getByRole("option", { name: "Done", exact: true }).click();
      await expect(status).toHaveValue("done");
    }
  }
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-task-order-row="${app.parent.id}"] [data-action="task-open"]:visible`).first().click();
  await expect(page.locator("#task-form")).toBeVisible();
  await apart(page.locator("#task-form .field-box:visible"));
}));
