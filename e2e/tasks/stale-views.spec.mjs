// A view that shows an older value than the page's record. While an edit is on its way, another writer changes the
// same card, and the save then joins the two in the record: nothing drew the view again, so a board, Kanban, the
// Calendar, the Timeline or a bulk edit replaced the other writer's value without a word (found 1 January 2027).
// Now the view is drawn again, and an edit made before that starts from what the view showed.
import { test, expect, useApp } from "../fixtures.mjs";
import { chooseCardSection } from "../helpers/card-panes.mjs";
import { DEFAULT_SCHEMA } from "../../server/model.js";

// The workflow lets a card go everywhere, but not from Review to Backlog.
const transitions = { ...Object.fromEntries(DEFAULT_SCHEMA.statuses.map((one) => [one, DEFAULT_SCHEMA.statuses.filter((to) => to !== one)])), review: ["todo", "in-progress", "done"] };
const people = [{ id: "ann", name: "Ann Bell" }, { id: "ben", name: "Ben Cole" }];
const app = useApp(async (store) => ({ project: await store.createProject({ title: "Stale views", key: "SV", organisation: (await store.createOrganisation({ title: "Two writers", people, teams: [] })).id, people: ["ann", "ben"], schema: { ...DEFAULT_SCHEMA, transitions, tags: ["one", "two", "three"].map((name) => ({ name })) } }) }));
const saved = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id);
const problem = (page) => page.locator(".app-save-warning");
const centre = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
// Opens `view` with a card whose record got `theirs` from a joined save after the view was drawn.
// `board`: the edit that waits is made on a board. `before`: runs when that edit waits and the view is open.
async function joined(page, view, values, theirs, { live = false, board: fromBoard = view === "board", before } = {}) {
  const { store, base, project } = app, card = await store.createTask(project.id, { title: `Card in ${view}`, status: "todo", priority: "low", ...values });
  if (fromBoard) {
    const board = (await store.snapshot(project.id)).boards[0];
    await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "card", type: "task", task: card.id, x: 80, y: 80, w: 420, h: 270 }] });
  }
  // The live refresh gets no answer, so the view stays as it was drawn.
  if (!live) await page.route(/\/delta\?since=/, () => {});
  await page.goto(`${base}/#project/${project.id}/${fromBoard && view !== "board" ? "board" : "list"}`);
  // This person's edit is on its way until the other writer has changed the card.
  let send;
  const sent = new Promise((go) => (send = go));
  await page.route(`**/api/projects/${project.id}/tasks/${card.id}`, async (route) => { await sent; await route.continue(); });
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="priority"], [data-canvas-task-field="priority"][data-task="${card.id}"]`).selectOption("urgent");
  await page.evaluate((hash) => { document.activeElement?.blur(); location.hash = hash; }, `#project/${project.id}/${view}`);
  await page.locator({ board: "#canvas [data-canvas-status]", kanban: ".kanban", calendar: ".calendar-grid, .calendar-scroll", timeline: `[data-timeline-task="${card.id}"]`, table: `tr[data-table-task="${card.id}"]` }[view]).first().waitFor();
  await before?.(card);
  await store.updateTask(project.id, card.id, { revision: (await saved(card.id)).revision, ...theirs });
  send();
  await expect.poll(async () => (await saved(card.id)).priority).toBe("urgent");
  await expect(problem(page)).toBeHidden();
  return card;
}
const column = (page, status) => page.locator(`.kanban-column[data-drop-status="${status}"]`);
const tile = (where, card) => where.locator(`[data-drag-task="${card.id}"]`);
// By its edge: a press on a field of the card does not lift it.
const toColumn = async (page, card, status) => { const b = await tile(page, card).boundingBox(); await drag(page, { x: b.x + 6, y: b.y + 8 }, await centre(column(page, status))); };

test("Kanban shows the other writer's status after a save that waited", async ({ page }) => {
  const card = await joined(page, "kanban", {}, { status: "review" }, { live: true });
  await expect(tile(column(page, "review"), card)).toBeVisible();
  // The card is drawn, so a drag is a new edit of the new status.
  await toColumn(page, card, "in-progress");
  await expect.poll(async () => (await saved(card.id)).status).toBe("in-progress");
  await expect(problem(page)).toBeHidden();
});

