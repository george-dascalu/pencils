// A browser draft on offer stays until the person restores or discards it. Before, a card that closed, a reload, or
// another edit that was saved took the draft away from under the offer.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { newCard } from "../helpers/new-card.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Bell tower", key: "BT" }) }));
const saved = async (card) => (await app.store.snapshot(app.project.id)).tasks.find(({ id }) => id === card.id);
const title = (page) => page.locator("#task-form [name=title]");
const text = (page) => page.locator("#task-form .ProseMirror, #task-form [contenteditable=true]").first();
const restore = (page) => page.locator('[data-feature="form-restore"]');
const discard = (page) => page.locator('[data-feature="form-discard"]');
const closed = (page) => expect(page.locator("dialog")).toHaveCount(0);
async function close(page) {
  await page.locator('dialog [data-action="dialog-close"]').click();
  await closed(page);
}
// Leaves a draft: a card with no title cannot be saved.
async function keep(page, words) {
  await title(page).fill("");
  await text(page).fill(words);
  await page.locator('dialog [data-action="dialog-close"]').click();
  await page.getByRole("button", { name: "Keep draft and close" }).click();
  await closed(page);
}
async function start(page) {
  const card = await app.store.createTask(app.project.id, { title: "Oil the hinges", status: "todo" });
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const open = async () => {
    await page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
    await expect(title(page)).not.toHaveValue("");
  };
  await open();
  return { card, open };
}

onDevices(["desktop", "phone"], () => test("a kept draft is still on offer after the card closes without an answer, and after a reload", async ({ page }) => {
  const { card, open } = await start(page);
  await keep(page, "With the good oil");
  await open();
  await expect(restore(page)).toBeVisible();
  await close(page);
  await open();
  await expect(restore(page)).toBeVisible();
  await page.reload();
  await open();
  await restore(page).click();
  await expect(title(page)).toHaveValue("");
  await expect(text(page)).toHaveText("With the good oil");
  await title(page).fill("Oil the hinges again");
  await close(page);
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the hinges again");
  expect((await saved(card)).body).toContain("With the good oil");
  await open();
  await expect(restore(page)).toHaveCount(0);
}));

test("another edit that is saved leaves the kept draft on offer, and Restore draft gives that draft", async ({ page }) => {
  const { card, open } = await start(page);
  await keep(page, "With the good oil");
  await open();
  await title(page).fill("Oil the door");
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the door");
  await close(page);
  await open();
  await expect(title(page)).toHaveValue("Oil the door");
  await title(page).fill("Oil the big door");
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the big door");
  await restore(page).click();
  await expect(text(page)).toHaveText("With the good oil");
  await expect(title(page)).toHaveValue("");
});

test("a kept draft survives an edit whose save is still on its way when the card opens again", async ({ page }) => {
  const { card, open } = await start(page);
  await keep(page, "With the good oil");
  let release;
  const held = new Promise((done) => (release = done));
  await page.route((url) => url.pathname.endsWith(`/tasks/${card.id}`), async (route) => { if (route.request().method() === "PATCH") await held; await route.continue(); });
  await open();
  await title(page).fill("Oil the door");
  await close(page);
  await open();
  await expect(title(page)).toHaveValue("Oil the door");
  await expect(restore(page)).toBeVisible();
  release();
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the door");
  await close(page);
  await open();
  await restore(page).click();
  await expect(text(page)).toHaveText("With the good oil");
});

test("a second draft comes first, and the first draft is on offer after the answer", async ({ page }) => {
  const { open } = await start(page);
  await keep(page, "With the good oil");
  await open();
  await keep(page, "With the cheap oil");
  await open();
  await restore(page).click();
  await expect(text(page)).toHaveText("With the cheap oil");
  await title(page).fill("Oil the door");
  await close(page);
  await open();
  await restore(page).click();
  await expect(text(page)).toHaveText("With the good oil");
});

test("Discard draft takes the draft away for good", async ({ page }) => {
  const { open } = await start(page);
  await keep(page, "With the good oil");
  await open();
  await discard(page).click();
  await expect(restore(page)).toHaveCount(0);
  await close(page);
  await open();
  await expect(restore(page)).toHaveCount(0);
});

test("Discard draft leaves the draft of what was typed under the offer", async ({ page }) => {
  const { open } = await start(page);
  await keep(page, "With the good oil");
  await open();
  await title(page).fill("");
  await text(page).fill("With the cheap oil");
  await discard(page).click();
  await page.locator('dialog [data-action="dialog-close"]').click();
  await page.getByRole("button", { name: "Keep draft and close" }).click();
  await closed(page);
  await open();
  await restore(page).click();
  await expect(text(page)).toHaveText("With the cheap oil");
});

