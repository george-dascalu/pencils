// Owner request, 30 December 2026: Home stays where it is when it draws again. A change from
// elsewhere, such as a save in another tab, draws Home again each time.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HF" });
  for (let i = 1; i <= 40; i++) await store.createTask(project.id, { title: `Supplier call ${i}` });
  const documents = {};
  for (const title of ["First", "Second"]) documents[title] = await store.createDocument(project.id, { title, body: `${title} text.` });
  return { project, documents };
});
const panel = (page, id) => page.locator(`.home-panel[data-panel="${id}"]`);
const at = (id, type, y, h, settings = {}) => ({ id, type, x: 0, y, w: 12, h, settings });
async function open(page, panels) {
  await page.goto(app.base);
  await page.locator(".home-grid").waitFor();
  await page.evaluate((panels) => fetch("/api/home", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ panels }) }), panels);
  await page.reload();
  await expect(panel(page, "cards").locator(".home-task")).toHaveCount(40);
}
const panels = () => [
  at("projects", "projects", 0, 3),
  at("cards", "tasks", 3, 6, { project: app.project.id, limit: 40 }),
  at("text", "document", 9, 6, { project: app.project.id, document: app.documents.First.id }),
  at("end", "note", 15, 12, { text: "End" }),
];
// Another tab renames the project; its new name on Home says that Home is drawn again.
let names = 0;
async function changeElsewhere(page) {
  const title = `Harbour ${++names}`, project = (await app.store.snapshot(app.project.id)).project;
  await app.store.updateProject(app.project.id, { title, revision: project.revision });
  await expect(panel(page, "projects").locator(`[data-id="${app.project.id}"]`)).toHaveText(title);
}
// How far each scroller of the page is: the window on a desktop, else the page, and each panel.
const places = (page) => page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll("#view-content, .home-panel-body")].map((el) => Math.round(el.scrollTop)));

onDevices(["desktop", "ipad", "phone"], (device) => {
  test("a change from elsewhere keeps the place of Home and of its panels, and the rows that they show", async ({ page }) => {
    await open(page, panels());
    await page.evaluate(() => {
      for (const el of [document.scrollingElement, ...document.querySelectorAll("#view-content, .home-panel-body")]) el.scrollTop = 150;
      window.row = document.querySelector('.home-panel[data-panel="cards"] .home-task');
    });
    const before = await places(page);
    // A phone's panels are as high as what they hold, so only the page scrolls there.
    expect(before.filter((top) => top === 150).length, "the page and, except on a phone, the card list").toBe(device === "phone" ? 1 : 2);
    await changeElsewhere(page);
    expect(await places(page)).toEqual(before);
    expect(await page.evaluate(() => window.row.isConnected), "the rows stay on the page").toBe(true);
    // The document is read again with each draw.
    await changeElsewhere(page);
    await expect(panel(page, "text")).toContainText("First text.");
    expect(await places(page)).toEqual(before);
  });
});

// On a desktop the top bar scrolls away with the page, so its button is pressed at the top.
onDevices(["ipad", "phone"], () => test("Edit layout keeps the place and the keyboard focus", async ({ page }) => {
  await open(page, panels());
  const content = page.locator("#view-content"), edit = page.locator("#home-edit");
  await edit.focus();
  await content.evaluate((el) => { el.scrollTop = 150; });
  await page.keyboard.press("Enter");
  await expect(edit).toHaveAttribute("aria-pressed", "true");
  await expect(edit).toBeFocused();
  // The first panel gets higher, and Chromium scrolls by as much, so that nothing moves on the screen.
  expect(await content.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(150);
}));

onDevices(["phone"], () => test("Home, pressed on Home, still goes to the top", async ({ page }) => {
  await open(page, panels());
  await page.evaluate(() => { document.querySelector("#view-content").scrollTop = 150; });
  await page.locator(".tab-home").click();
  await expect.poll(() => places(page)).toEqual([0, 0, 0, 0, 0, 0]);
}));

test("a slow answer does not replace the newer content of a panel", async ({ page }) => {
  await open(page, panels());
  await expect(panel(page, "text")).toContainText("First text.");
  const { First, Second } = app.documents;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(`**/documents/${First.id}`, async (route) => { await held; await route.continue(); });
  const slow = page.waitForRequest(`**/documents/${First.id}`);
  await page.locator("#home-edit").click(); // draws again, and asks for the first document again
  await slow;
  await expect(panel(page, "text"), "until then the panel shows what it had").toContainText("First text.");
  await panel(page, "text").locator("summary").click();
  await page.locator('[data-home-panel-action="settings"]:visible').click();
  const choice = page.locator('#home-panel-settings [name="document"]');
  await expect(choice.locator("option")).toHaveCount(3);
  await choice.selectOption(Second.id);
  await page.locator('#home-panel-settings [type="submit"]').click();
  await expect(panel(page, "text")).toContainText("Second text.");
  const answered = page.waitForResponse(`**/documents/${First.id}`);
  release();
  await (await answered).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50))); // the page reads the answer
  await expect(panel(page, "text")).toContainText("Second text.");
});

test("the focus stays on the same project and the same bookmark when another one comes before it", async ({ page }) => {
  const star = (title) => page.evaluate((body) => fetch("/api/bookmarks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { kind: "doc", project: app.project.id, id: app.documents[title].id });
  await page.goto(app.base);
  await star("First");
  await open(page, [...panels(), at("stars", "bookmarks", 27, 5)]);
  const mine = panel(page, "projects").locator(`[data-id="${app.project.id}"]`), first = panel(page, "stars").getByRole("button", { name: "First" });
  await mine.focus();
  await app.store.createProject({ title: `Aardvark ${++names}` });
  await expect(panel(page, "projects").locator(".project-card").first()).toHaveText(`Aardvark ${names}`);
  await expect(mine).toBeFocused();
  await first.focus();
  await star("Second");
  await changeElsewhere(page);
  await expect(panel(page, "stars").getByRole("button")).toHaveText(["Second", "First"]);
  await expect(first).toBeFocused();
});