test("a drag in Kanban of a card with an old status goes to review", async ({ page }) => {
  const card = await joined(page, "kanban", {}, { status: "review" });
  await expect(tile(column(page, "todo"), card), "the view is not drawn again yet").toBeVisible();
  await toColumn(page, card, "in-progress");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).status).toBe("review");
});

test("a drag in Kanban goes to review also when the edit that waited was made on a board", async ({ page }) => {
  const card = await joined(page, "kanban", {}, { status: "review" }, { board: true });
  await expect(tile(column(page, "todo"), card)).toBeVisible();
  await toColumn(page, card, "in-progress");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).status).toBe("review");
});

test("a status chosen on a board card that shows an old one goes to review", async ({ page }) => {
  const card = await joined(page, "board", {}, { status: "review" }), status = page.locator(`[data-canvas-status="${card.id}"]`);
  await expect(status, "the board is not drawn again yet").toHaveValue("todo");
  await status.selectOption("in-progress");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).status).toBe("review");
});

test("a board card that the board drew again after the joined save takes a new status with no review", async ({ page }) => {
  const card = await joined(page, "board", {}, { status: "review" }), status = page.locator(`[data-canvas-status="${card.id}"]`);
  // An edit of another field draws the cards of the board.
  await page.locator(`[data-canvas-task-field="priority"][data-task="${card.id}"]`).selectOption("high");
  await expect(status).toHaveValue("review");
  await status.selectOption("done");
  await expect.poll(async () => (await saved(card.id)).status).toBe("done");
  await expect(problem(page)).toBeHidden();
});

test("the card panel on a board shows the joined status on the board card, and the old one can be chosen again", async ({ page }) => {
  const { store, base, project } = app, card = await store.createTask(project.id, { title: "Card with a panel", status: "todo", priority: "low" }), board = (await store.snapshot(project.id)).boards[0];
  await store.updateBoard(project.id, board.id, { revision: board.revision, nodes: [{ id: "card", type: "task", task: card.id, x: 40, y: 80, w: 420, h: 270 }] });
  await page.goto(`${base}/#project/${project.id}/board`);
  await page.locator("#canvas [data-pro=task-details]").click();
  let send;
  const sent = new Promise((go) => (send = go));
  await page.route(`**/api/projects/${project.id}/tasks/${card.id}`, async (route) => { await sent; await route.continue(); });
  await page.locator("[data-task-picker=priority] .task-picker-trigger").click();
  await page.locator("[data-task-picker=priority] [data-picker-value=urgent]").click();
  await expect(page.locator("#canvas [data-canvas-task-field=priority]")).toHaveValue("low");
  await store.updateTask(project.id, card.id, { revision: (await saved(card.id)).revision, status: "review" });
  send();
  const status = page.locator(`[data-canvas-status="${card.id}"]`);
  await expect(status).toHaveValue("review");
  await status.selectOption("todo");
  await expect.poll(async () => (await saved(card.id)).status).toBe("todo");
  await expect(problem(page)).toBeHidden();
});

// The menu of a card draws its choices from the record, also over a row that is still old.
const cardMenu = async (page, card, field = "status") => {
  await page.locator(`tr[data-table-task="${card.id}"] td[data-column-key="key"]`).click({ button: "right" });
  await page.locator(`[data-card-field="${field}"]`).click();
};
const choose = (page, status) => page.locator(`[data-card-set="status"][data-value="${status}"]`);

test("the card menu over an old row sets the old status again with no review", async ({ page }) => {
  const card = await joined(page, "table", { status: "todo" }, { status: "review" });
  await cardMenu(page, card);
  await expect(choose(page, "review")).toHaveAttribute("aria-current", "true");
  await choose(page, "todo").click();
  await expect.poll(async () => (await saved(card.id)).status).toBe("todo");
  await expect(problem(page)).toBeHidden();
});