test("a discarded draft does not come back: not its copy, and not from another window with the same card", async ({ page, context }) => {
  const { card, open } = await start(page);
  await keep(page, "With the good oil");
  await open();
  await keep(page, "With the good oil");
  await open();
  const other = await context.newPage();
  await other.goto(`${app.base}/#project/${app.project.id}/list`);
  await other.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await expect(restore(other)).toBeVisible();
  await discard(page).click();
  await close(page);
  await close(other);
  await open();
  await expect(restore(page)).toHaveCount(0);
  // The other way: a window where nothing was typed leaves the draft that this one keeps.
  await other.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await expect(title(other)).toHaveValue("Oil the hinges");
  await keep(page, "With the cheap oil");
  await close(other);
  await open();
  await restore(page).click();
  await expect(text(page)).toHaveText("With the cheap oil");
});

test("an edit in another window leaves the kept draft, and does not bring back a discarded one", async ({ page, context }) => {
  const { card, open } = await start(page);
  const other = await context.newPage();
  await other.goto(`${app.base}/#project/${app.project.id}/list`);
  const openOther = () => other.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await openOther();
  await expect(title(other)).toHaveValue("Oil the hinges");
  await keep(page, "With the good oil");
  await title(other).fill("Oil the door");
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the door");
  await close(other);
  await open();
  await expect(restore(page)).toBeVisible();
  await openOther();
  await expect(restore(other)).toBeVisible();
  await discard(page).click();
  await close(page);
  await title(other).fill("Oil the big door");
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the big door");
  await close(other);
  await open();
  await expect(restore(page)).toHaveCount(0);
});

test("a new card that is closed while it is being made leaves no draft", async ({ page }) => {
  await start(page);
  await close(page);
  let release;
  const held = new Promise((done) => (release = done));
  await page.route((url) => url.pathname.endsWith("/tasks"), async (route) => { if (route.request().method() === "POST") await held; await route.continue(); });
  await newCard(page);
  await title(page).fill("Grease the wheel");
  await page.locator("#task-form [type=submit]").click();
  page.once("dialog", (dialog) => dialog.accept());
  await close(page);
  // The next card is open by the time that the first one is ready. It stays, and only its own text is a draft.
  await newCard(page);
  await title(page).fill("Grease the axle");
  release();
  await expect(page.locator("#toasts .sr-only")).toHaveText("Card created.");
  await expect(title(page)).toHaveValue("Grease the axle");
  await expect(restore(page)).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await close(page);
  await newCard(page);
  await restore(page).click();
  await expect(title(page)).toHaveValue("Grease the axle");
  await page.locator("#task-form [type=submit]").click();
  await closed(page);
  await newCard(page);
  await expect(title(page)).toHaveValue("");
  await expect(restore(page)).toHaveCount(0);
});

test("the draft of a new card stays on offer after another new card is made", async ({ page }) => {
  await start(page);
  await close(page);
  await newCard(page);
  await title(page).fill("Paint the door");
  page.once("dialog", (dialog) => dialog.accept());
  await close(page);
  await newCard(page);
  await expect(restore(page)).toBeVisible();
  await title(page).fill("Sweep the stairs");
  await page.locator("#task-form [type=submit]").click();
  await closed(page);
  await expect.poll(async () => (await app.store.snapshot(app.project.id)).tasks.map((task) => task.title)).toContain("Sweep the stairs");
  await newCard(page);
  await restore(page).click();
  await expect(title(page)).toHaveValue("Paint the door");
});

test("the draft of a board draft stays on offer after the editor closes without an answer", async ({ page }) => {
  const { id } = app.project;
  const board = await app.store.createBoard(id, { title: "Bells" });
  const { revision } = (await app.store.snapshot(id)).boards.find((b) => b.id === board.id);
  const node = { id: "idea", type: "draft", x: 300, y: 200, w: 340, h: 220, text: "", draft: { title: "New rope", type: "task", priority: "medium" } };
  await app.store.updateBoard(id, board.id, { revision, nodes: [node], edges: [] });
  await page.goto(`${app.base}/#project/${id}/board/${board.id}`);
  const open = async () => {
    await page.locator('[data-node="idea"]').dblclick();
    await expect(title(page)).toHaveValue("New rope");
  };
  await open();
  await keep(page, "With the good oil");
  await open();
  await expect(restore(page)).toBeVisible();
  await close(page);
  await open();
  await restore(page).click();
  await expect(text(page)).toHaveText("With the good oil");
});
