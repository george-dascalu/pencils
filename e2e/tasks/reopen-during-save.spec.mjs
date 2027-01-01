// A card that opens again while its save is still on its way shows what was typed (F0.24-91). Before, it showed the old
// values with an offer to restore a draft, and the end of the save took the draft away from under that offer.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Bell tower", key: "BT" }) }));
const saved = async (card) => (await app.store.snapshot(app.project.id)).tasks.find(({ id }) => id === card.id);
const title = (page) => page.locator("#task-form [name=title]");
const offer = (page) => page.locator('[data-feature="form-restore"]');
const close = (page) => page.locator('dialog [data-action="dialog-close"]').click();
const text = (page) => page.locator("#task-form .ProseMirror, #task-form [contenteditable=true]").first();
// Answers each save of the card with `answer`, which can wait.
const onSave = (page, card, answer) => page.route((url) => url.pathname.endsWith(`/tasks/${card.id}`), (route) => (route.request().method() === "PATCH" ? answer(route) : route.continue()));
async function start(page, values = {}) {
  const card = await app.store.createTask(app.project.id, { title: "Oil the hinges", status: "todo", ...values });
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const open = () => page.locator(`[data-action="task-open"][data-id="${card.id}"]:visible`).first().click();
  await open();
  await expect(title(page)).toHaveValue("Oil the hinges");
  return { card, open };
}

onDevices(["desktop", "phone"], () => test("a card that opens again during its save shows what was typed, and a next edit is saved too", async ({ page }) => {
  const { card, open } = await start(page);
  let release;
  const held = new Promise((done) => (release = done));
  await onSave(page, card, async (route) => { await held; await route.continue(); });
  await title(page).fill("Oil the hinges twice");
  await text(page).fill("With the good oil");
  await close(page);
  await open();
  await expect(title(page)).toHaveValue("Oil the hinges twice");
  await expect(text(page)).toHaveText("With the good oil");
  await expect(offer(page)).toHaveCount(0);
  await title(page).fill("Oil the hinges three times");
  release();
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the hinges three times");
  expect((await saved(card)).body).toContain("With the good oil");
  await expect(title(page)).toHaveValue("Oil the hinges three times");
  await close(page);
  await open();
  await expect(title(page)).toHaveValue("Oil the hinges three times");
  await expect(offer(page)).toHaveCount(0);
}));

test("the end of the first save leaves the draft of the card that opened again", async ({ page }) => {
  const { card, open } = await start(page);
  let release;
  const held = new Promise((done) => (release = done));
  await onSave(page, card, async (route) => { await held; await route.continue(); });
  await title(page).fill("Oil the hinges twice");
  await close(page);
  await open();
  await expect(title(page)).toHaveValue("Oil the hinges twice");
  // A card with no title cannot be saved, so its text stays as a draft.
  await title(page).fill("");
  await text(page).fill("With the good oil");
  await close(page);
  await page.getByRole("button", { name: "Keep draft and close" }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  release();
  await expect.poll(async () => (await saved(card)).title).toBe("Oil the hinges twice");
  await expect(page.locator(`[data-card="${card.id}"]`).first()).toContainText("Oil the hinges twice");
  await open();
  await offer(page).click();
  await expect(text(page)).toHaveText("With the good oil");
});

test.describe("a save that the server refuses", () => {
  test.use({ allowErrors: [/422/] });
  test("keeps its draft, and the offer works", async ({ page }) => {
    const { card, open } = await start(page);
    let release;
    const held = new Promise((done) => (release = done));
    await onSave(page, card, async (route) => { await held; await route.fulfill({ status: 422, json: { error: "This title is not good." } }); });
    await title(page).fill("Oil the hinges twice");
    await close(page);
    await open();
    await expect(title(page)).toHaveValue("Oil the hinges twice");
    const refused = page.waitForResponse((response) => response.status() === 422);
    release();
    await refused;
    await close(page);
    await open();
    await expect(title(page)).toHaveValue("Oil the hinges");
    await page.unroute((url) => url.pathname.endsWith(`/tasks/${card.id}`));
    await offer(page).click();
    await expect(title(page)).toHaveValue("Oil the hinges twice");
  });
});