test("the card menu over a row with no date takes away the date that the other writer set", async ({ page }) => {
  const card = await joined(page, "table", {}, { start: "2026-11-09", due: "2026-11-13" });
  await page.locator(`tr[data-table-task="${card.id}"] td[data-column-key="key"]`).click({ button: "right" });
  await page.locator('[data-card-action="unschedule"]').click();
  await expect.poll(async () => (await saved(card.id)).due ?? null).toBe(null);
  await expect(problem(page)).toBeHidden();
});

test("the person that the filter of the card menu no longer ticks can be chosen again", async ({ page }) => {
  const card = await joined(page, "table", { assignee: "Ann Bell" }, { assignee: "Ben Cole" }, { before: (one) => cardMenu(page, one, "assignee") });
  const person = (name) => page.locator(`[data-card-set="assignee"][data-value="${name}"]`);
  await expect(person("Ann Bell")).toHaveAttribute("aria-current", "true");
  await page.locator("[data-card-search]").fill("e");
  await expect(person("Ben Cole")).toHaveAttribute("aria-current", "true");
  await person("Ann Bell").click();
  await expect.poll(async () => (await saved(card.id)).assignee).toBe("Ann Bell");
  await expect(problem(page)).toBeHidden();
});

test("a tag added in the card menu over an old row joins the other writer's tag", async ({ page }) => {
  const card = await joined(page, "table", { tags: ["one"] }, { tags: ["one", "two"] });
  await cardMenu(page, card, "tags");
  await page.locator('[data-card-tag="three"]').check();
  await expect.poll(async () => (await saved(card.id)).tags).toEqual(["one", "two", "three"]);
  await expect(problem(page)).toBeHidden();
});

test("a status chosen in a card menu that was open before the joined save goes to review", async ({ page }) => {
  const card = await joined(page, "table", { status: "todo" }, { status: "review" }, { before: (one) => cardMenu(page, one) });
  await expect(choose(page, "todo")).toHaveAttribute("aria-current", "true");
  await choose(page, "done").click();
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).status).toBe("review");
});

test("a drag in the Calendar of a card with an old date goes to review", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  const card = await joined(page, "calendar", { start: "2026-11-03", due: "2026-11-03" }, { start: "2026-11-19", due: "2026-11-19" });
  const shown = page.locator(`[data-calendar-card="${card.id}"]:visible`).first();
  await drag(page, await centre(shown), await centre(page.locator('[data-calendar-date="2026-11-05"]:visible').first()));
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).due).toBe("2026-11-19");
});

test("a new end of a bar in the Timeline that shows an old one goes to review", async ({ page }) => {
  const card = await joined(page, "timeline", { start: "2026-11-09", due: "2026-11-13" }, { due: "2026-11-20" });
  const bar = page.locator(`[data-timeline-task="${card.id}"]`), box = await bar.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const grip = await centre(bar.locator('[data-date-end="due"]'));
  await drag(page, grip, { x: grip.x + box.width / 5, y: grip.y });
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).due).toBe("2026-11-20");
});

test("a bulk edit of a row with an old status goes to review", async ({ page }) => {
  const another = await app.store.createTask(app.project.id, { title: "Another row", status: "done" });
  const card = await joined(page, "table", {}, { status: "review" });
  const key = ({ id }) => page.locator(`tr[data-table-task="${id}"] td[data-column-key="key"]`);
  await key(another).click();
  await key(card).click({ modifiers: ["Shift"] });
  await page.locator('[data-board-menu="table-bulk"] > summary').click();
  await page.locator("#bulk-status").selectOption("done");
  await page.getByRole("button", { name: "Change status" }).click();
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).status).toBe("review");
});

test("a status that the workflow refuses leaves the cell old, and the next one goes to review", async ({ page }) => {
  const card = await joined(page, "table", { status: "todo" }, { status: "review" });
  const status = page.locator(`tr[data-table-task="${card.id}"] [data-task-field="status"]`);
  await expect(status).toHaveValue("todo");
  await status.selectOption("backlog");
  await expect(page.getByText("The workflow has no move")).toBeVisible();
  await status.selectOption("done");
  await expect(problem(page)).toBeVisible();
  expect((await saved(card.id)).status).toBe("review");
});

