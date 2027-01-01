// Assignee, status, priority and the date sit in one group wherever they appear together (owner
// requests, 29 and 30 October 2026), and each project sets its priority colours in Settings → Card fields.
// Since F0.24-22 (owner request, 30 December 2026) the group has no box: the priority's icon has its colour.
import { settingsSaved } from "../helpers/menu-controls.mjs";
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Field box", key: "FB" });
  const high = await store.createTask(project.id, { title: "High card", status: "in-progress", priority: "high", assignee: "Alex", due: "2026-11-05" });
  const low = await store.createTask(project.id, { title: "Low card", status: "todo", priority: "low", assignee: "Alex", parent: high.id, due: "2026-11-06" });
  const board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "card-a", type: "task", task: high.id, x: 200, y: 160, w: 320, h: 240 }] });
  return { project, high, low, board };
});
const url = (view) => `${app.base}/#project/${app.project.id}/${view}`;
const HIGH = "#d87935", LOW = "#508fb6", URGENT = "#cf5555";
// A priority icon is its colour mixed with the text's, which keeps it clear on every theme.
const mixed = (page, color) => page.evaluate((color) => {
  const el = document.createElement("span");
  el.style.color = `color-mix(in srgb, ${color} 72%, var(--ink))`;
  document.body.append(el);
  const value = getComputedStyle(el).color;
  el.remove();
  return value;
}, color);
// The group holds each field once, nothing in it draws a border or a fill, and the priority has its colour.
async function grouped(box, fields, priority, color, label) {
  await expect(box, `${label}: one group`).toHaveCount(1);
  await expect(box, `${label}: no border`).toHaveCSS("border-top-width", "0px");
  await expect(box, `${label}: no fill`).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  for (const field of [...fields, priority]) {
    await expect(box.locator(field), `${label}: ${field} inside the group`).toHaveCount(1);
    await expect(box.locator(field), `${label}: ${field} has no border of its own`).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  }
  await expect(box.locator(priority), `${label}: the priority's colour`).toHaveCSS("color", await mixed(box.page(), color));
}
const row = (page, task) => page.locator(`.task-row[data-task-order-row="${task.id}"]`);

test("rows, Kanban and board cards and the card editor hold the fields in one plain group with the priority's colour on its icon", async ({ page }) => {
  for (const view of ["list", "tree"]) {
    await page.goto(url(view));
    for (const [task, color] of [[app.high, HIGH], [app.low, LOW]])
      await grouped(row(page, task).locator(".row-fields.field-box"), [".row-assignee .task-assignee", ".row-status .field-chip", ".row-due .due"], ".row-priority .field-chip", color, `${view} ${task.title}`);
  }
  await page.goto(url("kanban"));
  await grouped(page.locator(`[data-drag-task="${app.high.id}"] .field-box`), [".task-assignee", ".due"], ".field-chip-priority", HIGH, "kanban");
  await page.goto(url(`board/${app.board.id}`));
  await grouped(page.locator('[data-node="card-a"] .live-card-state .field-box'), [".task-assignee", ".canvas-task-status", ".canvas-task-dates"], ".canvas-task-priority", HIGH, "board card");
  await page.goto(url("list"));
  await row(page, app.high).locator('[data-action="task-open"]').first().click();
  const editor = page.locator("#task-form");
  await grouped(editor.locator(".task-metadata > .field-box"), [".task-assignee", 'select[name="status"]'], ".task-picker-trigger", HIGH, "card editor");
  await grouped(editor.locator(".task-relationship-metadata.field-box"), [".task-assignee", ".task-relationship-status .field-chip", ".due"], ".task-relationship-priority .field-chip", LOW, "relationship row");
  await editor.locator('[data-task-picker="priority"] .task-picker-trigger').click();
  await editor.locator('[data-task-picker="priority"] [data-picker-value="urgent"]').click();
  await grouped(editor.locator(".task-metadata > .field-box"), [".task-assignee", 'select[name="status"]'], ".task-picker-trigger", URGENT, "card editor after a priority change");
});

onDevices(["phone"], () => test("phone summaries hold the fields in one plain group", async ({ page }) => {
  await page.goto(url("tree")); // List has one line (phone-list-line.spec.mjs)
  await grouped(row(page, app.low).locator(".phone-task-meta .field-box"), [".task-assignee", ".phone-task-status", "[data-row-dates] .due"], ".phone-task-priority", LOW, "phone summary");
}));

test("each project sets its priority colours in Settings → Card fields", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/fields`);
  const picker = page.locator(".color-picker").filter({ has: page.locator('summary[aria-label="Low priority colour"]') });
  await picker.locator("summary").click();
  await picker.locator("[data-color-custom-toggle]").click();
  await picker.locator("[data-color-hex]").fill("#123abc");
  await picker.locator("[data-color-apply]").click();
  await settingsSaved(page);
  expect((await app.store.snapshot(app.project.id)).project.schema.priority_colors).toEqual({ low: "#123abc" });
  await page.goto(url("list"));
  await grouped(row(page, app.low).locator(".row-fields.field-box"), [], ".row-priority .field-chip", "#123abc", "list after the setting");
});
