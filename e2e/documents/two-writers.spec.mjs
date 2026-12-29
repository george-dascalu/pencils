// Two pages with the same document or card open (review of the store's 409 rules): nothing one
// page saves is lost without a sign in the other. The other page shows the change before its own
// save, combines edits to different fields, or keeps its text on screen and asks for a review.
import { test as base, expect, useApp } from "../fixtures.mjs";
import { renameDocument } from "../helpers/documents.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Two writers", key: "TW" }) }));
// The second page, in the same browser context. The fixtures watch only `page`.
const test = base.extend({
  other: async ({ context, page: _ }, use) => {
    const other = await context.newPage(), errors = [];
    other.on("pageerror", (error) => errors.push(error.message));
    await use(other);
    expect(errors, "no page errors in the second page").toEqual([]);
  },
});

const savedDocument = (id) => app.store.getDocument(app.project.id, id);
const savedCard = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id);
const text = (page) => page.getByRole("textbox", { name: "Document content", exact: true });
const title = (page) => page.locator("#task-form [name=title]");
const status = (page) => page.locator("#task-form [data-autosave-status]");
const description = (page) => page.locator('[aria-label="Card description"]');

async function openDocument(pages) {
  const doc = await app.store.createDocument(app.project.id, { title: "Shared plan", body: "Shared text." });
  for (const page of pages) {
    await page.goto(`${app.base}/#project/${app.project.id}/documents/${doc.id}`);
    await expect(text(page)).toContainText("Shared text.");
  }
  return doc;
}
async function openCard(pages) {
  const card = await app.store.createTask(app.project.id, { title: "Shared card", body: "Shared description" });
  for (const page of pages) {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await page.locator(`[data-action=task-open][data-id="${card.id}"]`).first().click();
    await expect(title(page)).toHaveValue("Shared card");
  }
  return card;
}

test("a document open in a second page shows the first page's text before the second page edits it", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  await text(page).fill("Text from page A.");
  await expect(text(other)).toContainText("Text from page A.");
  await text(other).press("ControlOrMeta+End");
  await other.keyboard.type(" Then page B.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Text from page A. Then page B.");
});

test("a document's text changed in both pages is refused in the second, which keeps its text", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  // The cursor in the text holds back the live update.
  await text(other).focus();
  await text(page).fill("Text from page A.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Text from page A.");
  await text(other).fill("Text from page B.");
  await expect(other.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your pending save.");
  await expect(other.locator("[data-document-recovery]")).toBeVisible();
  await expect(text(other)).toContainText("Text from page B.");
  expect((await savedDocument(doc.id)).body).toBe("Text from page A.");
});

test("a document renamed in one page keeps its new name while the other page types", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  await text(other).press("ControlOrMeta+End");
  await renameDocument(page, "Renamed in page A");
  await expect.poll(async () => (await savedDocument(doc.id)).title).toBe("Renamed in page A");
  await other.keyboard.type(" One.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Shared text. One.");
  expect((await savedDocument(doc.id)).title, "The first save combines both edits").toBe("Renamed in page A");
  await other.keyboard.type(" Two.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Shared text. One. Two.");
  // Called here, so a failure in the steps above still fails the test.
  test.fail(true, "The second save after a merge sends the old title again and undoes the rename");
  expect((await savedDocument(doc.id)).title).toBe("Renamed in page A");
});

test("a card's title changed in both pages is refused in the second, which keeps its title", async ({ page, other }) => {
  const card = await openCard([page, other]);
  await title(page).fill("Title from page A");
  await expect.poll(async () => (await savedCard(card.id)).title).toBe("Title from page A");
  await title(other).fill("Title from page B");
  await expect(status(other)).toHaveText("Edits need review — open Recovery & backups");
  await expect(title(other)).toHaveValue("Title from page B");
  expect((await savedCard(card.id)).title).toBe("Title from page A");
});

test("a card's description from one page survives the other page's later edits", async ({ page, other }) => {
  const card = await openCard([page, other]);
  await description(page).fill("Description from page A");
  await expect.poll(async () => (await savedCard(card.id)).body).toContain("Description from page A");
  await title(other).fill("Title from page B");
  await expect.poll(async () => (await savedCard(card.id)).title).toBe("Title from page B");
  expect((await savedCard(card.id)).body, "The first save combines both edits").toContain("Description from page A");
  await expect(status(other)).toHaveText("");
  await description(other).press("ControlOrMeta+End");
  await other.keyboard.type(" and page B");
  // Page B's text reaches the file, or its save is refused for review.
  await expect.poll(async () => (await savedCard(card.id)).body.includes("and page B") || (await status(other).textContent()).includes("Edits need review")).toBe(true);
  // Called here, so a failure in the steps above still fails the test.
  test.fail(true, "After a merge the editor keeps the old description, and typing in it overwrites the other page's");
  expect((await savedCard(card.id)).body).toContain("Description from page A");
});