test("a relationship row in the open card takes a new status of the joined card with no review", async ({ page }) => {
  const { store, base, project } = app, other = await store.createTask(project.id, { title: "Blocked by", status: "todo", priority: "low" });
  const card = await store.createTask(project.id, { title: "Card with a relationship", dependencies: [other.id] });
  await page.goto(`${base}/#project/${project.id}/list`);
  let send;
  const sent = new Promise((go) => (send = go));
  await page.route(`**/api/projects/${project.id}/tasks/${other.id}`, async (route) => { await sent; await route.continue(); });
  await page.locator(`[data-task-order-row="${other.id}"] [data-row-field="priority"]`).selectOption("urgent");
  // The open card holds the view behind it back, and its rows show each record as it is.
  await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await chooseCardSection(page, "Relationships");
  const status = page.locator(`[data-relationship-field="status"][data-relationship-target="${other.id}"]`);
  await expect(status).toHaveValue("todo");
  await store.updateTask(project.id, other.id, { revision: (await saved(other.id)).revision, status: "review" });
  send();
  await expect(status).toHaveValue("review");
  await status.selectOption("done");
  await expect.poll(async () => (await saved(other.id)).status).toBe("done");
  await expect(problem(page)).toBeHidden();
});

// A save that waits for the person (a review or a refusal) held back each redraw, and the card showed its whole old copy:
// in Obsidian on a phone, the Calendar had another time and another status than the note (found 2 January 2027).
// Calls `meanwhile` when the edit of the priority in List waits, then lets it go. The other writer's priority makes the review.
async function review(page, view, theirs) {
  const { store, base, project } = app, [card, other] = [await store.createTask(project.id, { title: `Waits in ${view}`, status: "todo", priority: "low", start: "2026-11-03", due: "2026-11-03" }), await store.createTask(project.id, { title: `Other in ${view}`, status: "todo", start: "2026-11-04", due: "2026-11-04" })];
  await page.goto(`${base}/#project/${project.id}/list`);
  let send;
  const sent = new Promise((go) => (send = go));
  await page.route(`**/api/projects/${project.id}/tasks/${card.id}`, async (route) => { await sent; await route.continue(); });
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="priority"]`).selectOption("urgent");
  await page.evaluate((hash) => { document.activeElement?.blur(); location.hash = hash; }, `#project/${project.id}/${view}`);
  await expect(page.locator(`[data-calendar-card="${card.id}"]:visible`).first()).toBeVisible();
  await store.updateTask(project.id, card.id, { revision: (await saved(card.id)).revision, ...theirs });
  send();
  await expect(problem(page)).toBeVisible();
  return { card, other };
}

test("a save that waits for a review does not hold back the changes of other cards", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  const { other } = await review(page, "calendar", { priority: "high" });
  await app.store.updateTask(app.project.id, other.id, { revision: (await saved(other.id)).revision, title: "Other has a new name" });
  await expect(page.locator(`[data-calendar-card="${other.id}"]:visible`).first()).toContainText("Other has a new name");
  await expect(problem(page), "the review still waits").toBeVisible();
});

test("a card with a save that waits for a review shows the other writer's values that the person did not change", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  const { card } = await review(page, "calendar", { priority: "high", status: "done", title: "The other writer's name" });
  const shown = page.locator(`[data-calendar-card="${card.id}"]:visible`).first();
  await expect(shown).toContainText("The other writer's name");
  await expect(shown).toHaveClass(/card-done/);
  // A new start of the page shows the same, and the edit of the person still waits with its question.
  await page.reload();
  await expect(shown).toContainText("The other writer's name");
  await expect(shown).toHaveClass(/card-done/);
  await expect(problem(page)).toBeVisible();
  await page.evaluate((hash) => { location.hash = hash; }, `#project/${app.project.id}/list`);
  await expect(page.locator(`[data-task-order-row="${card.id}"] [data-row-field="priority"]`)).toHaveValue("urgent");
  expect((await saved(card.id)).priority).toBe("high");
});

test("after Discard draft the view shows what the file has, also when the page took a newer record while the draft waited", async ({ page }) => {
  const { store, base, project } = app, card = await store.createTask(project.id, { title: "Lunch", status: "todo", start: "2026-11-03", due: "2026-11-03" });
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${base}/#project/${project.id}/list`);
  await page.route(`**/api/projects/${project.id}/tasks/${card.id}`, (route) => route.fulfill({ status: 403, json: { error: "This copy is read-only." } }));
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="status"]`).selectOption("done");
  await expect(problem(page)).toBeVisible();
  await page.evaluate((hash) => { document.activeElement?.blur(); location.hash = hash; }, `#project/${project.id}/calendar`);
  const shown = page.locator(`[data-calendar-card="${card.id}"]:visible`).first();
  await expect(shown).toHaveClass(/card-done/);
  await store.updateTask(project.id, card.id, { revision: (await saved(card.id)).revision, status: "review", title: "Lunch with the team" });
  await expect(shown).toContainText("Lunch with the team");
  await expect(shown, "the change of the person still waits").toHaveClass(/card-done/);
  await page.locator("#save-warning-toggle").click();
  await expect(page.locator("#save-warning-cause")).toContainText("“Lunch with the team”: This copy is read-only.");
  await page.getByRole("button", { name: "Recovery" }).click();
  await page.getByRole("button", { name: "Discard draft" }).first().click();
  await page.getByRole("button", { name: "Discard draft" }).last().click();
  await expect(shown).not.toHaveClass(/card-done/);
  await page.locator('dialog [data-action="dialog-close"]:visible').first().click();
  await page.evaluate((hash) => { location.hash = hash; }, `#project/${project.id}/list`);
  await expect(page.locator(`[data-task-order-row="${card.id}"] [data-row-field="status"]`)).toHaveValue("review");
  await expect(problem(page)).toBeHidden();
});

test("a comment on a card with a refused save stays after the page redraws for other changes", async ({ page }) => {
  const { store, base, project } = app, [card, other] = [await store.createTask(project.id, { title: "Lunch with a comment", status: "todo", priority: "low", start: "2026-11-03", due: "2026-11-03" }), await store.createTask(project.id, { title: "Other card", status: "todo", start: "2026-11-04", due: "2026-11-04" })];
  // With a first comment, the card on the page and the waiting save can have one list of comments.
  await store.updateTask(project.id, card.id, { revision: card.revision, comments: [{ id: "first", author: "Ana", text: "Which place?", created: "2026-11-02T10:00:00.000Z" }] });
  let refused = true;
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00"));
  await page.goto(`${base}/#project/${project.id}/list`);
  await page.route(`**/api/projects/${project.id}/tasks/${card.id}`, (route) => refused && route.request().method() === "PATCH" ? route.fulfill({ status: 403, json: { error: "This copy is read-only." } }) : route.continue());
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="priority"]`).selectOption("urgent");
  await expect(problem(page)).toBeVisible();
  await page.evaluate((hash) => { document.activeElement?.blur(); location.hash = hash; }, `#project/${project.id}/calendar`);
  const shown = (one) => page.locator(`[data-calendar-card="${one.id}"]:visible`).first();
  await expect(shown(other)).toBeVisible();
  await store.updateTask(project.id, other.id, { revision: (await saved(other.id)).revision, title: "Other card changed" });
  await expect(shown(other)).toContainText("Other card changed");
  await shown(card).click();
  await page.locator('[data-feature="task-comments"]').click();
  await page.locator('.task-comments-panel [contenteditable="true"]').fill("Bring the blue bag");
  await page.locator(".task-comments-panel").getByRole("button", { name: "Add comment" }).click();
  await expect(page.locator(".task-comments-panel .board-comment").last()).toContainText("Bring the blue bag");
  await page.locator('.task-dialog [data-action="dialog-close"]').first().click();
  await store.updateTask(project.id, card.id, { revision: (await saved(card.id)).revision, title: "Lunch in town" });
  await expect(shown(card)).toContainText("Lunch in town");
  refused = false;
  await page.evaluate((hash) => { location.hash = hash; }, `#project/${project.id}/list`);
  await page.locator(`[data-task-order-row="${card.id}"] [data-row-field="status"]`).selectOption("review");
  await expect.poll(async () => { const now = await saved(card.id); return [now.status, now.priority, now.title, ...(now.comments || []).map((comment) => comment.text)]; }).toEqual(["review", "urgent", "Lunch in town", "Which place?", "Bring the blue bag"]);
});
